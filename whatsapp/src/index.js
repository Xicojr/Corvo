import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Boom } from "@hapi/boom";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";
import express from "express";
import pino from "pino";
import QRCode from "qrcode";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const AUTH_DIR = process.env.AUTH_DIR || path.resolve(__dirname, "..", "auth_info");
const LOG_LEVEL = process.env.LOG_LEVEL || "info";

const logger = pino({ level: LOG_LEVEL });
const baileysLogger = pino({ level: process.env.BAILEYS_LOG_LEVEL || "warn" });

const state = {
  status: "starting", // starting | connecting | waiting_qr | connected | disconnected | logged_out
  qr: null,
  qrDataUrl: null,
  user: null,
  lastError: null,
  updatedAt: new Date().toISOString(),
};

const sseClients = new Set();
let sock = null;
let reconnectTimer = null;
let isConnecting = false;

function broadcastState() {
  state.updatedAt = new Date().toISOString();
  const payload = `data: ${JSON.stringify(getPublicState())}\n\n`;
  for (const res of sseClients) {
    res.write(payload);
  }
}

function getPublicState() {
  return {
    status: state.status,
    qrDataUrl: state.qrDataUrl,
    user: state.user,
    lastError: state.lastError,
    updatedAt: state.updatedAt,
  };
}

function setState(patch) {
  Object.assign(state, patch);
  broadcastState();
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

async function clearAuthDirectory() {
  await fs.rm(AUTH_DIR, { recursive: true, force: true });
  await fs.mkdir(AUTH_DIR, { recursive: true });
}

function scheduleReconnect(delayMs = 3000) {
  clearReconnectTimer();
  reconnectTimer = setTimeout(() => {
    connectWhatsApp().catch((err) => {
      logger.error({ err }, "Failed scheduled WhatsApp reconnect");
      setState({
        status: "disconnected",
        lastError: err?.message || "Reconnect failed",
      });
    });
  }, delayMs);
}

async function connectWhatsApp() {
  if (isConnecting) {
    return;
  }
  isConnecting = true;
  clearReconnectTimer();

  try {
    await fs.mkdir(AUTH_DIR, { recursive: true });
    setState({ status: "connecting", lastError: null });

    const { state: authState, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version, isLatest } = await fetchLatestBaileysVersion();
    logger.info({ version, isLatest }, "Using WhatsApp Web version");

    const currentSock = makeWASocket({
      version,
      logger: baileysLogger,
      auth: {
        creds: authState.creds,
        keys: makeCacheableSignalKeyStore(authState.keys, baileysLogger),
      },
      browser: Browsers.ubuntu("Chrome"),
      generateHighQualityLinkPreview: false,
      syncFullHistory: false,
    });

    sock = currentSock;

    currentSock.ev.on("creds.update", saveCreds);

    currentSock.ev.on("connection.update", async (update) => {
      if (sock !== currentSock) {
        return;
      }

      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          const qrDataUrl = await QRCode.toDataURL(qr, {
            width: 320,
            margin: 2,
          });
          setState({
            status: "waiting_qr",
            qr,
            qrDataUrl,
            user: null,
            lastError: null,
          });
          logger.info("New QR code generated; waiting for scan");
        } catch (err) {
          logger.error({ err }, "Failed to generate QR data URL");
          setState({ lastError: "Erro ao gerar imagem do QR Code" });
        }
      }

      if (connection === "open") {
        const user = currentSock.user
          ? {
              id: currentSock.user.id,
              name: currentSock.user.name || null,
            }
          : null;
        setState({
          status: "connected",
          qr: null,
          qrDataUrl: null,
          user,
          lastError: null,
        });
        logger.info({ user }, "WhatsApp connected");
      }

      if (connection === "close") {
        const statusCode =
          lastDisconnect?.error instanceof Boom
            ? lastDisconnect.error.output.statusCode
            : lastDisconnect?.error?.output?.statusCode;
        const reason = lastDisconnect?.error?.message || "Connection closed";

        const isLoggedOut = statusCode === DisconnectReason.loggedOut;
        logger.warn({ statusCode, reason, isLoggedOut }, "WhatsApp connection closed");

        if (isLoggedOut) {
          await clearAuthDirectory();
          setState({
            status: "logged_out",
            qr: null,
            qrDataUrl: null,
            user: null,
            lastError: "Sessão encerrada no WhatsApp. Gerando novo QR Code...",
          });
          scheduleReconnect(1500);
          return;
        }

        const restartRequired = statusCode === DisconnectReason.restartRequired;
        setState({
          status: "disconnected",
          user: null,
          lastError: restartRequired ? null : reason,
        });
        scheduleReconnect(restartRequired ? 500 : 3000);
      }
    });

    currentSock.ev.on("messages.upsert", ({ messages, type }) => {
      if (type !== "notify") {
        return;
      }
      for (const msg of messages) {
        if (!msg.key?.fromMe) {
          logger.info(
            {
              from: msg.key?.remoteJid,
              pushName: msg.pushName,
              id: msg.key?.id,
            },
            "Incoming WhatsApp message",
          );
        }
      }
    });
  } catch (err) {
    logger.error({ err }, "Error starting Baileys socket");
    setState({
      status: "disconnected",
      lastError: err?.message || "Erro ao iniciar conexão com WhatsApp",
    });
    scheduleReconnect(5000);
  } finally {
    isConnecting = false;
  }
}

function formatJid(target) {
  const trimmed = String(target || "").trim();
  if (!trimmed) {
    return "";
  }
  if (trimmed.includes("@")) {
    return trimmed;
  }
  const digits = trimmed.replace(/\D/g, "");
  return digits ? `${digits}@s.whatsapp.net` : "";
}

const app = express();
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});
app.use(express.json());
app.use(express.static(path.resolve(__dirname, "..", "public")));

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    status: state.status,
    connected: state.status === "connected",
  });
});

app.get("/api/status", (_req, res) => {
  res.json(getPublicState());
});

app.get("/api/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  res.write(`data: ${JSON.stringify(getPublicState())}\n\n`);
  sseClients.add(res);

  const keepAlive = setInterval(() => {
    res.write(": ping\n\n");
  }, 25000);

  req.on("close", () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

app.post("/api/reconnect", async (_req, res) => {
  try {
    clearReconnectTimer();
    if (sock) {
      try {
        sock.end(new Error("Manual reconnect requested"));
      } catch {
        // ignore close errors during manual reconnect
      }
      sock = null;
    }
    await connectWhatsApp();
    res.json({ ok: true, status: state.status });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || "Reconnect failed" });
  }
});

app.post("/api/logout", async (_req, res) => {
  try {
    clearReconnectTimer();
    if (sock) {
      try {
        await sock.logout();
      } catch {
        // ignore if socket already closed
      }
      sock = null;
    }
    await clearAuthDirectory();
    setState({
      status: "logged_out",
      qr: null,
      qrDataUrl: null,
      user: null,
      lastError: null,
    });
    scheduleReconnect(500);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || "Logout failed" });
  }
});

app.post("/api/send", async (req, res) => {
  if (state.status !== "connected" || !sock) {
    return res.status(409).json({
      ok: false,
      error: "WhatsApp não está conectado",
    });
  }

  const jid = formatJid(req.body?.to);
  const text = String(req.body?.text || "").trim();

  if (!jid || !text) {
    return res.status(400).json({
      ok: false,
      error: "Informe 'to' (número ou JID) e 'text'",
    });
  }

  try {
    const result = await sock.sendMessage(jid, { text });
    return res.json({
      ok: true,
      id: result?.key?.id || null,
      to: jid,
    });
  } catch (err) {
    logger.error({ err, jid }, "Failed to send WhatsApp message");
    return res.status(500).json({
      ok: false,
      error: err?.message || "Erro ao enviar mensagem",
    });
  }
});

app.listen(PORT, () => {
  logger.info({ port: PORT, authDir: AUTH_DIR }, "Baileys server listening");
  connectWhatsApp().catch((err) => {
    logger.error({ err }, "Initial WhatsApp connection failed");
  });
});

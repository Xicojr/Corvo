import { useEffect, useState } from "react";
import {
  browserSupportsWebAuthn,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
} from "@simplewebauthn/browser";
import { Bell, BellOff, Fingerprint, LogOut, Send, ShieldCheck, Trash2, X } from "lucide-react";

import {
  authApi,
  notificationsApi,
  type NotificationStatus,
  type PasskeyItem,
} from "../services/api";

interface SecurityModalProps {
  open: boolean;
  onClose: () => void;
  onLogoutAll: () => Promise<void>;
  onPasskeysChanged: (count: number) => void;
}

function defaultDeviceName(): string {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "Celular Android";
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Linux/i.test(ua)) return "Computador Linux";
  if (/Windows/i.test(ua)) return "Computador Windows";
  if (/Mac/i.test(ua)) return "Mac";
  return "Meu dispositivo";
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function SecurityModal({
  open,
  onClose,
  onLogoutAll,
  onPasskeysChanged,
}: SecurityModalProps) {
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [deviceName, setDeviceName] = useState(defaultDeviceName);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pushStatus, setPushStatus] = useState<NotificationStatus | null>(null);
  const [pushSubscribedHere, setPushSubscribedHere] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  const supportsBiometrics = browserSupportsWebAuthn();
  const supportsPush =
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window;

  useEffect(() => {
    if (!open) {
      return;
    }
    setError(null);
    setSuccess(null);
    setLoading(true);
    authApi
      .listPasskeys()
      .then((items) => {
        setPasskeys(items);
        onPasskeysChanged(items.length);
      })
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : "Erro ao carregar dispositivos cadastrados.",
        );
      })
      .finally(() => setLoading(false));

    notificationsApi
      .getStatus()
      .then(setPushStatus)
      .catch(() => setPushStatus(null));

    if (supportsPush) {
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => setPushSubscribedHere(Boolean(sub)))
        .catch(() => setPushSubscribedHere(false));
    }
  }, [onPasskeysChanged, open, supportsPush]);

  const handleEnablePush = async () => {
    if (!supportsPush || !pushStatus?.vapid_public_key) {
      return;
    }
    setPushBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setError("Permissão de notificações negada no navegador.");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(
            pushStatus.vapid_public_key,
          ),
        }));
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error("Assinatura Push incompleta retornada pelo navegador.");
      }
      const updated = await notificationsApi.subscribe({
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        device_label: defaultDeviceName(),
      });
      setPushStatus(updated);
      setPushSubscribedHere(true);
      setSuccess("Notificações Push ativadas neste dispositivo!");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Erro ao ativar notificações Push.",
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    if (!supportsPush) {
      return;
    }
    setPushBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await notificationsApi.unsubscribe(sub.endpoint);
        await sub.unsubscribe();
      }
      setPushSubscribedHere(false);
      const refreshed = await notificationsApi.getStatus();
      setPushStatus(refreshed);
      setSuccess("Notificações Push desativadas neste dispositivo.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Erro ao desativar notificações Push.",
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async () => {
    setPushBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await notificationsApi.sendTest();
      setSuccess(
        res.deliveries_sent > 0
          ? `Notificação de teste enviada (${res.deliveries_sent} dispositivo(s)).`
          : "Nenhum dispositivo ativo encontrado para envio.",
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao enviar teste Push.",
      );
    } finally {
      setPushBusy(false);
    }
  };

  if (!open) {
    return null;
  }

  const handleRegisterPasskey = async () => {
    setRegistering(true);
    setError(null);
    setSuccess(null);
    try {
      const options = await authApi.getPasskeyRegisterOptions();
      const credential = await startRegistration({
        optionsJSON: options as unknown as PublicKeyCredentialCreationOptionsJSON,
      });
      const created = await authApi.verifyPasskeyRegister(
        credential,
        deviceName.trim() || defaultDeviceName(),
      );
      const next = [created, ...passkeys];
      setPasskeys(next);
      onPasskeysChanged(next.length);
      setSuccess(`Biometria "${created.device_name}" ativada com sucesso!`);
    } catch (err) {
      if (err instanceof Error && err.name === "NotAllowedError") {
        setError("Cadastro biométrico cancelado no dispositivo.");
      } else if (err instanceof Error && err.name === "InvalidStateError") {
        setError("Este dispositivo já possui uma biometria cadastrada.");
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Não foi possível ativar a biometria.",
        );
      }
    } finally {
      setRegistering(false);
    }
  };

  const handleDeletePasskey = async (item: PasskeyItem) => {
    setError(null);
    setSuccess(null);
    try {
      await authApi.deletePasskey(item.id);
      const next = passkeys.filter((p) => p.id !== item.id);
      setPasskeys(next);
      onPasskeysChanged(next.length);
      setSuccess(`Biometria "${item.device_name}" removida.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao remover biometria.",
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="security-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-800 bg-slate-900 p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            <h2
              id="security-modal-title"
              className="text-lg font-bold text-slate-100"
            >
              Segurança e Biometria
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center gap-2">
              <Fingerprint className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Ativar biometria neste dispositivo
              </h3>
            </div>
            <p className="text-xs text-slate-400">
              Entre no Corvo com sua digital ou Face ID sem precisar abrir o
              Microsoft Authenticator.
            </p>

            {supportsBiometrics ? (
              <div className="space-y-2.5">
                <input
                  type="text"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  disabled={registering}
                  placeholder="Nome do dispositivo (ex.: Meu Celular)"
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleRegisterPasskey()}
                  disabled={registering}
                  className="bg-brand hover:bg-brand-hover text-brand-fg flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-bold transition-colors disabled:opacity-50"
                >
                  <Fingerprint className="h-4 w-4" />
                  {registering
                    ? "Confirmando biometria..."
                    : "Ativar biometria agora"}
                </button>
              </div>
            ) : (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                Este navegador não suporta Passkeys/WebAuthn.
              </p>
            )}
          </div>

          {error && (
            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}
          {success && (
            <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
              {success}
            </p>
          )}

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Dispositivos com biometria ({passkeys.length})
            </h3>
            {loading ? (
              <p className="py-3 text-center text-xs text-slate-500">
                Carregando...
              </p>
            ) : passkeys.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-800 py-4 text-center text-xs text-slate-500">
                Nenhuma biometria cadastrada ainda.
              </p>
            ) : (
              <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/60">
                {passkeys.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-100">
                        {item.device_name}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        Cadastrado em{" "}
                        {new Date(item.created_at).toLocaleDateString("pt-BR")}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeletePasskey(item)}
                      aria-label={`Remover ${item.device_name}`}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="text-accent h-4 w-4" />
                <div>
                  <h3 className="text-xs font-semibold text-slate-100">
                    Notificações Push (PWA)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Lembretes de compromissos, faturas e follow-ups de vagas
                  </p>
                </div>
              </div>
              {pushStatus && (
                <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                  {pushStatus.active_subscriptions_count} ativo(s)
                </span>
              )}
            </div>

            {!supportsPush ? (
              <p className="text-[11px] text-slate-500">
                Este navegador não suporta Web Push (instale o PWA em HTTPS).
              </p>
            ) : !pushStatus?.configured ? (
              <p className="text-[11px] text-amber-300/80">
                Chaves VAPID ainda não configuradas no servidor.
              </p>
            ) : pushSubscribedHere ? (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={() => void handleTestPush()}
                  className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  Testar notificação
                </button>
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={() => void handleDisablePush()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                >
                  <BellOff className="h-3.5 w-3.5" />
                  Desativar aqui
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => void handleEnablePush()}
                className="bg-brand hover:bg-brand-hover text-brand-fg mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors disabled:opacity-50"
              >
                <Bell className="h-3.5 w-3.5" />
                {pushBusy ? "Ativando..." : "Ativar notificações neste dispositivo"}
              </button>
            )}
          </div>

          <div className="border-t border-slate-800 pt-3">
            <button
              type="button"
              onClick={() => void onLogoutAll()}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 py-2.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sair de todos os dispositivos
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

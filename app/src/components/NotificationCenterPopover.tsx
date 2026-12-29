import { useCallback, useEffect, useState } from "react";
import {
  Bell,
  BellOff,
  BellRing,
  CalendarClock,
  Check,
  Clock,
  Moon,
  PauseCircle,
  Send,
  X,
} from "lucide-react";

import {
  notificationsApi,
  type NotificationPreferences,
  type NotificationPreferencesUpdate,
  type NotificationStatus,
  type UpcomingNotificationPreview,
} from "../services/api";

function detectDeviceLabel(): string {
  if (typeof navigator === "undefined") return "Meu dispositivo";
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "Celular Android";
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Linux/i.test(ua)) return "Computador Linux";
  if (/Windows/i.test(ua)) return "Computador Windows";
  if (/Mac/i.test(ua)) return "Mac";
  return "Meu dispositivo";
}

function isIosNonStandalone(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return isIos && !isStandalone;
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

const DEFAULT_PREFS: NotificationPreferences = {
  routine_wrapup_enabled: true,
  routine_start_enabled: true,
  critical_deadlines_enabled: true,
  finance_and_jobs_enabled: true,
  quiet_hours_enabled: true,
  quiet_start_time: "22:00",
  quiet_end_time: "04:35",
  pause_routine_today: false,
  pause_routine_on: null,
};

export function NotificationCenterPopover() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<NotificationStatus | null>(null);
  const [prefs, setPrefs] = useState<NotificationPreferences>(DEFAULT_PREFS);
  const [previews, setPreviews] = useState<UpcomingNotificationPreview[]>([]);
  const [subscribedHere, setSubscribedHere] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);

  const supportsPush =
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window;

  const iosNeedsInstall = isIosNonStandalone();

  const checkLocalSubscription = useCallback(async () => {
    if (!supportsPush) {
      setSubscribedHere(false);
      return;
    }
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      setSubscribedHere(Boolean(sub));
    } catch {
      setSubscribedHere(false);
    }
  }, [supportsPush]);

  const loadStatusQuietly = useCallback(async () => {
    try {
      const res = await notificationsApi.getStatus();
      setStatus(res);
      if (res.preferences) {
        setPrefs(res.preferences);
      }
    } catch {
      // Keep header quiet if offline
    }
  }, []);

  useEffect(() => {
    void checkLocalSubscription();
    void loadStatusQuietly();
  }, [checkLocalSubscription, loadStatusQuietly]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setFeedback(null);
    setLoading(true);
    Promise.all([
      notificationsApi.getStatus(),
      notificationsApi.getPreview(),
      checkLocalSubscription(),
    ])
      .then(([nextStatus, nextPreviews]) => {
        setStatus(nextStatus);
        if (nextStatus.preferences) {
          setPrefs(nextStatus.preferences);
        }
        setPreviews(nextPreviews);
      })
      .catch((err) => {
        setFeedback({
          tone: "err",
          text:
            err instanceof Error
              ? err.message
              : "Não foi possível carregar os alertas. Verifique sua conexão e tente novamente.",
        });
      })
      .finally(() => setLoading(false));
  }, [checkLocalSubscription, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const handleEnableHere = async () => {
    if (!supportsPush) {
      setFeedback({
        tone: "err",
        text: iosNeedsInstall
          ? "No iPhone, toque em Compartilhar → Adicionar à Tela de Início e abra o Corvo pelo ícone instalado para liberar notificações."
          : "Este navegador não suporta Web Push. Abra o Corvo no Chrome ou aplicativo instalado.",
      });
      return;
    }
    if (!status?.vapid_public_key) {
      setFeedback({
        tone: "err",
        text: "Chaves de Push não disponíveis no servidor. Tente atualizar a página.",
      });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setFeedback({
          tone: "err",
          text: "Permissão bloqueada no navegador. Libere notificações nas configurações do site e toque novamente.",
        });
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(status.vapid_public_key),
        }));
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error("Assinatura incompleta retornada pelo navegador.");
      }
      const updated = await notificationsApi.subscribe({
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        device_label: detectDeviceLabel(),
      });
      setStatus(updated);
      if (updated.preferences) {
        setPrefs(updated.preferences);
      }
      setSubscribedHere(true);
      setFeedback({
        tone: "ok",
        text: "Alertas ativados neste aparelho!",
      });
    } catch (err) {
      setFeedback({
        tone: "err",
        text:
          err instanceof Error
            ? err.message
            : "Falha ao ativar alertas neste aparelho.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisableHere = async () => {
    if (!supportsPush) return;
    setBusy(true);
    setFeedback(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await notificationsApi.unsubscribe(sub.endpoint);
        await sub.unsubscribe();
      }
      setSubscribedHere(false);
      const refreshed = await notificationsApi.getStatus();
      setStatus(refreshed);
      setFeedback({
        tone: "ok",
        text: "Alertas desativados neste aparelho.",
      });
    } catch (err) {
      setFeedback({
        tone: "err",
        text:
          err instanceof Error
            ? err.message
            : "Falha ao desativar alertas neste aparelho.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSendTest = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await notificationsApi.sendTest();
      setFeedback({
        tone: res.deliveries_sent > 0 ? "ok" : "err",
        text:
          res.deliveries_sent > 0
            ? `Alerta de teste enviado (${res.deliveries_sent} aparelho(s)).`
            : "Nenhum aparelho ativo recebeu o teste. Toque em Ativar neste aparelho primeiro.",
      });
    } catch (err) {
      setFeedback({
        tone: "err",
        text:
          err instanceof Error
            ? err.message
            : "Não foi possível enviar o alerta de teste.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePref = async (
    key: keyof NotificationPreferencesUpdate,
    nextValue: boolean,
  ) => {
    setSavingKey(String(key));
    setFeedback(null);
    try {
      const updated = await notificationsApi.updatePreferences({
        [key]: nextValue,
      });
      setPrefs(updated);
      const nextPreviews = await notificationsApi.getPreview();
      setPreviews(nextPreviews);
    } catch (err) {
      setFeedback({
        tone: "err",
        text:
          err instanceof Error
            ? err.message
            : "Erro ao salvar preferência de notificação.",
      });
    } finally {
      setSavingKey(null);
    }
  };

  const BellIcon = prefs.pause_routine_today
    ? BellOff
    : subscribedHere
      ? BellRing
      : Bell;

  const needsAttentionDot = !subscribedHere || prefs.pause_routine_today;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          subscribedHere
            ? prefs.pause_routine_today
              ? "Notificações: rotina pausada hoje"
              : "Notificações ativas neste aparelho"
            : "Ativar notificações neste aparelho"
        }
        title={
          subscribedHere
            ? prefs.pause_routine_today
              ? "Notificações (rotina pausada hoje)"
              : "Notificações ativas neste aparelho"
            : "Ativar notificações neste aparelho"
        }
        className={`hover:bg-hover relative rounded-lg p-1.5 transition-colors ${
          subscribedHere ? "text-accent" : "text-slate-400 hover:text-slate-50"
        }`}
      >
        <BellIcon className="h-3.5 w-3.5" />
        {needsAttentionDot && (
          <span
            aria-hidden="true"
            className={`border-cover absolute top-1 right-1 h-2 w-2 rounded-full border ${
              prefs.pause_routine_today ? "bg-rose-400" : "bg-brand"
            }`}
          />
        )}
      </button>

      {open && (
        <>
          <div
            aria-hidden="true"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 bg-black/35 sm:bg-transparent"
          />

          <div
            role="dialog"
            aria-label="Central de notificações mobile"
            className="bg-panel border-edge divide-hairline fixed inset-x-3 top-14 z-50 max-h-[calc(100dvh-4.5rem)] divide-y overflow-y-auto rounded-xl border sm:inset-x-auto sm:right-6 sm:w-[25rem]"
          >
            {/* Header + Current Device 1-Tap Activation */}
            <div className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold tracking-[-0.02em] text-slate-50">
                    Alertas no Celular
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {subscribedHere
                      ? `Ativo neste aparelho · ${status?.active_subscriptions_count ?? 1} inscrito(s)`
                      : "Inativo neste aparelho — ative em 1 toque"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Fechar central de alertas"
                  className="hover:bg-hover rounded-lg p-1 text-slate-400 transition-colors hover:text-slate-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {iosNeedsInstall && !subscribedHere && (
                <p className="text-xs leading-relaxed text-amber-300">
                  No iPhone, toque em Compartilhar e escolha Adicionar à Tela de
                  Início para habilitar alertas Web Push.
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {!subscribedHere ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleEnableHere()}
                    className="bg-brand text-brand-fg hover:bg-brand-hover inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50"
                  >
                    <BellRing className="h-3.5 w-3.5" />
                    <span>
                      {busy ? "Ativando..." : "Ativar alertas neste aparelho"}
                    </span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSendTest()}
                      className="border-edge hover:bg-hover inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors disabled:opacity-50"
                    >
                      <Send className="text-accent h-3.5 w-3.5" />
                      <span>{busy ? "Enviando..." : "Testar agora"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDisableHere()}
                      className="border-edge hover:bg-hover inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-rose-300 disabled:opacity-50"
                    >
                      <BellOff className="h-3.5 w-3.5" />
                      <span>Desativar aqui</span>
                    </button>
                  </>
                )}
              </div>

              {feedback && (
                <p
                  role="status"
                  className={`flex items-center gap-1.5 text-xs ${
                    feedback.tone === "ok"
                      ? "text-emerald-400"
                      : "text-rose-400"
                  }`}
                >
                  {feedback.tone === "ok" && (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{feedback.text}</span>
                </p>
              )}
            </div>

            {/* 1-Tap Emergency Routine Pause for Unpredictable Days */}
            <div className="p-4">
              <label className="flex cursor-pointer items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <PauseCircle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      prefs.pause_routine_today
                        ? "text-rose-400"
                        : "text-accent"
                    }`}
                  />
                  <div>
                    <div className="text-xs font-semibold text-slate-100">
                      Pausar só alertas de rotina hoje
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      Silencia -10m / -5m em dias imprevisíveis e mantém
                      inscrições, provas e contas ativos (reativa amanhã).
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.pause_routine_today}
                  disabled={savingKey === "pause_routine_today"}
                  onChange={(e) =>
                    void handleTogglePref(
                      "pause_routine_today",
                      e.target.checked,
                    )
                  }
                  className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[var(--t-brand)]"
                />
              </label>
            </div>

            {/* 4 Anti-Fatigue Strategy Layers */}
            <div className="divide-hairline divide-y">
              <label className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-start gap-2.5">
                  <Clock className="text-accent mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-slate-100">
                      Reta final da tarefa atual (-10 min)
                    </div>
                    <div className="text-xs text-slate-400">
                      Mostra tempo de respiro e qual é a próxima atividade
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.routine_wrapup_enabled}
                  disabled={savingKey === "routine_wrapup_enabled"}
                  onChange={(e) =>
                    void handleTogglePref(
                      "routine_wrapup_enabled",
                      e.target.checked,
                    )
                  }
                  className="h-4 w-4 shrink-0 cursor-pointer accent-[var(--t-brand)]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-start gap-2.5">
                  <BellRing className="text-accent mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-slate-100">
                      Início de bloco (-5 min · -15 min em fixos)
                    </div>
                    <div className="text-xs text-slate-400">
                      Substitui o card anterior sem empilhar na tela bloqueada
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.routine_start_enabled}
                  disabled={savingKey === "routine_start_enabled"}
                  onChange={(e) =>
                    void handleTogglePref(
                      "routine_start_enabled",
                      e.target.checked,
                    )
                  }
                  className="h-4 w-4 shrink-0 cursor-pointer accent-[var(--t-brand)]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-start gap-2.5">
                  <CalendarClock className="text-accent mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-slate-100">
                      Inscrições, provas e eventos únicos
                    </div>
                    <div className="text-xs text-slate-400">
                      Escada{" "}
                      <span className="font-mono tabular-nums">
                        D-30 · D-14 · D-7 · D-3 · D-1 · D-0
                      </span>{" "}
                      às{" "}
                      <span className="font-mono tabular-nums">08:05</span> (+
                      <span className="font-mono tabular-nums">14:30</span> no
                      dia fatal)
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.critical_deadlines_enabled}
                  disabled={savingKey === "critical_deadlines_enabled"}
                  onChange={(e) =>
                    void handleTogglePref(
                      "critical_deadlines_enabled",
                      e.target.checked,
                    )
                  }
                  className="h-4 w-4 shrink-0 cursor-pointer accent-[var(--t-brand)]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-start gap-2.5">
                  <Moon className="text-accent mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-slate-100">
                      Silêncio noturno inegociável
                    </div>
                    <div className="text-xs text-slate-400">
                      Nenhum disparo entre{" "}
                      <span className="font-mono tabular-nums">
                        {prefs.quiet_start_time}
                      </span>{" "}
                      e{" "}
                      <span className="font-mono tabular-nums">
                        {prefs.quiet_end_time}
                      </span>
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.quiet_hours_enabled}
                  disabled={savingKey === "quiet_hours_enabled"}
                  onChange={(e) =>
                    void handleTogglePref(
                      "quiet_hours_enabled",
                      e.target.checked,
                    )
                  }
                  className="h-4 w-4 shrink-0 cursor-pointer accent-[var(--t-brand)]"
                />
              </label>
            </div>

            {/* Live Upcoming Schedule Queue Preview */}
            <div className="space-y-2.5 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200">
                  Próximos alertas na fila
                </h3>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  1 min cron
                </span>
              </div>

              {loading ? (
                <div className="space-y-2" aria-label="Carregando fila">
                  <div className="bg-well h-11 animate-pulse rounded-lg" />
                  <div className="bg-well h-11 animate-pulse rounded-lg" />
                </div>
              ) : previews.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Nenhum alerta pendente para as próximas horas com os filtros
                  atuais.
                </p>
              ) : (
                <ul className="divide-hairline divide-y">
                  {previews.slice(0, 4).map((item, idx) => (
                    <li
                      key={`${item.tag}-${item.scheduled_for}-${idx}`}
                      className="py-2 first:pt-0 last:pb-0"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-slate-100">
                          {item.title}
                        </span>
                        <span className="text-accent shrink-0 font-mono text-xs tabular-nums">
                          {item.scheduled_for}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs text-slate-400">
                        {item.body}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}

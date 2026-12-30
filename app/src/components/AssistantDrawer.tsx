import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  CheckCircle2,
  FileText,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from "lucide-react";

import { assistantApi } from "../services/api";
import type {
  AssistantHistoryMessage,
  AssistantStatus,
  AssistantToolExecution,
  MutatedModule,
} from "../types/assistant";

interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  actions?: AssistantToolExecution[];
}

interface AssistantDrawerProps {
  open: boolean;
  initialPrompt?: string | null;
  onConsumeInitialPrompt: () => void;
  onOpenContextSettings?: () => void;
  onClose: () => void;
  onMutatedModules: (modules: MutatedModule[]) => Promise<void> | void;
}

const STRATEGIC_RITUALS: Array<{ label: string; prompt: string }> = [
  {
    label: "Planejar meu dia hoje (energia + agenda + prioridades)",
    prompt:
      "Analise meu dia de hoje e pendências cruzando com meu contexto pessoal (estado atual, horários de pico e o que me trava). Proponha um plano realista com no máximo 3 prioridades críticas e melhores janelas de execução.",
  },
  {
    label: "Equilibrar minha semana e encaixar meus treinos",
    prompt:
      "Use analyze_week_load nos próximos 7 dias e me ajude a equilibrar a carga da semana, encontrando as melhores janelas para proteger e organizar os treinos prescritos pelo meu treinador sem sobrecarregar meus dias.",
  },
  {
    label: "Check-in rápido (físico & emocional)",
    prompt:
      "Quero fazer um check-in rápido de como estou física e emocionalmente hoje para você atualizar meu 05-estado-atual.md e ajustar meu ritmo. Me faça 2 ou 3 perguntas diretas.",
  },
  {
    label: "Panorama financeiro, faturas e caixinhas",
    prompt: "Como está meu saldo por conta, faturas e investimentos neste mês?",
  },
];

export function AssistantDrawer({
  open,
  initialPrompt,
  onConsumeInitialPrompt,
  onOpenContextSettings,
  onClose,
  onMutatedModules,
}: AssistantDrawerProps) {
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    assistantApi
      .getStatus()
      .then(setStatus)
      .catch(() => setStatus(null));

    const frame = window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open, sending]);

  const sendPrompt = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || sending) {
        return;
      }

      const historyPayload: AssistantHistoryMessage[] = messages
        .slice(-14)
        .map((m) => ({
          role: m.role,
          content: m.content,
        }));

      const userTurn: ChatTurn = {
        id: `u-${Date.now()}`,
        role: "user",
        content: trimmed,
      };
      setMessages((prev) => [...prev, userTurn]);
      setInput("");
      setError(null);
      setSending(true);

      try {
        const res = await assistantApi.chat(trimmed, historyPayload);
        const assistantTurn: ChatTurn = {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: res.reply,
          actions: res.actions_executed,
        };
        setMessages((prev) => [...prev, assistantTurn]);
        const appMutations = res.mutated_modules.filter(
          (m) => m !== "context",
        );
        if (appMutations.length > 0) {
          await onMutatedModules(appMutations);
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Não foi possível obter resposta do Assistente Corvo.",
        );
      } finally {
        setSending(false);
      }
    },
    [messages, onMutatedModules, sending],
  );

  useEffect(() => {
    if (open && initialPrompt && initialPrompt.trim()) {
      const promptToRun = initialPrompt;
      onConsumeInitialPrompt();
      void sendPrompt(promptToRun);
    }
  }, [initialPrompt, onConsumeInitialPrompt, open, sendPrompt]);

  if (!open) {
    return null;
  }

  const activeDocsCount = status?.active_context_docs_count || 0;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendPrompt(input);
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendPrompt(input);
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65"
      role="dialog"
      aria-modal="true"
      aria-label="Assistente Pessoal Corvo"
    >
      <div className="bg-panel border-edge flex h-full w-full max-w-md flex-col border-l">
        {/* Clean Header: Chat-first + subtle link to Profile/Context .md */}
        <div className="border-hairline flex items-center justify-between gap-2 border-b px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Sparkles className="text-accent h-4.5 w-4.5 shrink-0" />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-slate-50">
                Assistente Corvo
              </h2>
              <p className="truncate text-xs text-slate-400">
                {activeDocsCount > 0
                  ? `${activeDocsCount} doc(s) de contexto ativos`
                  : "Agenda, finanças, vagas e planejamento"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {onOpenContextSettings && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenContextSettings();
                }}
                title="Editar seus arquivos .md em Perfil & Configurações"
                className="border-edge hover:bg-hover inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium text-slate-300 transition-colors hover:text-slate-50"
              >
                <FileText className="text-accent h-3.5 w-3.5" />
                <span>Contexto</span>
              </button>
            )}
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setError(null);
                }}
                title="Nova conversa"
                aria-label="Nova conversa"
                className="hover:bg-hover rounded-lg p-1.5 text-slate-400 transition-colors hover:text-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar assistente"
              className="hover:bg-hover rounded-lg p-1.5 text-slate-400 transition-colors hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {messages.length === 0 ? (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-slate-400">
                Peça para organizar seu dia, reagendar blocos, registrar gastos,
                tarefas ou acompanhar seus marcos.
              </p>
              <div className="space-y-1.5">
                {STRATEGIC_RITUALS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendPrompt(item.prompt)}
                    className="border-edge bg-well hover:border-accent/60 hover:bg-hover block w-full rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium text-slate-200 transition-colors disabled:opacity-50"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((turn) => (
              <div
                key={turn.id}
                className={`flex flex-col gap-1.5 ${
                  turn.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                    turn.role === "user"
                      ? "bg-brand text-brand-fg font-medium"
                      : "border-edge bg-well border text-slate-100"
                  }`}
                >
                  {turn.content}
                </div>
                {turn.actions && turn.actions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {turn.actions.map((act, idx) => (
                      <span
                        key={`${turn.id}-act-${idx}`}
                        className="border-edge bg-cover inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] text-emerald-300"
                      >
                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                        <span>{act.summary}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Loader2 className="text-accent h-3.5 w-3.5 animate-spin" />
              <span>Consultando seu contexto e agenda…</span>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
            >
              {error}
            </p>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="border-hairline border-t p-3"
        >
          <div className="border-edge bg-well focus-within:border-accent/70 flex items-end gap-2 rounded-xl border p-2 transition-colors">
            <textarea
              ref={textareaRef}
              rows={2}
              value={input}
              disabled={sending}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Pergunte ou peça para registrar algo… (Enter envia)"
              className="min-h-[38px] max-h-32 flex-1 resize-none bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Enviar mensagem"
              className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

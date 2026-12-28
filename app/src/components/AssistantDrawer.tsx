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
  onClose: () => void;
  onMutatedModules: (modules: MutatedModule[]) => Promise<void> | void;
}

const QUICK_PROMPTS = [
  "Resuma meu dia de hoje e próximas pendências",
  "Como está meu saldo, faturas e caixinhas neste mês?",
  "Quais tarefas estão pendentes ou sem data?",
  "Como está meu funil de vagas e próximos follow-ups?",
];

export function AssistantDrawer({
  open,
  initialPrompt,
  onConsumeInitialPrompt,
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
        if (res.mutated_modules.length > 0) {
          await onMutatedModules(res.mutated_modules);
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
      aria-labelledby="assistant-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="bg-sheet border-edge flex h-full w-full max-w-lg flex-col border-l shadow-2xl">
        {/* Header */}
        <div className="border-hairline flex items-center justify-between border-b px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="bg-brand/15 text-accent flex h-8 w-8 items-center justify-center rounded-lg">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="assistant-drawer-title"
                className="text-sm font-bold text-slate-100"
              >
                Assistente Corvo
              </h2>
              <p className="text-[11px] text-slate-400">
                Finanças, Agenda, Investimentos & Vagas
                {status ? ` · ${status.model}` : ""}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setError(null);
                }}
                disabled={sending}
                title="Limpar conversa"
                aria-label="Limpar conversa"
                className="hover:bg-hover rounded-lg p-1.5 text-slate-400 transition-colors hover:text-slate-100 disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar assistente"
              className="hover:bg-hover rounded-lg p-1.5 text-slate-400 transition-colors hover:text-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Unconfigured warning */}
        {status && !status.configured && (
          <div className="border-hairline bg-well/60 border-b px-5 py-3 text-xs text-amber-200/90">
            Configure a variável <code className="font-mono">GEMINI_API_KEY</code>{" "}
            (gratuita no Google AI Studio) na Vercel e no{" "}
            <code className="font-mono">backend/.env</code> para ativar as
            respostas.
          </div>
        )}

        {/* Messages body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {messages.length === 0 ? (
            <div className="space-y-4 pt-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-200">
                  Como posso ajudar agora?
                </p>
                <p className="text-xs leading-relaxed text-slate-400">
                  Consulto seu saldo real, faturas, investimentos, agenda e
                  vagas — ou registro gastos, compromissos e tarefas em
                  linguagem natural.
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                  Sugestões rápidas
                </p>
                <div className="flex flex-col gap-1.5">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={sending}
                      onClick={() => void sendPrompt(prompt)}
                      className="border-hairline bg-panel hover:border-edge hover:bg-hover rounded-xl border px-3.5 py-2.5 text-left text-xs text-slate-200 transition-colors disabled:opacity-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((turn) => (
              <div
                key={turn.id}
                className={`flex flex-col ${
                  turn.role === "user" ? "items-end" : "items-start"
                }`}
              >
                {turn.actions && turn.actions.length > 0 && (
                  <div className="mb-1.5 flex flex-wrap gap-1">
                    {turn.actions.map((act, idx) => (
                      <span
                        key={`${turn.id}-act-${idx}`}
                        className="border-hairline bg-well inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] text-emerald-300"
                      >
                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                        {act.summary}
                      </span>
                    ))}
                  </div>
                )}

                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                    turn.role === "user"
                      ? "bg-brand text-brand-fg font-medium"
                      : "border-hairline bg-panel border text-slate-100"
                  }`}
                >
                  {turn.content}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Loader2 className="text-accent h-3.5 w-3.5 animate-spin" />
              <span>Consultando dados do Corvo…</span>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Input footer */}
        <form
          onSubmit={handleSubmit}
          className="border-hairline bg-well/40 border-t p-3.5"
        >
          <div className="border-edge bg-cover focus-within:border-accent flex items-end gap-2 rounded-xl border px-3 py-2 transition-colors">
            <textarea
              ref={textareaRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={sending}
              placeholder='Ex.: "Gastei 42 no almoço via Pix" ou "Marque dentista amanhã das 15h às 16h"…'
              className="max-h-28 min-h-[38px] flex-1 resize-none bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Enviar mensagem"
              className="bg-brand hover:bg-brand-hover text-brand-fg flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1.5 text-[10px] text-slate-500">
            Enter envia · Shift+Enter quebra linha · Atalho global: Ctrl+J
          </p>
        </form>
      </div>
    </div>
  );
}

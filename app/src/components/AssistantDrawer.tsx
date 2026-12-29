import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  Check,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import { assistantApi } from "../services/api";
import type {
  AssistantContextDoc,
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

const CORE_SLUGS = new Set([
  "05-estado-atual.md",
  "01-quem-sou-e-ritmo.md",
  "02-funciona-vs-armadilhas.md",
  "03-trabalho-e-financas.md",
  "04-objetivos-e-planos.md",
]);

export function AssistantDrawer({
  open,
  initialPrompt,
  onConsumeInitialPrompt,
  onClose,
  onMutatedModules,
}: AssistantDrawerProps) {
  const [drawerTab, setDrawerTab] = useState<"chat" | "context">("chat");
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Personal Markdown Context Vault state
  const [docs, setDocs] = useState<AssistantContextDoc[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [selectedSlug, setSelectedSlug] = useState<string>("05-estado-atual.md");
  const [creatingNewDoc, setCreatingNewDoc] = useState(false);
  const [draftSlug, setDraftSlug] = useState("");
  const [draftTitle, setDraftTitle] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [draftActive, setDraftActive] = useState(true);
  const [savingDoc, setSavingDoc] = useState(false);
  const [docFeedback, setDocFeedback] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadContextDocs = useCallback(async (keepSlug?: string) => {
    setDocsLoading(true);
    setDocError(null);
    try {
      const list = await assistantApi.listContextDocs();
      setDocs(list);
      const targetSlug = keepSlug || selectedSlug;
      const found =
        list.find((d) => d.slug === targetSlug) || list[0] || null;
      if (found) {
        setSelectedSlug(found.slug);
        setDraftSlug(found.slug);
        setDraftTitle(found.title);
        setDraftContent(found.content);
        setDraftActive(found.is_active);
      }
    } catch (err) {
      setDocError(
        err instanceof Error
          ? err.message
          : "Erro ao carregar documentos de contexto.",
      );
    } finally {
      setDocsLoading(false);
    }
  }, [selectedSlug]);

  useEffect(() => {
    if (!open) {
      return;
    }
    assistantApi
      .getStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
    void loadContextDocs();

    const frame = window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loadContextDocs, open]);

  useEffect(() => {
    if (!open || drawerTab !== "chat") {
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [drawerTab, messages, open, sending]);

  const selectExistingDoc = (doc: AssistantContextDoc) => {
    setCreatingNewDoc(false);
    setConfirmDeleteDoc(false);
    setDocFeedback(null);
    setDocError(null);
    setSelectedSlug(doc.slug);
    setDraftSlug(doc.slug);
    setDraftTitle(doc.title);
    setDraftContent(doc.content);
    setDraftActive(doc.is_active);
  };

  const startNewDoc = () => {
    setCreatingNewDoc(true);
    setConfirmDeleteDoc(false);
    setDocFeedback(null);
    setDocError(null);
    setDraftSlug("06-notas-extras.md");
    setDraftTitle("Notas Extras");
    setDraftContent("# Notas Extras\n- ");
    setDraftActive(true);
  };

  const handleSaveDoc = async (e: FormEvent) => {
    e.preventDefault();
    const slugToSave = (creatingNewDoc ? draftSlug : selectedSlug).trim();
    if (!slugToSave) {
      setDocError("Informe o nome do arquivo .md.");
      return;
    }
    if (!draftTitle.trim()) {
      setDocError("Informe o título do documento.");
      return;
    }
    setSavingDoc(true);
    setDocError(null);
    setDocFeedback(null);
    try {
      const currentDoc = docs.find((d) => d.slug === slugToSave);
      const saved = await assistantApi.upsertContextDoc(slugToSave, {
        title: draftTitle.trim(),
        content: draftContent,
        is_active: draftActive,
        sort_order: currentDoc ? currentDoc.sort_order : docs.length + 1,
      });
      setCreatingNewDoc(false);
      await loadContextDocs(saved.slug);
      const nextStatus = await assistantApi.getStatus().catch(() => null);
      if (nextStatus) setStatus(nextStatus);
      setDocFeedback("Salvo no Cofre");
    } catch (err) {
      setDocError(
        err instanceof Error ? err.message : "Erro ao salvar documento.",
      );
    } finally {
      setSavingDoc(false);
    }
  };

  const handleDeleteCurrentDoc = async () => {
    if (creatingNewDoc || !selectedSlug) return;
    setSavingDoc(true);
    setDocError(null);
    try {
      await assistantApi.deleteContextDoc(selectedSlug);
      setConfirmDeleteDoc(false);
      await loadContextDocs("05-estado-atual.md");
    } catch (err) {
      setDocError(
        err instanceof Error ? err.message : "Erro ao remover documento.",
      );
    } finally {
      setSavingDoc(false);
    }
  };

  const handleImportMdFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      setDraftContent(text.slice(0, 16000));
      if (creatingNewDoc) {
        const cleanName = file.name
          .toLowerCase()
          .replace(/[^a-z0-9._-]/g, "-");
        setDraftSlug(
          cleanName.endsWith(".md") ? cleanName : `${cleanName}.md`,
        );
      }
      setDocFeedback(`Conteúdo importado de ${file.name} (clique em Salvar)`);
    } catch {
      setDocError("Não foi possível ler o arquivo selecionado.");
    }
  };

  const handleExportMdFile = () => {
    const filename = (creatingNewDoc ? draftSlug : selectedSlug) || "contexto.md";
    const blob = new Blob([draftContent], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename.endsWith(".md") ? filename : `${filename}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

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
        if (res.mutated_modules.includes("context")) {
          await loadContextDocs();
        }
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
    [loadContextDocs, messages, onMutatedModules, sending],
  );

  useEffect(() => {
    if (open && initialPrompt && initialPrompt.trim()) {
      setDrawerTab("chat");
      const promptToRun = initialPrompt;
      onConsumeInitialPrompt();
      void sendPrompt(promptToRun);
    }
  }, [initialPrompt, onConsumeInitialPrompt, open, sendPrompt]);

  if (!open) {
    return null;
  }

  const activeDocsCount =
    docs.filter((d) => d.is_active).length ||
    status?.active_context_docs_count ||
    0;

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
      <div className="bg-sheet border-edge flex h-full w-full max-w-lg flex-col border-l">
        {/* Header + 2-Tab Switcher */}
        <div className="border-hairline bg-cover space-y-3 border-b px-5 py-3.5">
          <div className="flex items-center justify-between">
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
                  Estrategista Pessoal · {activeDocsCount} arq. de contexto
                  {status ? ` · ${status.model}` : ""}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {drawerTab === "chat" && messages.length > 0 && (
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

          <div className="border-edge bg-sheet grid grid-cols-2 gap-1 rounded-lg border p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setDrawerTab("chat")}
              className={`rounded-md py-1.5 font-semibold transition-colors ${
                drawerTab === "chat"
                  ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                  : "text-slate-400 hover:text-slate-100"
              }`}
            >
              Conversar & Planejar
            </button>
            <button
              type="button"
              onClick={() => setDrawerTab("context")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 font-semibold transition-colors ${
                drawerTab === "context"
                  ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                  : "text-slate-400 hover:text-slate-100"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Meu Contexto ({docs.length || 5})
            </button>
          </div>
        </div>

        {/* Unconfigured warning */}
        {status && !status.configured && (
          <div className="border-hairline bg-well border-b px-5 py-3 text-xs text-amber-300">
            Configure a variável <code className="font-mono">GEMINI_API_KEY</code>{" "}
            na Vercel e no <code className="font-mono">backend/.env</code> para
            ativar as respostas.
          </div>
        )}

        {drawerTab === "context" ? (
          /* PERSONAL CONTEXT VAULT (.md EDITOR) */
          <form
            onSubmit={handleSaveDoc}
            className="flex flex-1 flex-col gap-3 overflow-y-auto px-5 py-4"
          >
            <p className="text-xs leading-relaxed text-slate-400">
              Arquivos privados (salvos com segurança no Supabase, fora do Git).
              O Corvo lê os arquivos ativos antes de organizar seu dia, seus
              horários de treino e suas prioridades.
            </p>

            {/* File selector pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {docs.map((doc) => {
                const selected = !creatingNewDoc && doc.slug === selectedSlug;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => selectExistingDoc(doc)}
                    className={`shrink-0 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-semibold transition-colors ${
                      selected
                        ? "border-accent bg-brand-soft text-slate-50"
                        : doc.is_active
                          ? "border-edge bg-well text-slate-300 hover:text-slate-100"
                          : "border-hairline bg-well text-slate-500 opacity-70"
                    }`}
                  >
                    {doc.slug.replace(/\.md$/, "")}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={startNewDoc}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  creatingNewDoc
                    ? "border-accent bg-brand-soft text-slate-50"
                    : "border-edge bg-panel text-accent hover:bg-hover"
                }`}
              >
                <Plus className="h-3 w-3" />
                Novo .md
              </button>
            </div>

            {docsLoading && docs.length === 0 ? (
              <div className="bg-well h-48 animate-pulse rounded-xl" />
            ) : (
              <>
                {creatingNewDoc && (
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-400">
                      Nome do arquivo (.md)
                    </label>
                    <input
                      type="text"
                      value={draftSlug}
                      onChange={(e) => setDraftSlug(e.target.value)}
                      placeholder="ex.: 06-rotina-corrida.md"
                      className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-1.5 font-mono text-xs text-slate-100 focus:outline-none"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="Título do documento"
                    aria-label="Título do documento"
                    className="border-edge bg-well focus:border-accent min-w-0 flex-1 rounded-lg border px-3 py-1.5 text-xs font-semibold text-slate-100 focus:outline-none"
                  />

                  <label className="border-edge bg-well inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={draftActive}
                      onChange={(e) => setDraftActive(e.target.checked)}
                      className="accent-brand h-3.5 w-3.5 rounded"
                    />
                    Ativo
                  </label>
                </div>

                <textarea
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  rows={13}
                  spellCheck={false}
                  placeholder="# Escreva em Markdown sobre seu ritmo, estado atual, o que funciona ou objetivos…"
                  className="border-edge bg-well focus:border-accent min-h-[240px] flex-1 resize-y rounded-xl border p-3 font-mono text-xs leading-relaxed text-slate-100 focus:outline-none"
                />

                {docError && (
                  <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
                    {docError}
                  </p>
                )}
                {docFeedback && (
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                    <Check className="h-3.5 w-3.5" />
                    {docFeedback}
                  </p>
                )}

                <div className="border-hairline flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".md,.txt,text/markdown,text/plain"
                      onChange={(e) => void handleImportMdFile(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="border-edge bg-well hover:bg-hover inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-slate-300"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Importar .md
                    </button>
                    <button
                      type="button"
                      onClick={handleExportMdFile}
                      className="border-edge bg-well hover:bg-hover inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-slate-300"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Exportar
                    </button>

                    {!creatingNewDoc && !CORE_SLUGS.has(selectedSlug) && (
                      confirmDeleteDoc ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteCurrentDoc()}
                          className="rounded-lg bg-rose-500 px-2.5 py-1.5 text-xs font-semibold text-white"
                        >
                          Confirmar exclusão
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDoc(true)}
                          aria-label="Excluir documento"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={savingDoc}
                    className="bg-brand hover:bg-brand-hover text-brand-fg rounded-lg px-4 py-1.5 text-xs font-bold transition-colors disabled:opacity-50"
                  >
                    {savingDoc ? "Salvando…" : "Salvar .md"}
                  </button>
                </div>
              </>
            )}
          </form>
        ) : (
          /* CHAT & STRATEGIST TAB */
          <>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {messages.length === 0 ? (
                <div className="space-y-4 pt-2">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-200">
                      Vamos organizar seu dia ou semana?
                    </p>
                    <p className="text-xs leading-relaxed text-slate-400">
                      Cruzo seus arquivos de{" "}
                      <button
                        type="button"
                        onClick={() => setDrawerTab("context")}
                        className="text-accent font-semibold underline underline-offset-2"
                      >
                        Meu Contexto
                      </button>{" "}
                      (ritmo, estado físico/emocional e o que funciona p/ você)
                      com sua agenda real para encaixar seus treinos, tarefas e
                      prioridades — além de lançar gastos e compromissos.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-slate-400">
                      Rituais de planejamento
                    </p>
                    <div className="flex flex-col gap-1.5">
                      {STRATEGIC_RITUALS.map((ritual) => (
                        <button
                          key={ritual.label}
                          type="button"
                          disabled={sending}
                          onClick={() => void sendPrompt(ritual.prompt)}
                          className="border-hairline bg-panel hover:border-edge hover:bg-hover rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium text-slate-200 transition-colors disabled:opacity-50"
                        >
                          {ritual.label}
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
                            className="border-hairline bg-well inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] text-emerald-400"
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
                  <span>Analisando seu contexto e agenda…</span>
                </div>
              )}

              {error && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-400">
                  {error}
                </div>
              )}

              <div ref={bottomRef} />
            </div>

            {/* Input footer */}
            <form
              onSubmit={handleSubmit}
              className="border-hairline bg-well border-t p-3.5"
            >
              <div className="border-edge bg-cover focus-within:border-accent flex items-end gap-2 rounded-xl border px-3 py-2 transition-colors">
                <textarea
                  ref={textareaRef}
                  rows={2}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  disabled={sending}
                  placeholder='Ex.: "Dormi pouco e tenho treino de tiro hoje à noite, organize meu dia"…'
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
              <p className="mt-1.5 text-[11px] text-slate-500">
                Enter envia · Shift+Enter quebra linha · Atalho global: Ctrl+J
              </p>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

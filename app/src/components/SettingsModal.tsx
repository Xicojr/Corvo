import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  Check,
  CloudCog,
  CreditCard,
  Download,
  FileText,
  Fingerprint,
  FolderKanban,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import { assistantApi } from "../services/api";
import type { GoogleCalendarStatus } from "../types/agenda";
import type { AssistantContextDoc } from "../types/assistant";
import type { ThemePreference } from "../lib/theme";

export type SettingsTab = "context" | "appearance" | "records" | "security";

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  themePreference: ThemePreference;
  onChangeTheme: (next: ThemePreference) => void;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
  refreshing: boolean;
  onRefresh: () => void;
  googleStatus: GoogleCalendarStatus | null;
  authEnabled: boolean;
  passkeysCount: number;
  onOpenCategories: () => void;
  onOpenCards: () => void;
  onOpenSecurity: () => void;
  onLogout: () => Promise<void>;
  onClose: () => void;
}

const CORE_SLUGS = new Set([
  "05-estado-atual.md",
  "01-quem-sou-e-ritmo.md",
  "02-funciona-vs-armadilhas.md",
  "03-trabalho-e-financas.md",
  "04-objetivos-e-planos.md",
]);

export function SettingsModal({
  open,
  initialTab = "context",
  themePreference,
  onChangeTheme,
  canInstallPwa,
  onInstallPwa,
  refreshing,
  onRefresh,
  googleStatus,
  authEnabled,
  passkeysCount,
  onOpenCategories,
  onOpenCards,
  onOpenSecurity,
  onLogout,
  onClose,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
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

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadContextDocs = useCallback(
    async (keepSlug?: string) => {
      setDocsLoading(true);
      setDocError(null);
      try {
        const list = await assistantApi.listContextDocs();
        setDocs(list);
        const targetSlug = keepSlug || selectedSlug;
        const found = list.find((d) => d.slug === targetSlug) || list[0] || null;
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
    },
    [selectedSlug],
  );

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setDocFeedback(null);
    setDocError(null);
    setConfirmDeleteDoc(false);
    void loadContextDocs();
  }, [initialTab, loadContextDocs, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  if (!open) {
    return null;
  }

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
    setDraftSlug("07-notas-extras.md");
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
      setDocFeedback("Documento salvo e ativo no Assistente.");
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
        const cleanName = file.name.toLowerCase().replace(/[^a-z0-9._-]/g, "-");
        setDraftSlug(cleanName.endsWith(".md") ? cleanName : `${cleanName}.md`);
      }
      setDocFeedback(`Importado de ${file.name} (clique em Salvar)`);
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

  const navItems: Array<{
    id: SettingsTab;
    label: string;
    icon: typeof FileText;
  }> = [
    { id: "context", label: "Meu Contexto (.md)", icon: FileText },
    { id: "appearance", label: "Aparência & App", icon: SlidersHorizontal },
    { id: "records", label: "Cadastros & Sync", icon: FolderKanban },
    ...(authEnabled
      ? [{ id: "security" as const, label: "Segurança & Conta", icon: Fingerprint }]
      : []),
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Perfil e Configurações"
    >
      <div className="bg-panel border-edge corvo-surface-enter flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border sm:rounded-2xl">
        {/* Header */}
        <div className="border-hairline flex items-center justify-between gap-3 border-b px-5 py-4">
          <div>
            <h2 className="text-base font-bold tracking-[-0.02em] text-slate-50">
              Perfil &amp; Configurações
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Contexto pessoal do Assistente, aparência, cadastros base e conta
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar configurações"
            className="hover:bg-hover rounded-lg p-1.5 text-slate-400 transition-colors hover:text-slate-100"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Navigation Strip */}
        <div
          role="tablist"
          aria-label="Seções de configuração"
          className="border-hairline bg-cover flex items-center gap-1 overflow-x-auto border-b px-4 py-2"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const selected = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(item.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  selected
                    ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                    : "hover:bg-hover border border-transparent text-slate-400 hover:text-slate-100"
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${selected ? "text-accent" : ""}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content Area */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {activeTab === "context" && (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
              {/* Left: Document List */}
              <div className="space-y-2.5 md:col-span-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-200">
                    Arquivos privados ({docs.filter((d) => d.is_active).length}{" "}
                    ativos)
                  </span>
                  <button
                    type="button"
                    onClick={startNewDoc}
                    className="border-edge hover:bg-hover inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold text-slate-200 transition-colors"
                  >
                    <Plus className="text-accent h-3.5 w-3.5" />
                    Novo .md
                  </button>
                </div>

                {docsLoading ? (
                  <div className="space-y-2">
                    <div className="bg-well h-10 animate-pulse rounded-lg" />
                    <div className="bg-well h-10 animate-pulse rounded-lg" />
                    <div className="bg-well h-10 animate-pulse rounded-lg" />
                  </div>
                ) : (
                  <div className="divide-hairline border-hairline divide-y overflow-hidden rounded-xl border">
                    {docs.map((doc) => {
                      const active = !creatingNewDoc && selectedSlug === doc.slug;
                      return (
                        <button
                          key={doc.slug}
                          type="button"
                          onClick={() => selectExistingDoc(doc)}
                          className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs transition-colors ${
                            active
                              ? "bg-hover text-slate-50"
                              : "hover:bg-hover/60 text-slate-300"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold">
                              {doc.title}
                            </div>
                            <div className="truncate font-mono text-[11px] text-slate-400">
                              {doc.slug}
                            </div>
                          </div>
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              doc.is_active ? "bg-emerald-400" : "bg-slate-600"
                            }`}
                            title={
                              doc.is_active
                                ? "Ativo no Assistente"
                                : "Inativo no Assistente"
                            }
                          />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right: Spacious Markdown Editor */}
              <form
                onSubmit={handleSaveDoc}
                className="space-y-3 md:col-span-8"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="ctx-title"
                      className="mb-1 block text-xs font-medium text-slate-400"
                    >
                      Título do documento
                    </label>
                    <input
                      id="ctx-title"
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-xs text-slate-100 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ctx-slug"
                      className="mb-1 block text-xs font-medium text-slate-400"
                    >
                      Arquivo (.md)
                    </label>
                    <input
                      id="ctx-slug"
                      type="text"
                      value={creatingNewDoc ? draftSlug : selectedSlug}
                      disabled={!creatingNewDoc}
                      onChange={(e) => setDraftSlug(e.target.value)}
                      className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-xs text-slate-100 focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="ctx-content"
                      className="text-xs font-medium text-slate-400"
                    >
                      Conteúdo em Markdown (lido automaticamente pelo Assistente)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".md,.txt,text/markdown,text/plain"
                        className="hidden"
                        onChange={(e) => void handleImportMdFile(e)}
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="border-edge hover:bg-hover inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs text-slate-300 transition-colors"
                      >
                        <Upload className="h-3 w-3" />
                        Importar
                      </button>
                      <button
                        type="button"
                        onClick={handleExportMdFile}
                        className="border-edge hover:bg-hover inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs text-slate-300 transition-colors"
                      >
                        <Download className="h-3 w-3" />
                        Exportar
                      </button>
                    </div>
                  </div>
                  <textarea
                    id="ctx-content"
                    rows={12}
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    className="border-edge bg-well focus:border-accent w-full rounded-lg border p-3 font-mono text-xs leading-relaxed text-slate-100 focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={draftActive}
                      onChange={(e) => setDraftActive(e.target.checked)}
                      className="h-4 w-4 accent-[var(--t-brand)]"
                    />
                    <span>Injetar este documento no contexto do Assistente</span>
                  </label>

                  <div className="flex items-center gap-2">
                    {!creatingNewDoc && !CORE_SLUGS.has(selectedSlug) && (
                      confirmDeleteDoc ? (
                        <button
                          type="button"
                          disabled={savingDoc}
                          onClick={() => void handleDeleteCurrentDoc()}
                          className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
                        >
                          Confirmar exclusão
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDoc(true)}
                          className="border-edge hover:bg-hover inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Excluir
                        </button>
                      )
                    )}
                    <button
                      type="submit"
                      disabled={savingDoc}
                      className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold transition-colors disabled:opacity-50"
                    >
                      {savingDoc ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Salvando…
                        </>
                      ) : (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Salvar documento
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {docFeedback && (
                  <p className="text-xs text-emerald-400">{docFeedback}</p>
                )}
                {docError && (
                  <p className="text-xs text-rose-400">{docError}</p>
                )}
              </form>
            </div>
          )}

          {activeTab === "appearance" && (
            <div className="divide-hairline max-w-2xl divide-y">
              <div className="space-y-3 pb-5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">
                    Tema da interface
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Atalho rápido no teclado: tecla{" "}
                    <kbd className="border-edge bg-well rounded border px-1.5 py-0.5 font-mono text-[11px]">
                      T
                    </kbd>
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "dark", label: "Escuro", icon: Moon },
                      { id: "light", label: "Claro", icon: Sun },
                      { id: "system", label: "Sistema", icon: Monitor },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = themePreference === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeTheme(opt.id)}
                        className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors ${
                          active
                            ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge"
                            : "border-edge bg-well hover:bg-hover text-slate-300"
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 ${active ? "text-accent" : ""}`}
                        />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">
                    Sincronizar dados agora
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Força atualização de Agenda, Finanças e Vagas (atalho{" "}
                    <kbd className="border-edge bg-well rounded border px-1.5 py-0.5 font-mono text-[11px]">
                      R
                    </kbd>
                    ).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={onRefresh}
                  className="border-edge hover:bg-hover inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold text-slate-100 transition-colors disabled:opacity-50"
                >
                  <RefreshCw
                    className={`text-accent h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                  />
                  Atualizar dados
                </button>
              </div>

              {canInstallPwa && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Instalar aplicativo (PWA)
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Adiciona ícone nativo, atalhos rápidos e modo offline.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onInstallPwa}
                    className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Instalar Corvo
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === "records" && (
            <div className="divide-hairline max-w-2xl divide-y">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
                <div className="flex items-start gap-3">
                  <FolderKanban className="text-accent mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Categorias financeiras
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Crie, renomeie ou organize categorias de receitas e despesas.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCategories();
                  }}
                  className="border-edge hover:bg-hover rounded-lg border px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors"
                >
                  Gerenciar categorias
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="flex items-start gap-3">
                  <CreditCard className="text-accent mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Cartões &amp; Contas
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Configure fechamento, vencimento e limites dos cartões.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCards();
                  }}
                  className="border-edge hover:bg-hover rounded-lg border px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors"
                >
                  Gerenciar cartões
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
                <div className="flex items-start gap-3">
                  <CloudCog className="text-accent mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Google Calendar
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Status da integração bidirecional da agenda.
                    </p>
                  </div>
                </div>
                <span className="border-edge bg-well rounded-md border px-2.5 py-1 font-mono text-xs text-slate-300">
                  {googleStatus?.configured ? "Conectado" : "Pronto"}
                </span>
              </div>
            </div>
          )}

          {activeTab === "security" && authEnabled && (
            <div className="divide-hairline max-w-2xl divide-y">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
                <div className="flex items-start gap-3">
                  <Fingerprint className="text-accent mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Biometria &amp; Passkeys
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {passkeysCount > 0
                        ? `${passkeysCount} dispositivo(s) biométrico(s) cadastrado(s).`
                        : "Nenhum dispositivo biométrico cadastrado ainda."}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSecurity();
                  }}
                  className="border-edge hover:bg-hover rounded-lg border px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors"
                >
                  Gerenciar biometria
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
                <div className="flex items-start gap-3">
                  <LogOut className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Sair deste dispositivo
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Encerra a sessão autenticada atual neste navegador.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    void onLogout();
                  }}
                  className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-1.5 text-xs font-semibold text-rose-300 transition-colors hover:bg-rose-500/20"
                >
                  Sair da conta
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

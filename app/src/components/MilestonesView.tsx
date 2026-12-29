import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  Circle,
  Flag,
  Layers,
  Pencil,
  Pin,
  Plus,
  Repeat,
  RotateCw,
  Sparkles,
  Trash2,
} from "lucide-react";

import {
  formatDateBR,
  formatRecurrenceSummary,
  todayIsoDate,
} from "../lib/formatters";
import { agendaApi } from "../services/api";
import {
  MILESTONE_KIND_META,
  type MilestoneDetail,
  type MilestoneDistributeTopicsPayload,
  type MilestoneSummary,
  type Task,
  type TaskCreate,
  type WeekdayKey,
} from "../types/agenda";

interface MilestonesViewProps {
  milestones: MilestoneSummary[];
  loading: boolean;
  selectedMilestoneId: string | null;
  onSelectMilestone: (id: string | null) => void;
  onOpenNewMilestone: () => void;
  onEditMilestone: (milestone: MilestoneSummary) => void;
  onTogglePinMilestone: (milestone: MilestoneSummary) => Promise<void>;
  onDeleteMilestone: (milestone: MilestoneSummary) => Promise<void>;
  onRefreshAll: () => Promise<void>;
  onToggleTaskDone: (task: Task) => Promise<void>;
  onDeleteTask: (task: Task) => Promise<void>;
  onPlanWithAI?: (milestone: MilestoneDetail) => void;
}

const WEEKDAY_BTNS: Array<{ key: WeekdayKey; label: string }> = [
  { key: "mon", label: "Seg" },
  { key: "tue", label: "Ter" },
  { key: "wed", label: "Qua" },
  { key: "thu", label: "Qui" },
  { key: "fri", label: "Sex" },
  { key: "sat", label: "Sáb" },
  { key: "sun", label: "Dom" },
];

export function formatCountdownLabel(daysRemaining: number): string {
  if (daysRemaining === 0) {
    return "HOJE";
  }
  if (daysRemaining > 0) {
    return `D-${daysRemaining}`;
  }
  return `D+${Math.abs(daysRemaining)}`;
}

export function MilestonesView({
  milestones,
  loading,
  selectedMilestoneId,
  onSelectMilestone,
  onOpenNewMilestone,
  onEditMilestone,
  onTogglePinMilestone,
  onDeleteMilestone,
  onRefreshAll,
  onToggleTaskDone,
  onDeleteTask,
  onPlanWithAI,
}: MilestonesViewProps) {
  const [detail, setDetail] = useState<MilestoneDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Quick-add single step OR weekly cycle up to target_date
  const [addMode, setAddMode] = useState<"none" | "single" | "cycle" | "batch">(
    "none",
  );
  const [itemTitle, setItemTitle] = useState("");
  const [itemDate, setItemDate] = useState("");
  const [cycleDays, setCycleDays] = useState<WeekdayKey[]>(["tue", "thu"]);
  const [batchText, setBatchText] = useState("");
  const [batchStart, setBatchStart] = useState(() => todayIsoDate());
  const [batchDays, setBatchDays] = useState<WeekdayKey[]>([
    "mon",
    "tue",
    "wed",
    "thu",
    "fri",
  ]);
  const [submitting, setSubmitting] = useState(false);

  const loadDetail = async (id: string) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const data = await agendaApi.getMilestoneDetail(id);
      setDetail(data);
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : "Erro ao carregar plano da data-chave.",
      );
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedMilestoneId) {
      setDetail(null);
      setAddMode("none");
      return;
    }
    void loadDetail(selectedMilestoneId);
  }, [selectedMilestoneId]);

  const toggleDayInList = (
    list: WeekdayKey[],
    setter: (next: WeekdayKey[]) => void,
    day: WeekdayKey,
  ) => {
    setter(
      list.includes(day) ? list.filter((d) => d !== day) : [...list, day],
    );
  };

  const handleAddSingleOrCycle = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const cleaned = itemTitle.trim();
    if (!cleaned) {
      setDetailError("Informe o nome do treino, matéria ou etapa.");
      return;
    }
    if (addMode === "cycle" && cycleDays.length === 0) {
      setDetailError("Selecione ao menos um dia da semana para o ciclo.");
      return;
    }
    setSubmitting(true);
    setDetailError(null);
    try {
      const payload: TaskCreate =
        addMode === "cycle"
          ? {
              title: cleaned,
              due_on: todayIsoDate(),
              is_routine: true,
              recurrence_pattern: "custom_weekly",
              recurrence_weekdays: cycleDays,
              recurrence_until: detail.target_date,
              milestone_id: detail.id,
            }
          : {
              title: cleaned,
              due_on: itemDate || null,
              milestone_id: detail.id,
            };
      await agendaApi.createTask(payload);
      setItemTitle("");
      setItemDate("");
      setAddMode("none");
      await Promise.all([loadDetail(detail.id), onRefreshAll()]);
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : "Erro ao adicionar item ao plano.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDistributeBatch = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const titles = batchText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (titles.length === 0) {
      setDetailError("Cole ao menos 1 tópico (um por linha) para distribuir.");
      return;
    }
    if (batchDays.length === 0) {
      setDetailError("Selecione ao menos um dia da semana para distribuição.");
      return;
    }
    setSubmitting(true);
    setDetailError(null);
    try {
      const payload: MilestoneDistributeTopicsPayload = {
        titles,
        start_date: batchStart || todayIsoDate(),
        weekdays: batchDays,
      };
      await agendaApi.distributeMilestoneTopics(detail.id, payload);
      setBatchText("");
      setAddMode("none");
      await Promise.all([loadDetail(detail.id), onRefreshAll()]);
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : "Erro ao distribuir tópicos.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  // DETAIL VIEW (Master -> Detail clean mobile experience)
  if (selectedMilestoneId) {
    const meta = detail ? MILESTONE_KIND_META[detail.kind] : null;
    const todayIso = todayIsoDate();
    const overdueCount = detail
      ? detail.tasks.filter(
          (t) =>
            t.status === "pending" &&
            !t.is_skipped &&
            t.recurrence_pattern === "none" &&
            t.due_on !== null &&
            t.due_on < todayIso,
        ).length
      : 0;

    const handleRescheduleOverdue = async () => {
      if (!detail) return;
      setSubmitting(true);
      setDetailError(null);
      try {
        await agendaApi.rescheduleOverdueMilestoneTasks(detail.id);
        await Promise.all([loadDetail(detail.id), onRefreshAll()]);
      } catch (err) {
        setDetailError(
          err instanceof Error
            ? err.message
            : "Erro ao reencaixar etapas atrasadas.",
        );
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <div className="space-y-4">
        <div className="border-hairline flex flex-wrap items-center justify-between gap-2 border-b pb-3">
          <button
            type="button"
            onClick={() => onSelectMilestone(null)}
            className="hover:text-slate-50 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar para Marcos
          </button>

          {detail && meta && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  await onTogglePinMilestone(detail);
                  await loadDetail(detail.id);
                }}
                title={
                  detail.pinned_on_today
                    ? "Remover do topo do Hoje"
                    : "Fixar contador no topo do Hoje"
                }
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold transition-colors ${
                  detail.pinned_on_today
                    ? "border-brand-soft-edge bg-brand-soft text-accent"
                    : "border-edge bg-well text-slate-400 hover:text-slate-100"
                }`}
              >
                <Pin className="h-3 w-3" />
                {detail.pinned_on_today ? "No Hoje" : "Fixar no Hoje"}
              </button>
              <button
                type="button"
                onClick={() => onEditMilestone(detail)}
                aria-label="Editar data-chave"
                className="border-edge hover:bg-hover rounded-lg border p-1.5 text-slate-300"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {detailLoading && !detail ? (
          <div className="bg-well h-32 animate-pulse rounded-xl" />
        ) : detail && meta ? (
          <>
            {/* Hero Countdown & Progress Header */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold tracking-tight text-slate-50">
                      {detail.title}
                    </h2>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                    Data-alvo: {formatDateBR(detail.target_date)} ·{" "}
                    {detail.completed_items}/{detail.total_items} itens concluídos
                  </p>
                </div>

                <div className="text-right">
                  <span className="text-accent font-mono text-2xl font-bold tabular-nums">
                    {formatCountdownLabel(detail.days_remaining)}
                  </span>
                  <span className="block text-[11px] text-slate-500">
                    {detail.days_remaining === 0
                      ? "Dia da meta!"
                      : detail.days_remaining > 0
                        ? `faltam ${detail.days_remaining} dia(s)`
                        : `há ${Math.abs(detail.days_remaining)} dia(s)`}
                  </span>
                </div>
              </div>

              <div className="bg-well h-1.5 w-full overflow-hidden rounded-full">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${detail.progress_percent}%`,
                    backgroundColor: meta.barColor,
                  }}
                />
              </div>

              {detail.notes && (
                <p className="text-xs text-slate-400">{detail.notes}</p>
              )}
            </div>

            {/* 3 Plan Builder Actions */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                onClick={() =>
                  setAddMode(addMode === "single" ? "none" : "single")
                }
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                  addMode === "single"
                    ? "bg-brand text-brand-fg"
                    : "border-edge bg-well hover:bg-hover border text-slate-200"
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                Etapa / prazo
              </button>

              <button
                type="button"
                onClick={() =>
                  setAddMode(addMode === "cycle" ? "none" : "cycle")
                }
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  addMode === "cycle"
                    ? "bg-brand text-brand-fg"
                    : "border-edge bg-well hover:bg-hover border text-slate-200"
                }`}
              >
                <Repeat className="h-3.5 w-3.5" />
                Ciclo semanal até a data
              </button>

              <button
                type="button"
                onClick={() =>
                  setAddMode(addMode === "batch" ? "none" : "batch")
                }
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  addMode === "batch"
                    ? "bg-brand text-brand-fg"
                    : "border-edge bg-well hover:bg-hover border text-slate-200"
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                Distribuir tópicos
              </button>

              {overdueCount > 0 && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleRescheduleOverdue()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/12 px-3 py-1.5 text-xs font-semibold text-amber-400 transition-colors hover:bg-amber-500/20 disabled:opacity-50"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Reencaixar atrasados ({overdueCount})
                </button>
              )}

              {onPlanWithAI && (
                <button
                  type="button"
                  onClick={() => onPlanWithAI(detail)}
                  className="border-edge bg-panel hover:border-accent/60 text-accent inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Planejar com IA
                </button>
              )}
            </div>

            {detailError && (
              <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
                {detailError}
              </p>
            )}

            {/* Inline Form: Single Step OR Weekly Cycle */}
            {(addMode === "single" || addMode === "cycle") && (
              <form
                onSubmit={handleAddSingleOrCycle}
                className="border-edge bg-well space-y-3 rounded-xl border p-3.5"
              >
                <p className="text-xs font-semibold text-slate-200">
                  {addMode === "cycle"
                    ? `Novo ciclo semanal (encerra automaticamente em ${formatDateBR(detail.target_date)})`
                    : "Nova etapa / atividade do plano"}
                </p>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <input
                    type="text"
                    value={itemTitle}
                    onChange={(e) => setItemTitle(e.target.value)}
                    placeholder={
                      addMode === "cycle"
                        ? "Ex.: Treino de Velocidade, Direito Constitucional"
                        : "Ex.: Fechar buffet, Retirada do kit, Simulado 1"
                    }
                    className="border-edge bg-panel focus:border-accent rounded-lg border px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none sm:col-span-2"
                  />
                  {addMode === "single" && (
                    <input
                      type="date"
                      value={itemDate}
                      onChange={(e) => setItemDate(e.target.value)}
                      aria-label="Data opcional da etapa"
                      className="border-edge bg-panel focus:border-accent rounded-lg border px-3 py-2 font-mono text-xs text-slate-100 focus:outline-none"
                    />
                  )}
                </div>

                {addMode === "cycle" && (
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAY_BTNS.map((d) => {
                      const active = cycleDays.includes(d.key);
                      return (
                        <button
                          key={d.key}
                          type="button"
                          onClick={() =>
                            toggleDayInList(cycleDays, setCycleDays, d.key)
                          }
                          className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${
                            active
                              ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge"
                              : "border-edge bg-panel text-slate-400"
                          }`}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAddMode("none")}
                    className="px-2.5 py-1.5 text-xs text-slate-400 hover:text-slate-200"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="bg-brand hover:bg-brand-hover text-brand-fg rounded-lg px-3.5 py-1.5 text-xs font-bold disabled:opacity-50"
                  >
                    {submitting ? "Salvando…" : "Adicionar ao plano"}
                  </button>
                </div>
              </form>
            )}

            {/* Inline Form: Distribute Study / Training Topics Across Days */}
            {addMode === "batch" && (
              <form
                onSubmit={handleDistributeBatch}
                className="border-edge bg-well space-y-3 rounded-xl border p-3.5"
              >
                <p className="text-xs font-semibold text-slate-200">
                  Distribuir tópicos automaticamente até{" "}
                  {formatDateBR(detail.target_date)}
                </p>
                <textarea
                  rows={4}
                  value={batchText}
                  onChange={(e) => setBatchText(e.target.value)}
                  placeholder={
                    "Cole um tópico por linha, ex.:\nDir. Constitucional — Princípios\nPortuguês — Interpretação\nRLM — Proposições Lógicas"
                  }
                  className="border-edge bg-panel focus:border-accent w-full rounded-lg border px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1">
                    {WEEKDAY_BTNS.map((d) => {
                      const active = batchDays.includes(d.key);
                      return (
                        <button
                          key={d.key}
                          type="button"
                          onClick={() =>
                            toggleDayInList(batchDays, setBatchDays, d.key)
                          }
                          className={`rounded-md border px-2 py-1 text-[11px] font-semibold ${
                            active
                              ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge"
                              : "border-edge bg-panel text-slate-400"
                          }`}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-[11px] text-slate-400">
                      Início:
                    </label>
                    <input
                      type="date"
                      value={batchStart}
                      onChange={(e) => setBatchStart(e.target.value)}
                      className="border-edge bg-panel rounded-lg border px-2 py-1 font-mono text-xs text-slate-100"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAddMode("none")}
                    className="px-2.5 py-1.5 text-xs text-slate-400 hover:text-slate-200"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="bg-brand hover:bg-brand-hover text-brand-fg rounded-lg px-3.5 py-1.5 text-xs font-bold disabled:opacity-50"
                  >
                    {submitting ? "Distribuindo…" : "Agendar tópicos"}
                  </button>
                </div>
              </form>
            )}

            {/* Plan Items List */}
            {detail.tasks.length === 0 && detail.events.length === 0 ? (
              <div className="border-hairline rounded-xl border border-dashed py-10 text-center">
                <CalendarDays className="mx-auto h-6 w-6 text-slate-500" />
                <p className="mt-2.5 text-sm font-semibold text-slate-200">
                  Nenhuma etapa cadastrada neste plano ainda
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Adicione etapas com prazo, um ciclo semanal de treinos/estudos
                  ou distribua uma lista de tópicos até{" "}
                  {formatDateBR(detail.target_date)}.
                </p>
              </div>
            ) : (
              <ul className="divide-hairline border-hairline divide-y border-y">
                {detail.tasks.map((task) => {
                  const isDone = task.status === "done";
                  const isRoutine = task.recurrence_pattern !== "none";
                  return (
                    <li
                      key={task.id}
                      className="hover:bg-hover -mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition-colors"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await onToggleTaskDone(task);
                            await loadDetail(detail.id);
                          }}
                          aria-label={
                            isDone ? "Reabrir etapa" : "Concluir etapa"
                          }
                          className="mt-0.5 shrink-0 text-slate-400 hover:text-emerald-400"
                        >
                          {isDone ? (
                            <CheckCircle2 className="h-4.5 w-4.5 text-emerald-400" />
                          ) : (
                            <Circle className="h-4.5 w-4.5" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm font-medium ${
                              isDone
                                ? "text-slate-500 line-through"
                                : "text-slate-100"
                            }`}
                          >
                            {task.title}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500 tabular-nums">
                            {isRoutine ? (
                              <span className="text-accent inline-flex items-center gap-1">
                                <Repeat className="h-3 w-3" />
                                {formatRecurrenceSummary(
                                  task.recurrence_pattern,
                                  task.recurrence_weekdays,
                                )}
                                {task.recurrence_until
                                  ? ` · até ${formatDateBR(task.recurrence_until).slice(0, 5)}`
                                  : ""}
                              </span>
                            ) : task.due_on ? (
                              <span>{formatDateBR(task.due_on)}</span>
                            ) : (
                              <span>Sem data definida</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteTask(task);
                          await loadDetail(detail.id);
                        }}
                        aria-label={`Remover ${task.title}`}
                        className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-rose-500/15 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : null}
      </div>
    );
  }

  // MASTER LIST VIEW
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-400">
          Datas-chave com contador regressivo e planos integrados à sua Agenda.
        </p>
        <button
          type="button"
          onClick={onOpenNewMilestone}
          className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors"
        >
          <Plus className="h-3.5 w-3.5" />
          Nova data-chave
        </button>
      </div>

      {loading && milestones.length === 0 ? (
        <div className="space-y-2">
          {[0, 1].map((idx) => (
            <div key={idx} className="bg-well h-20 animate-pulse rounded-xl" />
          ))}
        </div>
      ) : milestones.length === 0 ? (
        <div className="border-hairline rounded-xl border border-dashed py-12 text-center">
          <Flag className="mx-auto h-7 w-7 text-slate-500" />
          <p className="mt-3 text-sm font-semibold text-slate-200">
            Nenhuma data-chave cadastrada
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-400">
            Cadastre metas como uma corrida, um concurso público ou um casamento
            para acompanhar o contador regressivo e distribuir seu plano na
            Agenda.
          </p>
          <button
            type="button"
            onClick={onOpenNewMilestone}
            className="bg-brand hover:bg-brand-hover text-brand-fg mt-4 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Criar primeira data-chave
          </button>
        </div>
      ) : (
        <ul className="divide-hairline border-hairline divide-y border-y">
          {milestones.map((ms) => {
            const meta = MILESTONE_KIND_META[ms.kind];
            const isConfirming = confirmDeleteId === ms.id;
            return (
              <li
                key={ms.id}
                className="hover:bg-hover -mx-2 rounded-lg px-2 py-3.5 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onSelectMilestone(ms.id)}
                    className="min-w-0 flex-1 space-y-2 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-100">
                        {ms.title}
                      </span>
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                      >
                        {meta.shortLabel}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatDateBR(ms.target_date)}
                      </span>
                      {ms.pinned_on_today && (
                        <span className="text-accent inline-flex items-center gap-0.5 text-[10px] font-semibold">
                          <Pin className="h-2.5 w-2.5" />
                          Hoje
                        </span>
                      )}
                    </div>

                    <div className="bg-well h-1 w-full overflow-hidden rounded-full">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${ms.progress_percent}%`,
                          backgroundColor: meta.barColor,
                        }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                      <span className="truncate">
                        {ms.next_item_title ? (
                          <>
                            Próximo:{" "}
                            <span className="font-medium text-slate-200">
                              {ms.next_item_title}
                            </span>
                            {ms.next_item_date
                              ? ` (${formatDateBR(ms.next_item_date).slice(0, 5)})`
                              : ""}
                          </>
                        ) : ms.total_items > 0 ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <Check className="h-3.5 w-3.5" />
                            Todas as etapas concluídas
                          </span>
                        ) : (
                          "Toque para montar o plano de preparação"
                        )}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {ms.completed_items}/{ms.total_items} ({ms.progress_percent}
                        %)
                      </span>
                    </div>
                  </button>

                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectMilestone(ms.id)}
                      className="text-right"
                    >
                      <span className="text-accent font-mono text-lg font-bold tabular-nums">
                        {formatCountdownLabel(ms.days_remaining)}
                      </span>
                    </button>

                    {isConfirming ? (
                      <div className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 p-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void onDeleteMilestone(ms);
                          }}
                          className="rounded-md bg-rose-500 px-2 py-0.5 text-[11px] font-semibold text-white"
                        >
                          Remover
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1.5 py-0.5 text-[11px] text-slate-300"
                        >
                          Não
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onEditMilestone(ms)}
                          aria-label={`Editar ${ms.title}`}
                          className="hover:bg-hover rounded-md p-1 text-slate-400 hover:text-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(ms.id)}
                          aria-label={`Remover ${ms.title}`}
                          className="rounded-md p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

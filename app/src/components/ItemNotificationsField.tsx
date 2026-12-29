import { useState } from "react";
import { Bell, BellOff, Plus, X } from "lucide-react";

import type {
  CustomNotificationRule,
  NotificationAnchor,
  NotificationMode,
  NotificationOffsetUnit,
} from "../types/agenda";

interface ItemNotificationsFieldProps {
  mode: NotificationMode;
  rules: CustomNotificationRule[];
  defaultSummary: string;
  suggestedRules: CustomNotificationRule[];
  supportsBeforeEnd?: boolean;
  disabled?: boolean;
  onChange: (
    nextMode: NotificationMode,
    nextRules: CustomNotificationRule[],
  ) => void;
}

const UNIT_LABELS: Record<NotificationOffsetUnit, string> = {
  minutes: "min",
  hours: "h",
  days: "dia(s)",
  weeks: "sem",
};

function formatRuleChip(rule: CustomNotificationRule): string {
  const anchorText =
    rule.anchor === "before_end" ? "antes do fim" : "antes";
  return `${rule.value} ${UNIT_LABELS[rule.unit]} ${anchorText}`;
}

export function ItemNotificationsField({
  mode,
  rules,
  defaultSummary,
  suggestedRules,
  supportsBeforeEnd = false,
  disabled = false,
  onChange,
}: ItemNotificationsFieldProps) {
  const [newVal, setNewVal] = useState("6");
  const [newUnit, setNewUnit] = useState<NotificationOffsetUnit>("hours");
  const [newAnchor, setNewAnchor] =
    useState<NotificationAnchor>("before_start");

  const handleSelectMode = (nextMode: NotificationMode) => {
    if (nextMode === "custom" && rules.length === 0) {
      onChange("custom", suggestedRules.map((r) => ({ ...r })));
      return;
    }
    onChange(nextMode, rules);
  };

  const handleAddRule = () => {
    const parsed = Math.min(365, Math.max(1, parseInt(newVal || "1", 10) || 1));
    const anchor: NotificationAnchor =
      supportsBeforeEnd && (newUnit === "minutes" || newUnit === "hours")
        ? newAnchor
        : "before_start";
    const duplicate = rules.some(
      (r) => r.value === parsed && r.unit === newUnit && r.anchor === anchor,
    );
    if (duplicate || rules.length >= 10) {
      return;
    }
    onChange("custom", [...rules, { value: parsed, unit: newUnit, anchor }]);
  };

  const handleRemoveRule = (index: number) => {
    const next = rules.filter((_, idx) => idx !== index);
    onChange("custom", next);
  };

  const applyQuickPreset = (preset: CustomNotificationRule[]) => {
    onChange(
      "custom",
      preset.map((r) => ({ ...r })),
    );
  };

  return (
    <div className="border-hairline space-y-2.5 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {mode === "muted" ? (
            <BellOff className="h-3.5 w-3.5 text-slate-400" />
          ) : (
            <Bell className="text-accent h-3.5 w-3.5" />
          )}
          <span className="text-xs font-semibold text-slate-200">
            Notificações no celular
          </span>
        </div>

        <div className="bg-well border-edge inline-flex rounded-lg border p-0.5 text-xs">
          <button
            type="button"
            disabled={disabled}
            onClick={() => handleSelectMode("default")}
            className={`rounded-md px-2 py-1 font-medium transition-colors ${
              mode === "default"
                ? "bg-brand text-brand-fg"
                : "text-slate-400 hover:text-slate-100"
            }`}
          >
            Padrão
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => handleSelectMode("custom")}
            className={`rounded-md px-2 py-1 font-medium transition-colors ${
              mode === "custom"
                ? "bg-brand text-brand-fg"
                : "text-slate-400 hover:text-slate-100"
            }`}
          >
            Personalizar
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => handleSelectMode("muted")}
            className={`rounded-md px-2 py-1 font-medium transition-colors ${
              mode === "muted"
                ? "bg-rose-500/20 text-rose-300"
                : "text-slate-400 hover:text-slate-100"
            }`}
          >
            Silenciar
          </button>
        </div>
      </div>

      {mode === "default" && (
        <p className="text-xs text-slate-400">
          Sugestão aplicada: <span className="text-slate-200">{defaultSummary}</span>
        </p>
      )}

      {mode === "muted" && (
        <p className="text-xs text-slate-400">
          Nenhum alerta individual será disparado para este item.
        </p>
      )}

      {mode === "custom" && (
        <div className="space-y-2.5">
          {rules.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {rules.map((rule, idx) => (
                <span
                  key={`${rule.anchor}-${rule.value}-${rule.unit}-${idx}`}
                  className="bg-well border-edge inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-xs text-slate-100 tabular-nums"
                >
                  <span>{formatRuleChip(rule)}</span>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`Remover alerta ${formatRuleChip(rule)}`}
                    onClick={() => handleRemoveRule(idx)}
                    className="text-slate-400 transition-colors hover:text-rose-400"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-amber-300">
              Adicione ao menos um alerta abaixo ou volte para Padrão.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="number"
              min={1}
              max={365}
              value={newVal}
              disabled={disabled}
              onChange={(e) => setNewVal(e.target.value)}
              aria-label="Quantidade de tempo antes do evento"
              className="border-edge bg-well focus:border-accent w-16 rounded-lg border px-2 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:outline-none"
            />
            <select
              value={newUnit}
              disabled={disabled}
              onChange={(e) =>
                setNewUnit(e.target.value as NotificationOffsetUnit)
              }
              aria-label="Unidade do alerta"
              className="border-edge bg-well focus:border-accent rounded-lg border px-2 py-1.5 text-xs text-slate-100 focus:outline-none"
            >
              <option value="minutes">minutos</option>
              <option value="hours">horas</option>
              <option value="days">dias (08:05)</option>
              <option value="weeks">semanas (08:05)</option>
            </select>

            {supportsBeforeEnd &&
              (newUnit === "minutes" || newUnit === "hours") && (
                <select
                  value={newAnchor}
                  disabled={disabled}
                  onChange={(e) =>
                    setNewAnchor(e.target.value as NotificationAnchor)
                  }
                  aria-label="Referência do alerta"
                  className="border-edge bg-well focus:border-accent rounded-lg border px-2 py-1.5 text-xs text-slate-100 focus:outline-none"
                >
                  <option value="before_start">antes do início</option>
                  <option value="before_end">antes de terminar</option>
                </select>
              )}

            <button
              type="button"
              disabled={disabled || rules.length >= 10}
              onClick={handleAddRule}
              className="border-edge hover:bg-hover inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-slate-100 transition-colors disabled:opacity-50"
            >
              <Plus className="text-accent h-3.5 w-3.5" />
              <span>Adicionar</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-slate-400">Atalhos:</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                applyQuickPreset([
                  { value: 3, unit: "days", anchor: "before_start" },
                  { value: 1, unit: "days", anchor: "before_start" },
                  { value: 6, unit: "hours", anchor: "before_start" },
                ])
              }
              className="border-edge hover:bg-hover rounded-md border px-2 py-0.5 font-mono text-xs text-slate-300 transition-colors"
            >
              3d · 1d · 6h
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                applyQuickPreset([
                  { value: 14, unit: "days", anchor: "before_start" },
                  { value: 7, unit: "days", anchor: "before_start" },
                  { value: 3, unit: "days", anchor: "before_start" },
                  { value: 1, unit: "days", anchor: "before_start" },
                ])
              }
              className="border-edge hover:bg-hover rounded-md border px-2 py-0.5 font-mono text-xs text-slate-300 transition-colors"
            >
              14d · 7d · 3d · 1d
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Alertas em horas/minutos que caírem na madrugada (22:00–04:35) são
            antecipados para 21:45.
          </p>
        </div>
      )}
    </div>
  );
}

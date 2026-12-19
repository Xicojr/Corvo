import type { TaskPriority } from "../types/agenda";
import type { FinancialKind } from "../types/finance";

export interface ParsedQuickFinance {
  kind: FinancialKind;
  amount: number;
  description: string;
}

export interface ParsedQuickTask {
  title: string;
  priority: TaskPriority;
}

export function isLikelyUrl(raw: string): boolean {
  return /^https?:\/\/\S+/i.test(raw.trim());
}

/**
 * Parse natural short expressions like:
 * - "Almoço 38" -> expense, 38.00, "Almoço"
 * - "Mercado 142,50" -> expense, 142.50, "Mercado"
 * - "R$ 24,90 Uber" -> expense, 24.90, "Uber"
 * - "+Freela 1500" -> income, 1500.00, "Freela"
 */
export function parseQuickFinanceInput(raw: string): ParsedQuickFinance | null {
  let text = raw.trim();
  if (!text) {
    return null;
  }

  let kind: FinancialKind = "expense";
  if (text.startsWith("+")) {
    kind = "income";
    text = text.slice(1).trim();
  } else if (text.startsWith("-")) {
    kind = "expense";
    text = text.slice(1).trim();
  }

  // Remove optional currency token "R$"
  text = text.replace(/\bR\$\s*/gi, "").trim();

  // Match trailing number: "Mercado 142,50" or "Mercado 1.250,90"
  const trailingMatch = text.match(/^(.+?)\s+(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)$/);
  // Match leading number: "142,50 Mercado"
  const leadingMatch = !trailingMatch
    ? text.match(/^(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s+(.+)$/)
    : null;

  let descRaw = "";
  let numRaw = "";

  if (trailingMatch) {
    descRaw = trailingMatch[1].trim();
    numRaw = trailingMatch[2].trim();
  } else if (leadingMatch) {
    numRaw = leadingMatch[1].trim();
    descRaw = leadingMatch[2].trim();
  } else {
    return null;
  }

  // Normalize PT-BR thousands/decimal format
  const normalizedNum =
    numRaw.includes(",") && numRaw.includes(".")
      ? numRaw.replace(/\./g, "").replace(",", ".")
      : numRaw.replace(",", ".");

  const amount = Number(normalizedNum);
  if (!Number.isFinite(amount) || amount <= 0 || !descRaw) {
    return null;
  }

  return {
    kind,
    amount: Math.round(amount * 100) / 100,
    description: descRaw,
  };
}

export function parseQuickTaskInput(raw: string): ParsedQuickTask | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const isHigh = trimmed.endsWith("!");
  const title = trimmed.replace(/!+$/, "").trim();
  if (!title) {
    return null;
  }
  return {
    title,
    priority: isHigh ? "high" : "medium",
  };
}

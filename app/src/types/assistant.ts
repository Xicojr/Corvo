export type AssistantRole = "user" | "assistant";
export type MutatedModule = "finance" | "agenda" | "jobs" | "context";

export interface AssistantStatus {
  configured: boolean;
  model: string;
  active_context_docs_count?: number;
}

export interface AssistantContextDoc {
  id: string;
  slug: string;
  title: string;
  content: string;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface AssistantContextDocUpsert {
  title: string;
  content: string;
  is_active?: boolean;
  sort_order?: number;
}

export interface AssistantHistoryMessage {
  role: AssistantRole;
  content: string;
}

export interface AssistantToolExecution {
  tool: string;
  summary: string;
}

export interface AssistantChatResponse {
  reply: string;
  actions_executed: AssistantToolExecution[];
  mutated_modules: MutatedModule[];
}

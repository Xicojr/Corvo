export type AssistantRole = "user" | "assistant";
export type MutatedModule = "finance" | "agenda" | "jobs";

export interface AssistantStatus {
  configured: boolean;
  model: string;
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

export type ActivitySource = "user_action" | "external_api";
export type ActivityStatus = "success" | "error";

export interface ActivityLogItem {
  id: string;
  source: ActivitySource;
  module: string;
  action: string;
  method: string | null;
  path: string | null;
  provider: string | null;
  status: ActivityStatus;
  status_code: number | null;
  duration_ms: number | null;
  summary: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ActivityLogSummary {
  total_24h: number;
  user_actions_24h: number;
  external_apis_24h: number;
  errors_24h: number;
}

export interface ActivityLogListResponse {
  items: ActivityLogItem[];
  summary: ActivityLogSummary;
}

// Types mirroring docs/api.md. Money and quantities are decimal strings, never floats.

export type Role = "admin" | "reviewer";

export interface User {
  id: string;
  email: string;
  role: Role;
}

export interface SessionResponse {
  user: User;
  csrf_token: string;
}

export interface AuthConfig {
  demo_mode: boolean;
  demo_credentials: { email: string; password: string } | null;
}

export type DocumentStatus =
  "uploaded" | "processing" | "needs_review" | "approved" | "rejected" | "exported" | "failed";

export const TERMINAL_STATUSES: DocumentStatus[] = [
  "needs_review",
  "approved",
  "failed",
  "rejected",
  "exported",
];

export type IssueRule =
  | "required_missing"
  | "line_items_sum"
  | "totals"
  | "date_parse"
  | "due_date"
  | "duplicate"
  | "currency";

export type Severity = "error" | "warning";

export interface IssueSummary {
  rule: IssueRule | string;
  severity: Severity;
  message: string;
}

export interface Issue extends IssueSummary {
  id: string;
  field: string | null;
}

export interface DocumentSummary {
  id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  page_count: number;
  status: DocumentStatus;
  vendor_name: string | null;
  vendor_tax_id: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  total_amount: string | null;
  currency: string | null;
  flagged_fields: number;
  issues: IssueSummary[];
  processing_ms: number | null;
  cost_usd: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export type FieldKind = "text" | "date" | "amount" | "currency";
export type FieldSource = "azure" | "llm" | "manual";

export interface BBox {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Field {
  name: string;
  label: string;
  kind: FieldKind;
  value: string | null;
  confidence: number | null;
  source: FieldSource | null;
  required: boolean;
  flagged: boolean;
  bbox: BBox | null;
}

export interface LineItem {
  id: string;
  position: number;
  description: string | null;
  quantity: string | null;
  unit_price: string | null;
  amount: string | null;
  source: FieldSource | null;
  confidence: Partial<Record<"description" | "quantity" | "unit_price" | "amount", number | null>>;
}

export interface LineItemInput {
  description: string | null;
  quantity: string | null;
  unit_price: string | null;
  amount: string | null;
}

export interface Correction {
  id: string;
  field: string;
  old_value: string | null;
  new_value: string | null;
  user_email: string | null;
  created_at: string;
}

export type ExportDestination = "sheets" | "webhook" | "csv";
export type ExportStatus = "queued" | "sent" | "failed" | "skipped";

export interface ExportRecord {
  id: string;
  document_id: string;
  document_filename: string;
  invoice_number: string | null;
  destination: ExportDestination;
  status: ExportStatus;
  attempts: number;
  detail: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentDetail extends Omit<DocumentSummary, "issues"> {
  fields: Field[];
  line_items: LineItem[];
  issues: Issue[];
  corrections: Correction[];
  exports: ExportRecord[];
  threshold: number;
  models: { ocr: string; llm: string };
  reject_reason: string | null;
}

export type StatusCounts = Record<"all" | DocumentStatus, number>;

export interface DocumentList {
  items: DocumentSummary[];
  total: number;
  page: number;
  page_size: number;
  counts: StatusCounts;
}

export interface DocumentStats {
  total: number;
  today: number;
  needs_review: number;
  approved: number;
  exported: number;
  failed: number;
  auto_cleared_pct: number;
  avg_processing_ms: number | null;
  avg_cost_usd: string | null;
}

export interface DocumentPatch {
  fields?: Record<string, string | null>;
  line_items?: LineItemInput[];
}

export interface ExportList {
  items: ExportRecord[];
  total: number;
  page: number;
  page_size: number;
  stats: { total: number; sent: number; failed: number; success_rate: number };
}

export interface TestWebhookResult {
  ok: boolean;
  status_code: number | null;
  detail: string | null;
}

export type RuleKey = "line_items_sum" | "totals" | "dates" | "duplicate" | "currency";

export interface Settings {
  confidence_threshold: number;
  auto_approve: boolean;
  llm_fallback: boolean;
  rules: Record<RuleKey, boolean>;
  google_sheet_id: string | null;
  webhook_url: string | null;
  integrations: { azure: boolean; llm: boolean; sheets: boolean; webhook: boolean };
  demo_mode: boolean;
  storage_backend: string;
  worker_mode: string;
  retention_days: number;
  llm_model: string;
}

export type SettingsUpdate = Partial<
  Pick<
    Settings,
    | "confidence_threshold"
    | "auto_approve"
    | "llm_fallback"
    | "rules"
    | "google_sheet_id"
    | "webhook_url"
  >
>;

export interface ManagedUser {
  id: string;
  email: string;
  role: Role;
  is_active: boolean;
  created_at: string;
}

export interface UsageSummary {
  today_cost_usd: string | number;
  daily_cap_usd: string | number;
  docs_today: number;
  demo_mode: boolean;
  retention_hours: number;
}

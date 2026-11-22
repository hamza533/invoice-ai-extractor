"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { PageContainer, PageHeader } from "@/components/app-shell";
import { Icon } from "@/components/icon";
import { useSession } from "@/components/session";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { errorMessage, settingsApi, usage, usersApi } from "@/lib/api";
import { formatDateTime, formatUsd } from "@/lib/format";
import type {
  ManagedUser,
  Role,
  RuleKey,
  Settings,
  SettingsUpdate,
  UsageSummary,
} from "@/lib/types";
import { cn } from "@/lib/utils";

const RULES: { key: RuleKey; label: string; description: string }[] = [
  {
    key: "line_items_sum",
    label: "Line items sum to subtotal",
    description: "Flags the subtotal when the line amounts differ by more than 0.01.",
  },
  {
    key: "totals",
    label: "Subtotal + tax = total",
    description: "Flags the total when subtotal plus tax differs by more than 0.01.",
  },
  {
    key: "dates",
    label: "Dates parse, due date ≥ invoice date",
    description: "Flags unreadable dates and due dates before the invoice date.",
  },
  {
    key: "duplicate",
    label: "Duplicate detection",
    description: "Flags an invoice whose vendor, number and total already exist.",
  },
  {
    key: "currency",
    label: "Valid ISO 4217 currency",
    description: "Flags currency codes that are not valid ISO 4217 codes.",
  },
];

function Section({
  title,
  icon,
  description,
  children,
}: {
  title: string;
  icon: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl bg-surface-container-lowest shadow-sm">
      <header className="flex items-start gap-space-sm border-b border-surface-container px-space-lg py-space-md lg:px-space-xl">
        <Icon name={icon} className="mt-0.5 text-xl text-primary" />
        <div>
          <h2 className="text-body-base font-semibold text-on-surface">{title}</h2>
          {description && <p className="text-body-sm text-on-surface-variant">{description}</p>}
        </div>
      </header>
      <div className="space-y-space-lg p-space-lg lg:p-space-xl">{children}</div>
    </section>
  );
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-space-lg">
      <div>
        <label htmlFor={id} className="text-body-sm font-semibold text-on-surface">
          {label}
        </label>
        <p className="text-body-sm text-on-surface-variant">{description}</p>
      </div>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        data-testid={id}
      />
    </div>
  );
}

function StatusDot({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center justify-between rounded-lg bg-surface-container-low px-space-md py-space-sm">
      <span className="text-body-sm text-on-surface">{label}</span>
      <span
        className={cn(
          "inline-flex items-center gap-1 text-label-caps uppercase",
          ok ? "text-emerald-700" : "text-on-surface-variant",
        )}
      >
        <span className={cn("h-1.5 w-1.5 rounded-full", ok ? "bg-emerald-500" : "bg-outline")} />
        {ok ? "Connected" : "Not configured"}
      </span>
    </div>
  );
}

function EnvRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-space-md border-b border-surface-container py-space-sm last:border-0">
      <span className="text-body-sm text-on-surface-variant">{label}</span>
      <span className="text-right font-mono text-data-mono-sm text-on-surface">{value}</span>
    </div>
  );
}

export default function SettingsPage() {
  const { isAdmin, demoMode } = useSession();
  const [saved, setSaved] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [usageSummary, setUsageSummary] = useState<UsageSummary | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    settingsApi
      .get()
      .then((s) => {
        setSaved(s);
        setDraft(s);
      })
      .catch((e) => toast.error("Could not load settings", { description: errorMessage(e) }));
    usage
      .summary()
      .then(setUsageSummary)
      .catch(() => undefined);
  }, []);

  const isDemo = demoMode || saved?.demo_mode === true;
  const canEdit = isAdmin && !isDemo;

  const patch = useMemo<SettingsUpdate>(() => {
    if (!saved || !draft) return {};
    const p: SettingsUpdate = {};
    if (draft.confidence_threshold !== saved.confidence_threshold)
      p.confidence_threshold = draft.confidence_threshold;
    if (draft.auto_approve !== saved.auto_approve) p.auto_approve = draft.auto_approve;
    if (draft.llm_fallback !== saved.llm_fallback) p.llm_fallback = draft.llm_fallback;
    if (JSON.stringify(draft.rules) !== JSON.stringify(saved.rules)) p.rules = draft.rules;
    if ((draft.google_sheet_id ?? "") !== (saved.google_sheet_id ?? ""))
      p.google_sheet_id = draft.google_sheet_id?.trim() || null;
    if ((draft.webhook_url ?? "") !== (saved.webhook_url ?? ""))
      p.webhook_url = draft.webhook_url?.trim() || null;
    return p;
  }, [saved, draft]);
  const dirty = Object.keys(patch).length > 0;

  async function save() {
    setSaving(true);
    try {
      const s = await settingsApi.update(patch);
      setSaved(s);
      setDraft(s);
      toast.success("Settings saved");
    } catch (e) {
      toast.error("Could not save settings", { description: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  }

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));

  if (!draft || !saved) {
    return (
      <PageContainer>
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <PageHeader
        title="Settings & rules"
        description="How extraction, validation and exports behave."
        actions={
          <>
            {dirty && canEdit && (
              <Button variant="secondary" onClick={() => setDraft(saved)} disabled={saving}>
                Discard
              </Button>
            )}
            <Button
              onClick={() => void save()}
              disabled={!canEdit || !dirty || saving}
              data-testid="settings-save"
            >
              <Icon name="save" className="text-base" />
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </>
        }
      />

      {(!isAdmin || isDemo) && (
        <div
          className="flex items-start gap-space-sm rounded-lg border-l-4 border-secondary bg-secondary-fixed/50 p-space-md text-body-sm text-on-secondary-fixed"
          data-testid="settings-readonly"
        >
          <Icon name="lock" className="text-lg" />
          <p>
            {!isAdmin
              ? "Only admins can change settings. You can see the current configuration below."
              : "Settings are read-only in demo mode."}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-space-xl xl:grid-cols-3">
        <div className="flex flex-col gap-space-xl xl:col-span-2">
          <Section
            title="Extraction"
            icon="document_scanner"
            description="Fields below the threshold are sent to review."
          >
            <div>
              <div className="mb-space-sm flex items-center justify-between">
                <Label htmlFor="threshold">Confidence threshold</Label>
                <span
                  className="font-mono text-data-mono-lg text-primary"
                  data-testid="threshold-value"
                >
                  {Math.round(draft.confidence_threshold * 100)}%
                </span>
              </div>
              <Slider
                id="threshold"
                min={50}
                max={99}
                step={1}
                value={[Math.round(draft.confidence_threshold * 100)]}
                onValueChange={([v]) => set("confidence_threshold", v / 100)}
                disabled={!canEdit}
                aria-label="Confidence threshold"
              />
              <div className="mt-space-xs flex justify-between font-mono text-data-mono-sm text-on-surface-variant">
                <span>50%</span>
                <span>99%</span>
              </div>
            </div>
            <ToggleRow
              id="llm-fallback"
              label="LLM fallback"
              description="Ask Gemini Flash to fill required fields that Azure missed or scored below the threshold."
              checked={draft.llm_fallback}
              onChange={(v) => set("llm_fallback", v)}
              disabled={!canEdit}
            />
            <ToggleRow
              id="auto-approve"
              label="Auto-approve clean documents"
              description="Approve documents with no low-confidence fields and no rule errors without review."
              checked={draft.auto_approve}
              onChange={(v) => set("auto_approve", v)}
              disabled={!canEdit}
            />
          </Section>

          <Section
            title="Validation rules"
            icon="rule"
            description="Checks that run after every extraction and edit."
          >
            {RULES.map((r) => (
              <ToggleRow
                key={r.key}
                id={`rule-${r.key}`}
                label={r.label}
                description={r.description}
                checked={draft.rules[r.key] ?? false}
                onChange={(v) => set("rules", { ...draft.rules, [r.key]: v })}
                disabled={!canEdit}
              />
            ))}
          </Section>

          <Section title="Integrations" icon="hub" description="Where approved data is sent.">
            <div className="grid grid-cols-1 gap-space-lg md:grid-cols-2">
              <div className="space-y-space-xs">
                <Label htmlFor="sheet-id">Google Sheet ID</Label>
                <Input
                  id="sheet-id"
                  value={draft.google_sheet_id ?? ""}
                  onChange={(e) => set("google_sheet_id", e.target.value)}
                  disabled={!canEdit}
                  placeholder="1AbC…"
                  className="font-mono text-data-mono-base"
                />
              </div>
              <div className="space-y-space-xs">
                <Label htmlFor="webhook-url">Webhook URL</Label>
                <Input
                  id="webhook-url"
                  type="url"
                  value={draft.webhook_url ?? ""}
                  onChange={(e) => set("webhook_url", e.target.value)}
                  disabled={!canEdit}
                  placeholder="https://example.com/hooks/invoices"
                  className="font-mono text-data-mono-base"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-space-sm sm:grid-cols-2">
              <StatusDot ok={draft.integrations.azure} label="Azure Document Intelligence" />
              <StatusDot ok={draft.integrations.llm} label="Gemini (LLM fallback)" />
              <StatusDot ok={draft.integrations.sheets} label="Google Sheets" />
              <StatusDot ok={draft.integrations.webhook} label="Webhook" />
            </div>
          </Section>

          {isAdmin && <UsersSection demoMode={isDemo} />}
        </div>

        <aside className="flex flex-col gap-space-xl">
          <Section title="Environment" icon="dns">
            <div>
              <EnvRow label="Demo mode" value={saved.demo_mode ? "On" : "Off"} />
              <EnvRow label="Storage backend" value={saved.storage_backend} />
              <EnvRow label="Worker mode" value={saved.worker_mode} />
              <EnvRow
                label="Retention"
                value={
                  saved.demo_mode && usageSummary
                    ? `${usageSummary.retention_hours} hours`
                    : `${saved.retention_days} days`
                }
              />
              <EnvRow label="LLM model" value={saved.llm_model} />
              {saved.demo_mode && usageSummary && (
                <>
                  <EnvRow
                    label="Today's cost / cap"
                    value={`${formatUsd(usageSummary.today_cost_usd)} / ${formatUsd(usageSummary.daily_cap_usd)}`}
                  />
                  <EnvRow label="Documents today" value={usageSummary.docs_today} />
                </>
              )}
            </div>
          </Section>
        </aside>
      </div>
    </PageContainer>
  );
}

function UsersSection({ demoMode }: { demoMode: boolean }) {
  const [users, setUsers] = useState<ManagedUser[] | null>(null);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("reviewer");
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    usersApi
      .list()
      .then(setUsers)
      .catch((e) => toast.error("Could not load users", { description: errorMessage(e) }));
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 12) {
      setFormError("The password must be at least 12 characters.");
      return;
    }
    setCreating(true);
    setFormError(null);
    try {
      const u = await usersApi.create(email.trim(), password, role);
      setUsers((list) => [...(list ?? []), u]);
      toast.success(`Created ${u.email}`);
      setOpen(false);
      setEmail("");
      setPassword("");
      setRole("reviewer");
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  return (
    <Section
      title="Users"
      icon="group"
      description="People who can sign in. Admins change settings; reviewers review and export."
    >
      <div className="flex justify-end">
        <Button
          size="sm"
          onClick={() => setOpen(true)}
          disabled={demoMode}
          data-testid="create-user"
        >
          <Icon name="person_add" className="text-base" />
          Add user
        </Button>
      </div>
      {users === null ? (
        <Skeleton className="h-24" />
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full text-left text-body-sm">
            <thead className="text-label-caps uppercase text-on-surface-variant">
              <tr>
                <th className="py-space-xs pr-space-md">Email</th>
                <th className="py-space-xs pr-space-md">Role</th>
                <th className="py-space-xs pr-space-md">Status</th>
                <th className="py-space-xs">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-space-sm pr-space-md text-on-surface">{u.email}</td>
                  <td className="py-space-sm pr-space-md">
                    <span className="rounded bg-surface-container px-1.5 py-0.5 text-label-caps uppercase text-on-surface-variant">
                      {u.role}
                    </span>
                  </td>
                  <td className="py-space-sm pr-space-md text-on-surface-variant">
                    {u.is_active ? "Active" : "Disabled"}
                  </td>
                  <td className="py-space-sm font-mono text-data-mono-sm text-on-surface-variant">
                    {formatDateTime(u.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form onSubmit={create} className="grid gap-space-lg">
            <DialogHeader>
              <DialogTitle>Add a user</DialogTitle>
              <DialogDescription>
                Share the password with them through a secure channel.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-space-xs">
              <Label htmlFor="new-email">Email</Label>
              <Input
                id="new-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-space-xs">
              <Label htmlFor="new-password">Password (at least 12 characters)</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div className="space-y-space-xs">
              <Label htmlFor="new-role">Role</Label>
              <Select value={role} onValueChange={(v) => setRole(v as Role)}>
                <SelectTrigger id="new-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="reviewer">Reviewer</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {formError && (
              <p className="text-body-sm text-error" role="alert">
                {formError}
              </p>
            )}
            <DialogFooter>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={creating}>
                {creating ? "Creating…" : "Create user"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

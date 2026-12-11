"use client";

import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  Flag,
  Loader2,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldAlert,
  UserX,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { REPORT_REASONS } from "@/components/report-dialog";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { GlassCard } from "@/components/ui/glass-card";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import type {
  AdminReportedUserGroup,
  AdminReportRow,
  AdminReportsResponse,
} from "@/lib/types";
import { cn } from "@/lib/utils";

type PendingAction =
  | {
      kind: "review" | "dismiss";
      report: AdminReportRow;
      userName: string;
    }
  | {
      kind: "warn" | "suspend" | "ban" | "confirm-ban" | "unban";
      userId: number;
      userName: string;
      reportId?: number;
      defaultReason?: string;
    };

function accountBadge(group: AdminReportedUserGroup) {
  if (group.auto_banned && group.needs_admin_review) {
    return (
      <Badge variant="destructive" className="gap-1 rounded-full text-[10px] font-bold">
        <ShieldAlert className="size-3" aria-hidden="true" />
        Auto-banned · Review required
      </Badge>
    );
  }
  if (group.account_status === "banned") {
    return (
      <Badge variant="destructive" className="rounded-full text-[10px]">
        Banned {group.ban_type === "auto" ? "(Auto)" : "(Manual)"}
      </Badge>
    );
  }
  if (group.account_status === "suspended") {
    return (
      <Badge className="rounded-full bg-orange-600 text-[10px] text-white">
        Suspended
      </Badge>
    );
  }
  if (group.account_status === "warned") {
    return (
      <Badge className="rounded-full bg-amber-500/20 text-[10px] text-amber-700 dark:text-amber-300">
        Warned
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="rounded-full text-[10px]">
      Active
    </Badge>
  );
}

function reportStatusBadge(status: string) {
  switch (status) {
    case "new":
      return (
        <Badge className="rounded-full bg-[var(--lime)] text-[10px] font-bold text-[var(--lime-ink)]">
          New
        </Badge>
      );
    case "reviewed":
      return (
        <Badge variant="secondary" className="rounded-full bg-sky-500/15 text-[10px] text-sky-700 dark:text-sky-300">
          Reviewed
        </Badge>
      );
    case "dismissed":
      return (
        <Badge variant="outline" className="rounded-full text-[10px] text-muted-foreground">
          Dismissed
        </Badge>
      );
    case "action_taken":
      return (
        <Badge className="rounded-full bg-emerald-600 text-[10px] text-white">
          Action taken
        </Badge>
      );
    default:
      return (
        <Badge variant="secondary" className="rounded-full text-[10px]">
          {status}
        </Badge>
      );
  }
}

export default function AdminReportsPage() {
  const { user } = useAuth();
  const [data, setData] = useState<AdminReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [reasonFilter, setReasonFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [search, setSearch] = useState("");

  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [actionNote, setActionNote] = useState("");
  const [actionReasonCat, setActionReasonCat] = useState("harassment");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!user?.is_admin) {
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      try {
        const params = new URLSearchParams();
        if (statusFilter !== "all") params.set("status", statusFilter);
        if (reasonFilter !== "all") params.set("reason", reasonFilter);
        if (dateFrom) params.set("date_from", dateFrom);
        if (dateTo) params.set("date_to", dateTo);
        if (search.trim()) params.set("q", search.trim());
        const qs = params.toString();
        const res = await api.get<AdminReportsResponse>(
          `/api/admin/reports${qs ? `?${qs}` : ""}`
        );
        setData(res);
      } catch (err) {
        if (!silent) {
          toast.error(err instanceof Error ? err.message : "Failed to load safety reports");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [user?.is_admin, statusFilter, reasonFilter, dateFrom, dateTo, search]
  );

  useEffect(() => {
    load(false);
    const interval = window.setInterval(() => load(true), 8000);
    return () => window.clearInterval(interval);
  }, [load]);

  if (!user?.is_admin) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Admin moderation"
          title="Safety Reports"
          description="Review user safety reports, issue warnings, and manage suspensions or bans."
        />
        <EmptyState
          icon={Shield}
          title="Admin access required"
          description="Only administrators can access the safety reports queue."
        />
      </div>
    );
  }

  function openAction(next: PendingAction) {
    setActionNote("");
    if ("defaultReason" in next && next.defaultReason) {
      setActionReasonCat(next.defaultReason);
    } else {
      setActionReasonCat("harassment");
    }
    setPendingAction(next);
  }

  async function submitAction(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingAction) return;
    const trimmed = actionNote.trim();
    if (trimmed.length < 2) {
      toast.error("Please enter a short note (at least 2 characters).");
      return;
    }

    setBusy(true);
    try {
      if (pendingAction.kind === "review") {
        await api.post(`/api/admin/reports/${pendingAction.report.id}/review`, {
          note: trimmed,
        });
        toast.success("Report marked reviewed");
      } else if (pendingAction.kind === "dismiss") {
        await api.post(`/api/admin/reports/${pendingAction.report.id}/dismiss`, {
          note: trimmed,
        });
        toast.success("Report dismissed and removed from active count");
      } else if (pendingAction.kind === "warn") {
        await api.post(`/api/admin/users/${pendingAction.userId}/warn`, {
          note: trimmed,
          reason: actionReasonCat,
          report_id: pendingAction.reportId,
        });
        toast.success(`Warning sent to ${pendingAction.userName}`);
      } else if (pendingAction.kind === "suspend") {
        await api.post(`/api/admin/users/${pendingAction.userId}/suspend`, {
          reason_category: actionReasonCat,
          note: trimmed,
          report_id: pendingAction.reportId,
        });
        toast.success(`Suspended ${pendingAction.userName}`);
      } else if (pendingAction.kind === "ban") {
        await api.post(`/api/admin/users/${pendingAction.userId}/ban`, {
          reason_category: actionReasonCat,
          note: trimmed,
          report_id: pendingAction.reportId,
        });
        toast.success(`Banned ${pendingAction.userName}`);
      } else if (pendingAction.kind === "confirm-ban") {
        await api.post(`/api/admin/users/${pendingAction.userId}/confirm-ban`, {
          note: trimmed,
        });
        toast.success(`Auto-ban confirmed for ${pendingAction.userName}`);
      } else if (pendingAction.kind === "unban") {
        await api.post(`/api/admin/users/${pendingAction.userId}/unban`, {
          note: trimmed,
        });
        toast.success(`Ban reversed and count reset for ${pendingAction.userName}`);
      }
      setPendingAction(null);
      await load(true);
      window.dispatchEvent(new Event("cb-refresh-notifications"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  const groups = data?.groups ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Trust & safety moderation"
        title="Reports"
        description="Grouped by reported user. Every action requires a short note and is logged with admin identity and timestamp."
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() => load(false)}
          disabled={loading}
          className="rounded-full"
        >
          <RefreshCw className="size-4" aria-hidden="true" /> Refresh
        </Button>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="New reports"
          value={String(data?.new_reports_count ?? 0)}
          numericValue={data?.new_reports_count ?? 0}
          subtitle="awaiting triage"
          icon={Flag}
          highlighted={(data?.new_reports_count ?? 0) > 0}
        />
        <StatCard
          title="Auto-banned"
          value={String(data?.auto_banned_review_count ?? 0)}
          numericValue={data?.auto_banned_review_count ?? 0}
          subtitle="pending admin review"
          icon={ShieldAlert}
          highlighted={(data?.auto_banned_review_count ?? 0) > 0}
        />
        <StatCard
          title="Reported users"
          value={String(groups.length)}
          numericValue={groups.length}
          subtitle={`${data?.total_matching_reports ?? 0} matching reports`}
          icon={UserX}
        />
        <StatCard
          title="Thresholds"
          value={`${data?.warning_threshold ?? 5} / ${data?.auto_ban_threshold ?? 15}`}
          subtitle={`warn / auto-ban (${data?.report_expiry_days ?? 90}d expiry)`}
          icon={Clock}
        />
      </div>

      {/* Filters */}
      <GlassCard className="p-4">
        <div className="grid gap-3 md:grid-cols-5">
          <div className="md:col-span-2">
            <Label htmlFor="rep-search" className="text-[11px] text-muted-foreground">
              Search user or note
            </Label>
            <Input
              id="rep-search"
              placeholder="Name, email, USN, or report note..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="mt-1 rounded-xl"
            />
          </div>
          <div>
            <Label htmlFor="rep-status" className="text-[11px] text-muted-foreground">
              Status
            </Label>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger id="rep-status" className="mt-1 rounded-xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="new">New</SelectItem>
                <SelectItem value="reviewed">Reviewed</SelectItem>
                <SelectItem value="dismissed">Dismissed</SelectItem>
                <SelectItem value="action_taken">Action taken</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="rep-reason" className="text-[11px] text-muted-foreground">
              Reason
            </Label>
            <Select value={reasonFilter} onValueChange={setReasonFilter}>
              <SelectTrigger id="rep-reason" className="mt-1 rounded-xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All reasons</SelectItem>
                {REPORT_REASONS.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="rep-from" className="text-[11px] text-muted-foreground">
                From
              </Label>
              <Input
                id="rep-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="mt-1 rounded-xl text-xs"
              />
            </div>
            <div>
              <Label htmlFor="rep-to" className="text-[11px] text-muted-foreground">
                To
              </Label>
              <Input
                id="rep-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="mt-1 rounded-xl text-xs"
              />
            </div>
          </div>
        </div>
        {(statusFilter !== "all" ||
          reasonFilter !== "all" ||
          dateFrom ||
          dateTo ||
          search) && (
          <div className="mt-3 flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-full text-xs"
              onClick={() => {
                setStatusFilter("all");
                setReasonFilter("all");
                setDateFrom("");
                setDateTo("");
                setSearch("");
              }}
            >
              Clear filters
            </Button>
          </div>
        )}
      </GlassCard>

      {/* Grouped User Reports */}
      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-52 rounded-[24px]" />
          <Skeleton className="h-52 rounded-[24px]" />
        </div>
      ) : groups.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="No reports match your filters"
          description="New safety reports submitted from rides, chats, or profile cards will appear here immediately."
        />
      ) : (
        <div className="space-y-5">
          {groups.map((group) => {
            const isRestricted =
              group.account_status === "banned" || group.account_status === "suspended";
            return (
              <GlassCard
                key={group.reported_user_id}
                highlighted={group.needs_admin_review || group.new_reports_count > 0}
                className={cn(
                  "space-y-4 p-5",
                  group.auto_banned &&
                    group.needs_admin_review &&
                    "border-destructive/60"
                )}
              >
                <div className="flex flex-col justify-between gap-3 border-b border-border pb-4 md:flex-row md:items-center">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-base uppercase tracking-tight sm:text-lg">
                        {group.reported_user_name}
                      </h2>
                      {accountBadge(group)}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {group.reported_user_email} · {group.reported_user_college}
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                      <Badge variant="outline" className="rounded-full tabular-nums">
                        {group.total_reports} total report
                        {group.total_reports === 1 ? "" : "s"}
                      </Badge>
                      <Badge variant="outline" className="rounded-full tabular-nums">
                        {group.unique_reporters} different reporter
                        {group.unique_reporters === 1 ? "" : "s"}
                      </Badge>
                      <Badge
                        variant="secondary"
                        className="rounded-full tabular-nums"
                      >
                        {group.active_unique_reporters}/
                        {data?.auto_ban_threshold ?? 15} active unique (90d)
                      </Badge>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {group.needs_admin_review && isRestricted && (
                      <Button
                        size="sm"
                        className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
                        disabled={busy}
                        onClick={() =>
                          openAction({
                            kind: "confirm-ban",
                            userId: group.reported_user_id,
                            userName: group.reported_user_name,
                          })
                        }
                      >
                        <Check className="size-3.5" aria-hidden="true" />
                        Confirm ban
                      </Button>
                    )}

                    {isRestricted ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        className="rounded-full"
                        onClick={() =>
                          openAction({
                            kind: "unban",
                            userId: group.reported_user_id,
                            userName: group.reported_user_name,
                          })
                        }
                      >
                        <RotateCcw className="size-3.5" aria-hidden="true" />
                        Reverse ban
                      </Button>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          className="rounded-full"
                          onClick={() =>
                            openAction({
                              kind: "warn",
                              userId: group.reported_user_id,
                              userName: group.reported_user_name,
                            })
                          }
                        >
                          <AlertTriangle className="size-3.5" aria-hidden="true" />
                          Warn user
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          className="rounded-full"
                          onClick={() =>
                            openAction({
                              kind: "suspend",
                              userId: group.reported_user_id,
                              userName: group.reported_user_name,
                            })
                          }
                        >
                          Suspend
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          className="rounded-full"
                          onClick={() =>
                            openAction({
                              kind: "ban",
                              userId: group.reported_user_id,
                              userName: group.reported_user_name,
                            })
                          }
                        >
                          <Ban className="size-3.5" aria-hidden="true" />
                          Ban user
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                {group.ban_note && isRestricted && (
                  <p className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    <strong>Restriction note ({group.ban_reason_category}):</strong>{" "}
                    {group.ban_note}
                  </p>
                )}

                {group.reports.length > 0 && (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Reported user</TableHead>
                        <TableHead>Reporter</TableHead>
                        <TableHead>Reason &amp; Note</TableHead>
                        <TableHead>Source</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {group.reports.map((rep) => (
                        <TableRow key={rep.id}>
                          <TableCell className="text-xs">
                            <p className="font-semibold">{rep.reported_user_name}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {rep.reported_user_email}
                            </p>
                          </TableCell>
                          <TableCell className="text-xs">
                            <p className="font-medium">{rep.reporter_name}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {rep.reporter_email}
                            </p>
                          </TableCell>
                          <TableCell className="max-w-xs text-xs">
                            <Badge variant="outline" className="mb-1 rounded-full text-[10px] capitalize">
                              {rep.reason}
                            </Badge>
                            {rep.details ? (
                              <p className="break-words text-foreground">{rep.details}</p>
                            ) : (
                              <p className="text-[11px] italic text-muted-foreground">
                                No extra note
                              </p>
                            )}
                            {rep.admin_note && (
                              <p className="mt-1 text-[11px] text-muted-foreground">
                                Admin note: {rep.admin_note}
                              </p>
                            )}
                          </TableCell>
                          <TableCell className="text-xs">{rep.source_label}</TableCell>
                          <TableCell className="text-xs tabular-nums text-muted-foreground">
                            {new Date(rep.created_at).toLocaleString()}
                          </TableCell>
                          <TableCell>
                            <div className="space-y-1">
                              {reportStatusBadge(rep.status)}
                              {rep.reset_by_unban_at && (
                                <p className="text-[10px] text-muted-foreground">
                                  Count reset (unban)
                                </p>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              <Button
                                size="icon-sm"
                                variant="outline"
                                title="Mark reviewed"
                                aria-label={`Mark report ${rep.id} reviewed`}
                                className="rounded-full"
                                onClick={() =>
                                  openAction({
                                    kind: "review",
                                    report: rep,
                                    userName: group.reported_user_name,
                                  })
                                }
                              >
                                <Eye className="size-3.5" aria-hidden="true" />
                              </Button>
                              <Button
                                size="icon-sm"
                                variant="outline"
                                title="Dismiss report"
                                aria-label={`Dismiss report ${rep.id}`}
                                className="rounded-full"
                                onClick={() =>
                                  openAction({
                                    kind: "dismiss",
                                    report: rep,
                                    userName: group.reported_user_name,
                                  })
                                }
                              >
                                <XCircle className="size-3.5" aria-hidden="true" />
                              </Button>
                              {!isRestricted && (
                                <Button
                                  size="icon-sm"
                                  variant="outline"
                                  title="Warn user"
                                  aria-label={`Warn ${group.reported_user_name}`}
                                  className="rounded-full"
                                  onClick={() =>
                                    openAction({
                                      kind: "warn",
                                      userId: group.reported_user_id,
                                      userName: group.reported_user_name,
                                      reportId: rep.id,
                                      defaultReason: rep.reason,
                                    })
                                  }
                                >
                                  <AlertTriangle className="size-3.5" aria-hidden="true" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}

                {group.recent_actions.length > 0 && (
                  <div className="rounded-2xl border border-border/70 bg-secondary/25 px-3.5 py-2.5 text-[11px]">
                    <p className="mb-1 font-bold uppercase tracking-wider text-muted-foreground">
                      Recent moderation history
                    </p>
                    <ul className="space-y-1">
                      {group.recent_actions.map((act) => (
                        <li key={act.id} className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="secondary" className="rounded-full text-[9px]">
                            {act.action}
                          </Badge>
                          <span className="font-semibold text-foreground">
                            {act.admin_name}:
                          </span>
                          <span className="text-muted-foreground">{act.note}</span>
                          <span className="ml-auto tabular-nums text-muted-foreground">
                            {new Date(act.created_at).toLocaleString()}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* Admin Action Note Modal */}
      <Dialog open={pendingAction !== null} onOpenChange={(o) => !o && setPendingAction(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="capitalize">
              {pendingAction?.kind.replace("-", " ")} — {pendingAction?.userName}
            </DialogTitle>
            <DialogDescription>
              Every moderation decision requires a short note saved with your admin identity and timestamp.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitAction} className="space-y-3">
            {pendingAction &&
              (pendingAction.kind === "warn" ||
                pendingAction.kind === "suspend" ||
                pendingAction.kind === "ban") && (
                <div className="space-y-1.5">
                  <Label htmlFor="admin-action-reason">Reason category</Label>
                  <Select value={actionReasonCat} onValueChange={setActionReasonCat}>
                    <SelectTrigger id="admin-action-reason" className="rounded-xl">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {REPORT_REASONS.map((r) => (
                        <SelectItem key={r.value} value={r.value}>
                          {r.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

            <div className="space-y-1.5">
              <Label htmlFor="admin-action-note">Short admin note</Label>
              <Textarea
                id="admin-action-note"
                rows={3}
                required
                minLength={2}
                maxLength={500}
                value={actionNote}
                onChange={(e) => setActionNote(e.target.value)}
                placeholder="Reason for this decision (saved in audit log)..."
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setPendingAction(null)}
                className="rounded-full"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={busy}
                variant={
                  pendingAction?.kind === "ban" || pendingAction?.kind === "suspend"
                    ? "destructive"
                    : "default"
                }
                className={cn(
                  "rounded-full font-bold",
                  pendingAction?.kind !== "ban" &&
                    pendingAction?.kind !== "suspend" &&
                    "bg-[var(--lime)] text-[var(--lime-ink)]"
                )}
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : "Confirm"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

"use client";

import {
  Building2,
  Check,
  Clock,
  Edit3,
  GitMerge,
  Loader2,
  RefreshCw,
  Shield,
  ShieldAlert,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { GlassCard } from "@/components/ui/glass-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RevealOnScroll } from "@/components/ui/reveal-on-scroll";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import type { AuditLogItem, CollegeItem } from "@/lib/types";

export default function AdminCollegesPage() {
  const { user } = useAuth();
  const [colleges, setColleges] = useState<CollegeItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<CollegeItem | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    short_name: "",
    lat: "",
    lng: "",
    domains: "",
  });
  const [merging, setMerging] = useState<CollegeItem | null>(null);
  const [mergeTarget, setMergeTarget] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cols, logs] = await Promise.all([
        api.get<CollegeItem[]>("/api/admin/colleges"),
        api.get<AuditLogItem[]>("/api/admin/audit-logs").catch(() => []),
      ]);
      setColleges(cols);
      setAuditLogs(logs);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to load admin records"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.is_admin) load();
    else setLoading(false);
  }, [user?.is_admin, load]);

  if (!user?.is_admin) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Campus moderation"
          title="Admin Colleges"
          description="Approve user-submitted colleges, edit domains/coordinates, or merge duplicates."
        />
        <EmptyState
          icon={Shield}
          title="Admin access required"
          description="Log in as admin@commutebuddy.in (password: admin123) to approve, edit or merge colleges."
        />
      </div>
    );
  }

  async function approve(col: CollegeItem) {
    setBusy(true);
    try {
      await api.post(`/api/admin/colleges/${col.id}/approve`);
      toast.success(`Approved ${col.name}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Approve failed");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit() {
    if (!editing) return;
    setBusy(true);
    try {
      await api.put(`/api/admin/colleges/${editing.id}`, {
        name: editForm.name,
        short_name: editForm.short_name,
        lat: Number(editForm.lat),
        lng: Number(editForm.lng),
        email_domains: editForm.domains
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
      });
      toast.success("College updated");
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  async function doMerge() {
    if (!merging || !mergeTarget) return;
    setBusy(true);
    try {
      await api.post(`/api/admin/colleges/${merging.id}/merge`, {
        target_college_id: Number(mergeTarget),
      });
      toast.success(`Merged ${merging.short_name} into target college`);
      setMerging(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Merge failed");
    } finally {
      setBusy(false);
    }
  }

  const activeCount = colleges.filter((c) => c.is_active).length;
  const pendingCount = colleges.length - activeCount;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Multi-college directory"
        title="Admin — Colleges"
        description="Approve user-submitted colleges, edit coordinates/domains, or merge duplicates."
      >
        <Button
          variant="outline"
          size="sm"
          onClick={load}
          disabled={loading}
          className="rounded-full"
        >
          <RefreshCw className="size-4" aria-hidden="true" /> Refresh
        </Button>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          title="Total campuses"
          value={String(colleges.length)}
          numericValue={colleges.length}
          subtitle="in SQLite directory"
          icon={Building2}
        />
        <StatCard
          title="Active campuses"
          value={String(activeCount)}
          numericValue={activeCount}
          subtitle="visible to all students"
          icon={Check}
          highlighted={activeCount > 0}
        />
        <StatCard
          title="Pending approval"
          value={String(pendingCount)}
          numericValue={pendingCount}
          subtitle="user pin submissions"
          icon={Clock}
          highlighted={pendingCount > 0}
        />
      </div>

      {loading ? (
        <Skeleton className="h-80 rounded-[24px]" />
      ) : (
        <Tabs defaultValue="colleges" className="space-y-4">
          <TabsList className="rounded-full">
            <TabsTrigger value="colleges" className="rounded-full">
              Colleges ({colleges.length})
            </TabsTrigger>
            <TabsTrigger value="audit" className="rounded-full">
              Security Audit Log ({auditLogs.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="colleges">
            <RevealOnScroll>
              <GlassCard>
                <div className="mb-4">
                  <p className="eyebrow">Directory records</p>
                  <h2 className="font-display mt-1 text-lg uppercase tracking-tight">
                    Registered &amp; pending colleges ({colleges.length})
                  </h2>
                </div>

                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>College</TableHead>
                      <TableHead>Domains</TableHead>
                      <TableHead>Coords</TableHead>
                      <TableHead>Students</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {colleges.map((col) => (
                      <TableRow key={col.id}>
                        <TableCell>
                          <p className="text-xs font-semibold">
                            {col.name} ({col.short_name})
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {col.source}
                          </p>
                        </TableCell>
                        <TableCell className="text-xs">
                          {col.email_domains.join(", ") || "—"}
                        </TableCell>
                        <TableCell className="text-xs tabular-nums">
                          {col.lat.toFixed(4)}, {col.lng.toFixed(4)}
                        </TableCell>
                        <TableCell className="text-xs font-medium tabular-nums">
                          {col.student_count}
                        </TableCell>
                        <TableCell>
                          {col.is_active ? (
                            <Badge className="rounded-full bg-emerald-600 text-[10px] text-white">
                              Active
                            </Badge>
                          ) : (
                            <Badge
                              variant="secondary"
                              className="rounded-full bg-amber-500/15 text-[10px] text-amber-700 dark:text-amber-300"
                            >
                              Pending
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            {!col.is_active && (
                              <Button
                                size="sm"
                                disabled={busy}
                                className="rounded-full bg-[var(--lime)] font-bold text-[#0e1311]"
                                onClick={() => approve(col)}
                              >
                                <Check className="size-3.5" aria-hidden="true" />{" "}
                                Approve
                              </Button>
                            )}
                            <Button
                              size="icon-sm"
                              variant="outline"
                              aria-label={`Edit ${col.short_name}`}
                              className="rounded-full"
                              onClick={() => {
                                setEditing(col);
                                setEditForm({
                                  name: col.name,
                                  short_name: col.short_name,
                                  lat: String(col.lat),
                                  lng: String(col.lng),
                                  domains: col.email_domains.join(", "),
                                });
                              }}
                            >
                              <Edit3 className="size-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="outline"
                              aria-label={`Merge ${col.short_name}`}
                              className="rounded-full"
                              onClick={() => {
                                setMerging(col);
                                const firstOther = colleges.find(
                                  (c) => c.id !== col.id
                                );
                                setMergeTarget(
                                  firstOther ? String(firstOther.id) : ""
                                );
                              }}
                            >
                              <GitMerge className="size-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </GlassCard>
            </RevealOnScroll>
          </TabsContent>

          <TabsContent value="audit">
            <GlassCard>
              <div className="mb-4 flex items-center gap-2.5">
                <ShieldAlert className="size-4 lime-accent-text" aria-hidden="true" />
                <div>
                  <p className="eyebrow">Tamper-evident events</p>
                  <h2 className="font-display text-lg uppercase tracking-tight">
                    Security Audit Log (Latest {auditLogs.length})
                  </h2>
                </div>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>User ID</TableHead>
                    <TableHead>IP</TableHead>
                    <TableHead>Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {auditLogs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="text-xs text-muted-foreground tabular-nums">
                        {new Date(log.created_at).toLocaleString()}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="rounded-full text-[10px]">
                          {log.action}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs tabular-nums">
                        {log.user_id ?? "—"}
                      </TableCell>
                      <TableCell className="text-xs tabular-nums">
                        {log.ip || "unknown"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {log.details || "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </GlassCard>
          </TabsContent>
        </Tabs>
      )}

      <Dialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit {editing?.short_name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Name</Label>
              <Input
                value={editForm.name}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, name: e.target.value }))
                }
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label>Short name</Label>
                <Input
                  value={editForm.short_name}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, short_name: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Lat</Label>
                <Input
                  value={editForm.lat}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, lat: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Lng</Label>
                <Input
                  value={editForm.lng}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, lng: e.target.value }))
                  }
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Email domains (comma-separated)</Label>
              <Input
                value={editForm.domains}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, domains: e.target.value }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setEditing(null)}
              className="rounded-full"
            >
              Cancel
            </Button>
            <Button
              onClick={saveEdit}
              disabled={busy}
              className="rounded-full bg-[var(--lime)] font-bold text-[#0e1311]"
            >
              {busy && (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              )}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={merging !== null}
        onOpenChange={(o) => !o && setMerging(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Merge {merging?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            <p className="text-muted-foreground">
              Move all users, trips, requests, logs and cache rows into:
            </p>
            <Select value={mergeTarget} onValueChange={setMergeTarget}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {colleges
                  .filter((c) => c.id !== merging?.id)
                  .map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.name} ({c.short_name})
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setMerging(null)}
              className="rounded-full"
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={doMerge}
              disabled={busy}
              className="rounded-full"
            >
              {busy && (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              )}
              Merge &amp; delete duplicate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

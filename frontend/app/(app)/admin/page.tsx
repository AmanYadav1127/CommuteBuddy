"use client";

import {
  Building2,
  Check,
  Clock,
  Edit3,
  Eye,
  Flag,
  GitMerge,
  Loader2,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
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
import { API_URL, api } from "@/lib/api";
import type {
  AdminDlVerificationItem,
  AdminUserItem,
  AuditLogItem,
  CollegeItem,
} from "@/lib/types";

export default function AdminCollegesPage() {
  const { user, setUser } = useAuth();
  const [colleges, setColleges] = useState<CollegeItem[]>([]);
  const [selectedCollegeId, setSelectedCollegeId] = useState<string>("all");
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [userSearch, setUserSearch] = useState("");
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [dlVerifications, setDlVerifications] = useState<AdminDlVerificationItem[]>([]);
  const [viewingDl, setViewingDl] = useState<AdminDlVerificationItem | null>(null);
  const [viewingDlImgUrl, setViewingDlImgUrl] = useState<string | null>(null);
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

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem("cb_admin_college_filter");
      if (saved) setSelectedCollegeId(saved);
    } catch {
      // ignore
    }
    const onSwitch = (e: Event) => {
      const val = (e as CustomEvent<string>).detail;
      if (val) setSelectedCollegeId(val);
    };
    window.addEventListener("cb:admin-college-change", onSwitch);
    return () => window.removeEventListener("cb:admin-college-change", onSwitch);
  }, []);

  const load = useCallback(async (collegeFilter = selectedCollegeId) => {
    setLoading(true);
    try {
      const qs =
        collegeFilter && collegeFilter !== "all"
          ? `?college_id=${encodeURIComponent(collegeFilter)}`
          : "";
      const [cols, userRows, logs, dlRows] = await Promise.all([
        api.get<CollegeItem[]>("/api/admin/colleges"),
        api.get<AdminUserItem[]>(`/api/admin/users${qs}`).catch(() => []),
        api.get<AuditLogItem[]>(`/api/admin/audit-logs${qs}`).catch(() => []),
        api.get<AdminDlVerificationItem[]>(`/api/admin/dl-verifications${qs}`).catch(() => []),
      ]);
      setColleges(cols);
      setUsers(userRows);
      setAuditLogs(logs);
      setDlVerifications(dlRows);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to load admin records"
      );
    } finally {
      setLoading(false);
    }
  }, [selectedCollegeId]);

  useEffect(() => {
    if (user?.is_admin) load(selectedCollegeId);
    else setLoading(false);
  }, [user?.is_admin, selectedCollegeId, load]);

  async function onCollegeFilterChange(val: string) {
    setSelectedCollegeId(val);
    try {
      window.sessionStorage.setItem("cb_admin_college_filter", val);
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent("cb:admin-college-change", { detail: val }));
    if (val !== "all") {
      try {
        const updated = await api.post(`/api/admin/switch-college/${val}`);
        setUser(updated as typeof user);
      } catch {
        // filter still applies even if context switch fails
      }
    }
  }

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

  async function unlockUser(u: AdminUserItem) {
    setBusy(true);
    try {
      await api.post(`/api/admin/users/${u.id}/unlock`);
      toast.success(`Unlocked ${u.email}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unlock failed");
    } finally {
      setBusy(false);
    }
  }

  async function toggleVerifyUser(u: AdminUserItem) {
    setBusy(true);
    try {
      await api.post(`/api/admin/users/${u.id}/verify`);
      toast.success(
        u.verified ? `Marked ${u.email} as unverified` : `Verified ${u.email}`
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  async function deleteUser(u: AdminUserItem) {
    setBusy(true);
    try {
      await api.delete(`/api/admin/users/${u.id}`);
      toast.success(`Removed ${u.email}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.usn || "").toLowerCase().includes(q) ||
      (u.college_short_name || u.college).toLowerCase().includes(q) ||
      u.home_area.toLowerCase().includes(q)
    );
  });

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

  async function openDlPreview(item: AdminDlVerificationItem) {
    setViewingDl(item);
    setViewingDlImgUrl(null);
    try {
      const res = await fetch(
        `${API_URL}/api/admin/dl-verifications/${item.id}/image`,
        { credentials: "include" }
      );
      if (!res.ok) throw new Error("Failed to load image");
      const blob = await res.blob();
      setViewingDlImgUrl(URL.createObjectURL(blob));
    } catch {
      toast.error("Could not load Driving Licence image");
    }
  }

  function closeDlPreview() {
    if (viewingDlImgUrl) URL.revokeObjectURL(viewingDlImgUrl);
    setViewingDlImgUrl(null);
    setViewingDl(null);
  }

  async function reviewDl(item: AdminDlVerificationItem, decision: "approve" | "reject") {
    setBusy(true);
    try {
      await api.post(`/api/admin/dl-verifications/${item.id}/review`, { decision });
      toast.success(
        decision === "approve"
          ? `Approved DL for ${item.user_name || item.dl_masked || "driver"}`
          : `Rejected DL for ${item.user_name || item.dl_masked || "driver"}`
      );
      if (viewingDl?.id === item.id) closeDlPreview();
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Review failed");
    } finally {
      setBusy(false);
    }
  }

  const visibleColleges =
    selectedCollegeId === "all"
      ? colleges
      : colleges.filter((c) => String(c.id) === selectedCollegeId);
  const activeCount = visibleColleges.filter((c) => c.is_active).length;
  const pendingCount = visibleColleges.length - activeCount;
  const pendingDlCount = dlVerifications.filter(
    (d) => d.verification_status === "pending_review"
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Multi-college directory"
        title="Admin — Colleges"
        description="Approve user-submitted colleges, edit coordinates/domains, or merge duplicates."
      >
        <Select value={selectedCollegeId} onValueChange={onCollegeFilterChange}>
          <SelectTrigger className="h-9 w-48 rounded-full bg-secondary/60 text-xs">
            <SelectValue placeholder="All Colleges" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Colleges</SelectItem>
            {colleges.map((c) => (
              <SelectItem key={c.id} value={String(c.id)}>
                {c.short_name} — {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button asChild size="sm" className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]">
          <Link href="/admin/reports">
            <Flag className="size-4" aria-hidden="true" /> Open Reports
          </Link>
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => load(selectedCollegeId)}
          disabled={loading}
          className="rounded-full"
        >
          <RefreshCw className="size-4" aria-hidden="true" /> Refresh
        </Button>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={selectedCollegeId === "all" ? "Total campuses" : "Selected campus"}
          value={String(visibleColleges.length)}
          numericValue={visibleColleges.length}
          subtitle={selectedCollegeId === "all" ? "in SQLite directory" : "filtered view"}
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
        <StatCard
          title="Students & users"
          value={String(users.length)}
          numericValue={users.length}
          subtitle={selectedCollegeId === "all" ? "across all colleges" : "in selected college"}
          icon={Users}
        />
      </div>

      {loading ? (
        <Skeleton className="h-80 rounded-[24px]" />
      ) : (
        <Tabs defaultValue="colleges" className="space-y-4">
          <TabsList className="rounded-full">
            <TabsTrigger value="colleges" className="rounded-full">
              Colleges ({visibleColleges.length})
            </TabsTrigger>
            <TabsTrigger value="verifications" className="rounded-full">
              Verifications ({users.length} users{pendingDlCount > 0 ? ` · ${pendingDlCount} DL pending` : ""})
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
                    Registered &amp; pending colleges ({visibleColleges.length})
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
                    {visibleColleges.map((col) => (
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
                                className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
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

          <TabsContent value="verifications" className="space-y-6">
            <GlassCard>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="eyebrow">Single-admin directory</p>
                  <h2 className="font-display mt-1 text-lg uppercase tracking-tight">
                    Students &amp; Users ({filteredUsers.length})
                  </h2>
                </div>
                <Input
                  placeholder="Search by name, email, USN, college, or area..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  className="max-w-xs rounded-xl"
                />
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student / User</TableHead>
                    <TableHead>Campus</TableHead>
                    <TableHead>Area</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Controls</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredUsers.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell>
                        <p className="text-xs font-semibold">{u.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {u.email}
                          {u.usn ? ` · ${u.usn}` : ""}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs">
                        {u.college_short_name || u.college}
                      </TableCell>
                      <TableCell className="text-xs">{u.home_area}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {u.is_admin ? (
                            <Badge className="rounded-full bg-[var(--lime)] text-[10px] font-bold text-[var(--lime-ink)]">
                              Primary Admin
                            </Badge>
                          ) : u.verified ? (
                            <Badge className="rounded-full bg-emerald-600 text-[10px] text-white">
                              Verified
                            </Badge>
                          ) : (
                            <Badge variant="secondary" className="rounded-full text-[10px]">
                              Unverified
                            </Badge>
                          )}
                          {u.is_locked && (
                            <Badge variant="destructive" className="rounded-full text-[10px]">
                              Locked
                            </Badge>
                          )}
                          {(u.account_status === "banned" || u.account_status === "suspended") && (
                            <Badge variant="destructive" className="rounded-full text-[10px] capitalize">
                              {u.account_status}
                            </Badge>
                          )}
                          {u.account_status === "warned" && (
                            <Badge className="rounded-full bg-amber-500/20 text-[10px] text-amber-700 dark:text-amber-300">
                              Warned
                            </Badge>
                          )}
                          {u.is_demo && (
                            <Badge variant="outline" className="rounded-full text-[10px]">
                              Demo
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        {!u.is_admin && (
                          <div className="flex justify-end gap-1.5">
                            {u.is_locked && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                className="h-7 rounded-full text-xs"
                                onClick={() => unlockUser(u)}
                              >
                                <Unlock className="size-3" aria-hidden="true" />
                                Unlock
                              </Button>
                            )}
                            <Button
                              size="icon-sm"
                              variant="outline"
                              disabled={busy}
                              title={u.verified ? "Mark unverified" : "Verify student"}
                              aria-label={u.verified ? `Unverify ${u.email}` : `Verify ${u.email}`}
                              className="rounded-full"
                              onClick={() => toggleVerifyUser(u)}
                            >
                              <UserCheck className="size-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="outline"
                              disabled={busy}
                              title="Delete user"
                              aria-label={`Delete ${u.email}`}
                              className="rounded-full text-destructive hover:text-destructive"
                              onClick={() => deleteUser(u)}
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </GlassCard>

            <GlassCard>
              <div className="mb-4 flex items-center gap-2.5">
                <ShieldCheck className="size-4 lime-accent-text" aria-hidden="true" />
                <div>
                  <p className="eyebrow">Driver verification queue</p>
                  <h2 className="font-display text-lg uppercase tracking-tight">
                    Submitted Driving Licences ({dlVerifications.length})
                  </h2>
                </div>
              </div>

              {dlVerifications.length === 0 ? (
                <EmptyState
                  icon={ShieldCheck}
                  title="No Driving Licence submissions yet"
                  description="Students who upload their Driving Licence image will appear here for approval."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>DL Number</TableHead>
                      <TableHead>Expiry</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {dlVerifications.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div className="font-medium">{item.user_name || "Pending signup"}</div>
                          <div className="text-xs text-muted-foreground">
                            {item.user_email || "—"}
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {item.dl_masked || "—"}
                        </TableCell>
                        <TableCell className="text-xs">{item.expiry_date || "—"}</TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              item.verification_status === "verified"
                                ? "default"
                                : item.verification_status === "rejected"
                                ? "destructive"
                                : "secondary"
                            }
                          >
                            {item.verification_status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {item.has_image && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void openDlPreview(item)}
                                className="h-8 rounded-full text-xs"
                              >
                                <Eye className="size-3.5" aria-hidden="true" />
                                View DL
                              </Button>
                            )}
                            {item.verification_status !== "verified" && (
                              <Button
                                size="sm"
                                disabled={busy}
                                onClick={() => void reviewDl(item, "approve")}
                                className="h-8 rounded-full bg-[var(--lime)] text-xs font-bold text-[var(--lime-ink)]"
                              >
                                <Check className="size-3.5" aria-hidden="true" />
                                Approve
                              </Button>
                            )}
                            {item.verification_status === "pending_review" && (
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={busy}
                                onClick={() => void reviewDl(item, "reject")}
                                className="h-8 rounded-full text-xs"
                              >
                                <X className="size-3.5" aria-hidden="true" />
                                Reject
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </GlassCard>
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
              className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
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

      <Dialog open={Boolean(viewingDl)} onOpenChange={(o) => !o && closeDlPreview()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="size-5 text-[var(--lime)]" aria-hidden="true" />
              Driving Licence Review
            </DialogTitle>
          </DialogHeader>
          {viewingDl && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-border/70 bg-muted/20 p-3 text-xs">
                <div>
                  <span className="text-muted-foreground">Student:</span>{" "}
                  <span className="font-semibold">{viewingDl.user_name || "Pending signup"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Email:</span>{" "}
                  <span className="font-medium">{viewingDl.user_email || "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">DL Number:</span>{" "}
                  <span className="font-mono font-semibold">{viewingDl.dl_masked || "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Expiry:</span>{" "}
                  <span className="font-medium">{viewingDl.expiry_date || "—"}</span>
                </div>
              </div>

              <div className="flex min-h-[200px] items-center justify-center rounded-xl border border-border bg-muted/10 p-2">
                {viewingDlImgUrl ? (
                  <img
                    src={viewingDlImgUrl}
                    alt="Uploaded Driving Licence"
                    className="max-h-80 w-auto rounded-lg object-contain"
                  />
                ) : (
                  <Loader2 className="size-6 animate-spin text-muted-foreground" />
                )}
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={closeDlPreview} className="rounded-full">
              Close
            </Button>
            {viewingDl && viewingDl.verification_status !== "verified" && (
              <>
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void reviewDl(viewingDl, "reject")}
                  className="rounded-full"
                >
                  <X className="size-4" aria-hidden="true" />
                  Reject
                </Button>
                <Button
                  disabled={busy}
                  onClick={() => void reviewDl(viewingDl, "approve")}
                  className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
                >
                  <Check className="size-4" aria-hidden="true" />
                  Approve Driver
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

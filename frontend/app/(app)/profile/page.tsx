"use client";

import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  GraduationCap,
  KeyRound,
  Laptop,
  Loader2,
  LogOut,
  RefreshCw,
  Save,
  ShieldCheck,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  evaluatePassword,
  PasswordInput,
  PasswordStrength,
} from "@/components/ui/password-input";
import { RevealOnScroll } from "@/components/ui/reveal-on-scroll";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import type { Area, SessionItem, User } from "@/lib/types";

const BRANCHES = ["CS", "IS", "EC", "AI", "EE", "ME", "CV", "DS"];

interface BlockedItem {
  user_id: number;
  display_name: string;
  home_area: string;
}

export default function ProfilePage() {
  const { user, setUser, logout, logoutAll, refresh } = useAuth();
  const router = useRouter();
  const [areas, setAreas] = useState<Area[]>([]);
  const [blocked, setBlocked] = useState<BlockedItem[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);

  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    branch: "CS",
    semester: "1",
    home_area: "",
    usual_departure: "08:15",
    preferred_gender: "any",
    phone: "",
    phone_visible: false,
    emergency_contact: "",
  });

  const [pwForm, setPwForm] = useState({
    current_password: "",
    new_password: "",
  });
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    try {
      setSessions(await api.get<SessionItem[]>("/api/auth/sessions"));
    } catch {
      // ignore if unauthorized
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    api.get<Area[]>("/api/areas").then(setAreas).catch(() => undefined);
    api
      .get<{ blocked: BlockedItem[] }>("/api/safety/blocked")
      .then((res) => setBlocked(res.blocked))
      .catch(() => undefined);
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (user) {
      setForm({
        name: user.name,
        branch: user.branch,
        semester: String(user.semester),
        home_area: user.home_area,
        usual_departure: user.usual_departure,
        preferred_gender: user.preferred_gender ?? "any",
        phone: user.phone ?? "",
        phone_visible: Boolean(user.phone_visible),
        emergency_contact: user.emergency_contact ?? "",
      });
    }
  }, [user]);

  function update<K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K]
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const updated = await api.put<User>("/api/me", {
        name: form.name,
        branch: form.branch,
        semester: Number(form.semester),
        home_area: form.home_area,
        usual_departure: form.usual_departure,
        preferred_gender: form.preferred_gender,
        phone: form.phone,
        phone_visible: form.phone_visible,
        emergency_contact: form.emergency_contact,
      });
      setUser(updated);
      await refresh();
      toast.success("Profile updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save profile");
    } finally {
      setSaving(false);
    }
  }

  async function unblock(userId: number) {
    try {
      await api.delete(`/api/safety/block/${userId}`);
      setBlocked((prev) => prev.filter((b) => b.user_id !== userId));
      toast.success("User unblocked");
    } catch {
      toast.error("Could not unblock user");
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setPwError(null);
    const check = evaluatePassword(pwForm.new_password, user?.email);
    if (!check.valid) {
      setPwError(
        "New password must be at least 10 characters, not equal to your email, and not a common password."
      );
      return;
    }

    setPwSaving(true);
    try {
      const res = await api.post<{ message: string }>(
        "/api/auth/change-password",
        pwForm
      );
      toast.success(res.message);
      setPwForm({ current_password: "", new_password: "" });
      await loadSessions();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not change password";
      setPwError(msg);
      toast.error(msg);
    } finally {
      setPwSaving(false);
    }
  }

  async function revokeDevice(session: SessionItem) {
    try {
      await api.delete(`/api/auth/sessions/${session.id}`);
      if (session.is_current) {
        await logout();
        router.push("/login");
        return;
      }
      toast.success("Device session revoked");
      await loadSessions();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not revoke session");
    }
  }

  async function handleLogoutAll() {
    await logoutAll();
    toast.success("All devices logged out");
    router.push("/login");
  }

  if (!user) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account, password & sessions"
        title="Profile & Security"
        description="Manage your commute preferences, active device sessions, password, and blocked users."
      >
        <Button
          variant="outline"
          size="sm"
          className="rounded-full"
          onClick={async () => {
            await logout();
            router.push("/");
          }}
        >
          <LogOut className="size-4" aria-hidden="true" /> Log out
        </Button>
      </PageHeader>

      <Tabs defaultValue="profile" className="space-y-5">
        <TabsList className="rounded-full">
          <TabsTrigger value="profile" className="rounded-full">
            Profile &amp; Safety
          </TabsTrigger>
          <TabsTrigger value="password" className="rounded-full">
            Change Password
          </TabsTrigger>
          <TabsTrigger value="sessions" className="rounded-full">
            Sessions ({sessions.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="profile">
          <div className="grid gap-5 lg:grid-cols-3">
            <div className="space-y-5">
              <RevealOnScroll>
                <GlassCard highlighted={user.verified}>
                  <p className="eyebrow">Student identity</p>
                  <div className="mt-3 flex items-center gap-3.5">
                    <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-[var(--lime)] font-display text-lg text-[var(--lime-ink)]">
                      {user.name
                        .split(" ")
                        .map((p) => p[0])
                        .slice(0, 2)
                        .join("")}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-display text-base uppercase tracking-tight">
                        {user.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {user.email}
                      </p>
                      {user.usn && (
                        <p className="text-[11px] font-semibold lime-accent-text tabular-nums">
                          USN: {user.usn}
                          {user.admission_year ? ` · Adm ${user.admission_year}` : ""}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <Badge variant="secondary" className="gap-1 rounded-full">
                      <GraduationCap className="size-3" aria-hidden="true" />{" "}
                      {user.college}
                    </Badge>
                    <Badge variant="secondary" className="rounded-full">
                      {user.branch} · Sem {user.semester}
                    </Badge>
                    {user.verified ? (
                      <Badge className="gap-1 rounded-full bg-emerald-600 text-white">
                        <BadgeCheck className="size-3" aria-hidden="true" />{" "}
                        Verified college student
                      </Badge>
                    ) : (
                      <Badge
                        variant="secondary"
                        className="gap-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      >
                        <AlertTriangle className="size-3" aria-hidden="true" />{" "}
                        Unverified
                      </Badge>
                    )}
                  </div>

                  <div className="mt-4 space-y-1.5 rounded-2xl border border-border bg-background/55 p-3.5 text-xs text-muted-foreground">
                    <p>
                      Home area:{" "}
                      <span className="font-semibold text-foreground">
                        {user.home_area}
                      </span>
                    </p>
                    <p>
                      Usual departure:{" "}
                      <span className="font-semibold text-foreground tabular-nums">
                        {user.usual_departure}
                      </span>
                    </p>
                    <p>
                      Phone privacy:{" "}
                      <span className="font-semibold text-foreground">
                        Hidden until request is accepted
                      </span>
                    </p>
                  </div>

                  <div className="mt-3 rounded-2xl border border-[var(--lime)]/30 bg-[var(--lime)]/8 p-3.5 text-xs text-muted-foreground">
                    <p className="flex items-center gap-1.5 font-semibold text-foreground">
                      <ShieldCheck
                        className="size-4 lime-accent-text"
                        aria-hidden="true"
                      />{" "}
                      Campus safety policy
                    </p>
                    <p className="mt-1">
                      Verified students match only with verified students of the
                      same college by default.
                    </p>
                  </div>
                </GlassCard>
              </RevealOnScroll>

              <RevealOnScroll delayMs={60}>
                <GlassCard>
                  <div className="mb-3 flex items-center gap-2">
                    <Ban className="size-4 text-muted-foreground" aria-hidden="true" />
                    <h2 className="font-display text-sm uppercase tracking-tight">
                      Blocked users
                    </h2>
                  </div>
                  <div className="space-y-2 text-xs">
                    {blocked.length === 0 ? (
                      <p className="text-muted-foreground">
                        No blocked students. You can block anyone directly on
                        Carpool Matches.
                      </p>
                    ) : (
                      blocked.map((b) => (
                        <div
                          key={b.user_id}
                          className="flex items-center justify-between rounded-2xl border border-border bg-background/55 px-3 py-2"
                        >
                          <span>
                            {b.display_name} ({b.home_area})
                          </span>
                          <Button
                            size="sm"
                            variant="outline"
                            className="rounded-full"
                            aria-label={`Unblock ${b.display_name}`}
                            onClick={() => unblock(b.user_id)}
                          >
                            Unblock
                          </Button>
                        </div>
                      ))
                    )}
                  </div>
                </GlassCard>
              </RevealOnScroll>
            </div>

            <RevealOnScroll delayMs={90} className="lg:col-span-2">
              <GlassCard className="h-fit">
                <div className="mb-4">
                  <p className="eyebrow">Preferences</p>
                  <h2 className="font-display mt-1 text-lg uppercase tracking-tight">
                    Edit profile
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Home area and departure time directly drive route
                    comparisons and carpool matching.
                  </p>
                </div>

                <form onSubmit={save} className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="name">Full name</Label>
                      <Input
                        id="name"
                        className="rounded-xl"
                        value={form.name}
                        onChange={(e) => update("name", e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>College</Label>
                      <Input value={user.college} disabled className="rounded-xl" />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Branch</Label>
                      <Select
                        value={form.branch}
                        onValueChange={(v) => update("branch", v)}
                      >
                        <SelectTrigger className="rounded-xl">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {BRANCHES.map((branch) => (
                            <SelectItem key={branch} value={branch}>
                              {branch}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Semester</Label>
                      <Select
                        value={form.semester}
                        onValueChange={(v) => update("semester", v)}
                      >
                        <SelectTrigger className="rounded-xl">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Array.from({ length: 8 }, (_, i) => String(i + 1)).map(
                            (sem) => (
                              <SelectItem key={sem} value={sem}>
                                Semester {sem}
                              </SelectItem>
                            )
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Home area</Label>
                      <Select
                        value={form.home_area}
                        onValueChange={(v) => update("home_area", v)}
                      >
                        <SelectTrigger className="rounded-xl">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {areas.map((area) => (
                            <SelectItem key={area.id} value={area.name}>
                              {area.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="usual">Usual departure time</Label>
                      <Input
                        id="usual"
                        type="time"
                        className="rounded-xl"
                        value={form.usual_departure}
                        onChange={(e) => update("usual_departure", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Preferred co-rider gender</Label>
                      <Select
                        value={form.preferred_gender}
                        onValueChange={(v) => update("preferred_gender", v)}
                      >
                        <SelectTrigger className="rounded-xl">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="any">Any</SelectItem>
                          <SelectItem value="female">Female</SelectItem>
                          <SelectItem value="male">Male</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="phone">Phone (hidden by default)</Label>
                      <Input
                        id="phone"
                        className="rounded-xl"
                        value={form.phone}
                        onChange={(e) => update("phone", e.target.value)}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/50 px-3.5 py-2.5 sm:col-span-2">
                      <div>
                        <p className="text-xs font-semibold">
                          Share phone number with accepted carpool partners
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Off by default. Your number stays hidden unless you consent here.
                        </p>
                      </div>
                      <Switch
                        aria-label="Consent to share phone number with accepted partners"
                        checked={form.phone_visible}
                        onCheckedChange={(v) => update("phone_visible", v)}
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="emergency">Emergency contact</Label>
                      <Input
                        id="emergency"
                        className="rounded-xl"
                        value={form.emergency_contact}
                        onChange={(e) =>
                          update("emergency_contact", e.target.value)
                        }
                      />
                    </div>
                  </div>

                  <Button
                    type="submit"
                    disabled={saving}
                    className="h-10 rounded-full bg-[var(--lime)] px-6 font-bold text-[var(--lime-ink)] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]"
                  >
                    {saving ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Save className="size-4" aria-hidden="true" />
                    )}
                    Save changes
                  </Button>
                </form>
              </GlassCard>
            </RevealOnScroll>
          </div>
        </TabsContent>

        <TabsContent value="password">
          <GlassCard className="max-w-lg">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl bg-[var(--lime)] text-[var(--lime-ink)]">
                <KeyRound className="size-4" aria-hidden="true" />
              </span>
              <div>
                <p className="eyebrow">Argon2id</p>
                <h2 className="font-display text-lg uppercase tracking-tight">
                  Change Password
                </h2>
              </div>
            </div>
            <p className="mb-4 text-xs text-muted-foreground">
              Changing your password revokes all other active device sessions
              immediately.
            </p>

            {pwError && (
              <div
                role="alert"
                className="mb-4 rounded-2xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
              >
                {pwError}
              </div>
            )}

            <form onSubmit={changePassword} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="cur-pw">Current password</Label>
                <PasswordInput
                  id="cur-pw"
                  className="rounded-xl"
                  value={pwForm.current_password}
                  onChange={(e) =>
                    setPwForm((f) => ({ ...f, current_password: e.target.value }))
                  }
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-pw">New password</Label>
                <PasswordInput
                  id="new-pw"
                  className="rounded-xl"
                  value={pwForm.new_password}
                  onChange={(e) =>
                    setPwForm((f) => ({ ...f, new_password: e.target.value }))
                  }
                  required
                />
                <PasswordStrength password={pwForm.new_password} email={user.email} />
              </div>
              <Button
                type="submit"
                disabled={pwSaving}
                className="h-10 rounded-full bg-[var(--lime)] px-6 font-bold text-[var(--lime-ink)]"
              >
                {pwSaving && (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                )}
                Update password
              </Button>
            </form>
          </GlassCard>
        </TabsContent>

        <TabsContent value="sessions">
          <GlassCard className="space-y-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <p className="eyebrow">Refresh token sessions</p>
                <h2 className="font-display mt-1 text-lg uppercase tracking-tight">
                  Active Devices ({sessions.length})
                </h2>
                <p className="text-xs text-muted-foreground">
                  Refresh tokens rotate on every use and are stored only as
                  SHA-256 hashes.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={loadSessions}
                  disabled={sessionsLoading}
                  className="rounded-full"
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" /> Refresh
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={handleLogoutAll}
                  className="rounded-full"
                >
                  <LogOut className="size-3.5" aria-hidden="true" /> Log out all
                  devices
                </Button>
              </div>
            </div>

            {sessions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No active device sessions found.
              </p>
            ) : (
              <div className="space-y-2.5">
                {sessions.map((sess) => (
                  <div
                    key={sess.id}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-background/55 p-3.5 sm:flex-row sm:items-center"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary/70">
                        <Laptop className="size-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-xs font-semibold sm:text-sm max-w-[340px]">
                            {sess.user_agent}
                          </p>
                          {sess.is_current && (
                            <Badge className="rounded-full bg-[var(--lime)] text-[10px] font-bold text-[var(--lime-ink)]">
                              This device
                            </Badge>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                          IP: {sess.ip} · Last used:{" "}
                          {new Date(sess.last_used_at).toLocaleString()}
                        </p>
                      </div>
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => revokeDevice(sess)}
                      className="shrink-0 rounded-full text-xs"
                    >
                      Log out this device
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}

"use client";

import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  GraduationCap,
  Loader2,
  LogOut,
  Save,
  ShieldCheck,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import type { Area, User } from "@/lib/types";

const BRANCHES = ["CS", "IS", "EC", "AI", "EE", "ME", "CV", "DS"];

interface BlockedItem {
  user_id: number;
  display_name: string;
  home_area: string;
}

export default function ProfilePage() {
  const { user, setUser, logout, refresh } = useAuth();
  const router = useRouter();
  const [areas, setAreas] = useState<Area[]>([]);
  const [blocked, setBlocked] = useState<BlockedItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    branch: "CS",
    semester: "1",
    home_area: "",
    usual_departure: "08:15",
    preferred_gender: "any",
    phone: "",
    emergency_contact: "",
  });

  useEffect(() => {
    api.get<Area[]>("/api/areas").then(setAreas).catch(() => undefined);
    api
      .get<{ blocked: BlockedItem[] }>("/api/safety/blocked")
      .then((res) => setBlocked(res.blocked))
      .catch(() => undefined);
  }, []);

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
        emergency_contact: user.emergency_contact ?? "",
      });
    }
  }, [user]);

  function update<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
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
      await api.post(`/api/safety/block/${userId}`, {});
    } catch {
      // use fetch DELETE
    }
    try {
      const token = window.localStorage.getItem("commutebuddy_token");
      const base = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
      await fetch(`${base}/api/safety/block/${userId}`, {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      setBlocked((prev) => prev.filter((b) => b.user_id !== userId));
      toast.success("User unblocked");
    } catch {
      toast.error("Could not unblock user");
    }
  }

  if (!user) return null;

  return (
    <>
      <PageHeader
        title="Profile & Safety"
        description="Your commute preferences, verification badge, emergency contact and blocked users."
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            logout();
            router.push("/");
          }}
        >
          <LogOut className="size-4" /> Log out
        </Button>
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Student card</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500 to-blue-600 text-lg font-bold text-white">
                  {user.name
                    .split(" ")
                    .map((p) => p[0])
                    .slice(0, 2)
                    .join("")}
                </span>
                <div>
                  <p className="font-semibold">{user.name}</p>
                  <p className="text-xs text-muted-foreground">{user.email}</p>
                  {user.usn && (
                    <p className="text-[11px] font-medium text-teal-700 dark:text-teal-300">
                      USN: {user.usn}
                      {user.admission_year ? ` · Adm ${user.admission_year}` : ""}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary" className="gap-1">
                  <GraduationCap className="size-3" /> {user.college}
                </Badge>
                <Badge variant="secondary" className="gap-1">
                  {user.branch} · Sem {user.semester}
                </Badge>
                {user.verified ? (
                  <Badge className="gap-1 bg-emerald-600 text-white">
                    <BadgeCheck className="size-3" /> Verified college student
                  </Badge>
                ) : (
                  <Badge
                    variant="secondary"
                    className="gap-1 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  >
                    <AlertTriangle className="size-3" /> Unverified
                  </Badge>
                )}
              </div>
              <div className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
                <p>
                  Home area:{" "}
                  <span className="font-medium text-foreground">
                    {user.home_area}
                  </span>
                </p>
                <p>
                  Usual departure:{" "}
                  <span className="font-medium text-foreground">
                    {user.usual_departure}
                  </span>
                </p>
                <p>
                  Phone privacy:{" "}
                  <span className="font-medium text-foreground">
                    Hidden until a carpool request is accepted
                  </span>
                </p>
              </div>
              <div className="rounded-lg border border-teal-500/20 bg-teal-500/5 p-3 text-xs text-muted-foreground">
                <p className="flex items-center gap-1.5 font-medium text-foreground">
                  <ShieldCheck className="size-3.5 text-teal-600" /> Safety
                </p>
                <p className="mt-1">
                  Verified students match only with verified students of the
                  same college. Keep your emergency contact updated.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Ban className="size-4 text-muted-foreground" /> Blocked users
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {blocked.length === 0 ? (
                <p className="text-muted-foreground">No blocked students.</p>
              ) : (
                blocked.map((b) => (
                  <div
                    key={b.user_id}
                    className="flex items-center justify-between rounded-lg border px-3 py-2"
                  >
                    <span>
                      {b.display_name} ({b.home_area})
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => unblock(b.user_id)}
                    >
                      Unblock
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="lg:col-span-2 h-fit">
          <CardHeader>
            <CardTitle className="text-base">Edit profile</CardTitle>
            <CardDescription>
              Home area and departure time directly drive route estimates and
              carpool matching.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={save} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="name">Full name</Label>
                  <Input
                    id="name"
                    value={form.name}
                    onChange={(e) => update("name", e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>College</Label>
                  <Input value={user.college} disabled />
                </div>
                <div className="space-y-1.5">
                  <Label>Branch</Label>
                  <Select
                    value={form.branch}
                    onValueChange={(v) => update("branch", v)}
                  >
                    <SelectTrigger>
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
                    <SelectTrigger>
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
                    <SelectTrigger>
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
                    <SelectTrigger>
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
                  <Label htmlFor="phone">Phone (hidden until accepted)</Label>
                  <Input
                    id="phone"
                    value={form.phone}
                    onChange={(e) => update("phone", e.target.value)}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="emergency">Emergency contact</Label>
                  <Input
                    id="emergency"
                    value={form.emergency_contact}
                    onChange={(e) => update("emergency_contact", e.target.value)}
                  />
                </div>
              </div>

              <Button type="submit" disabled={saving}>
                {saving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Save className="size-4" />
                )}
                Save changes
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

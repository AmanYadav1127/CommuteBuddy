"use client";

import {
  BarChart3,
  Bus,
  ClipboardPlus,
  Clock,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  Route,
  Send,
  Shield,
  Sparkles,
  UserRound,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import type { CollegeItem, User } from "@/lib/types";
import { cn } from "@/lib/utils";

const BASE_NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/planner", label: "Route Planner", icon: Route },
  { href: "/matches", label: "Carpool Matches", icon: Users },
  { href: "/best-time", label: "Best Time to Leave", icon: Clock },
  { href: "/log-commute", label: "Log My Commute", icon: ClipboardPlus },
  { href: "/map", label: "Map", icon: MapIcon },
  { href: "/requests", label: "My Requests", icon: Send },
  { href: "/model-report", label: "Model Report", icon: BarChart3 },
  { href: "/profile", label: "Profile", icon: UserRound },
  { href: "/future", label: "Future Scope", icon: Sparkles },
];

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function NavLinks({
  isAdmin,
  onNavigate,
}: {
  isAdmin: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const items = isAdmin
    ? [...BASE_NAV_ITEMS, { href: "/admin", label: "Admin Colleges", icon: Shield }]
    : BASE_NAV_ITEMS;

  return (
    <nav className="flex flex-col gap-1">
      {items.map((item) => {
        const active = pathname === item.href;
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            <Icon className="size-4" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function Brand({ collegeLabel }: { collegeLabel: string }) {
  return (
    <Link href="/dashboard" className="flex items-center gap-2.5 min-w-0">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500 to-blue-600 text-white shadow-md">
        <Bus className="size-5" />
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block text-sm font-bold tracking-tight">
          CommuteBuddy
        </span>
        <span className="block truncate text-[11px] text-muted-foreground">
          {collegeLabel}
        </span>
      </span>
    </Link>
  );
}

function AdminCollegeSwitcher() {
  const { user, setUser } = useAuth();
  const [colleges, setColleges] = useState<CollegeItem[]>([]);

  useEffect(() => {
    if (user?.is_admin) {
      api
        .get<CollegeItem[]>("/api/admin/colleges")
        .then(setColleges)
        .catch(() => undefined);
    }
  }, [user?.is_admin]);

  if (!user?.is_admin || colleges.length === 0) return null;

  async function onSwitch(val: string) {
    try {
      const updated = await api.post<User>(`/api/admin/switch-college/${val}`);
      setUser(updated);
      toast.success(`Switched campus context to ${updated.college_short_name || updated.college}`);
      window.location.reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not switch college");
    }
  }

  return (
    <div className="mb-3 rounded-lg border border-dashed bg-muted/40 p-2.5">
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        Admin college switcher
      </p>
      <Select
        value={user.college_id ? String(user.college_id) : undefined}
        onValueChange={onSwitch}
      >
        <SelectTrigger className="h-8 text-xs">
          <SelectValue placeholder="Switch campus" />
        </SelectTrigger>
        <SelectContent>
          {colleges.map((c) => (
            <SelectItem key={c.id} value={String(c.id)}>
              {c.short_name} {!c.is_active ? "(Pending)" : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function UserFooter() {
  const { user, logout } = useAuth();
  const router = useRouter();
  if (!user) return null;

  const statusLabel =
    user.verification_status === "verified_college"
      ? "Verified college student"
      : user.verification_status === "unverified_pending_college"
      ? "Unverified · college pending"
      : "Unverified";

  return (
    <div className="rounded-xl border bg-muted/40 p-3">
      <div className="flex items-center gap-2.5">
        <span className="flex size-9 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-blue-600 text-xs font-bold text-white">
          {initials(user.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{user.name}</p>
          <p className="truncate text-[11px] text-muted-foreground">
            {user.usn ? `${user.usn} · ` : ""}
            {user.branch} · Sem {user.semester}
          </p>
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between gap-1">
        <Badge
          variant="secondary"
          className={
            user.verified
              ? "bg-emerald-500/15 text-[10px] text-emerald-700 dark:text-emerald-300"
              : "bg-amber-500/15 text-[10px] text-amber-700 dark:text-amber-300"
          }
        >
          {statusLabel}
        </Badge>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Log out"
          onClick={() => {
            logout();
            router.push("/");
          }}
        >
          <LogOut className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const collegeLabel =
    user?.college_short_name || user?.college || "Bengaluru Colleges";

  return (
    <div className="min-h-screen bg-muted/20">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r bg-background p-4 lg:flex">
        <div className="flex items-center justify-between gap-2">
          <Brand collegeLabel={collegeLabel} />
          <ThemeToggle />
        </div>
        <div className="mt-5 flex-1 overflow-y-auto">
          <AdminCollegeSwitcher />
          <NavLinks isAdmin={Boolean(user?.is_admin)} />
        </div>
        <UserFooter />
      </aside>

      <header className="sticky top-0 z-30 flex items-center justify-between border-b bg-background/90 px-4 py-3 backdrop-blur lg:hidden">
        <Brand collegeLabel={collegeLabel} />
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open menu"
            onClick={() => setOpen(true)}
          >
            <Menu className="size-5" />
          </Button>
        </div>
      </header>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 flex w-72 flex-col bg-background p-4 shadow-xl">
            <div className="flex items-center justify-between">
              <Brand collegeLabel={collegeLabel} />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close menu"
                onClick={() => setOpen(false)}
              >
                <X className="size-5" />
              </Button>
            </div>
            <div className="mt-5 flex-1 overflow-y-auto">
              <AdminCollegeSwitcher />
              <NavLinks
                isAdmin={Boolean(user?.is_admin)}
                onNavigate={() => setOpen(false)}
              />
            </div>
            <UserFooter />
          </div>
        </div>
      )}

      <main className="lg:pl-64">
        <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </div>
      </main>
    </div>
  );
}

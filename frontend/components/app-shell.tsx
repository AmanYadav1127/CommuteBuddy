"use client";

import {
  Bus,
  ClipboardPlus,
  Clock,
  GraduationCap,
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
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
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
import type { CollegeItem, RequestsList, User } from "@/lib/types";
import { cn } from "@/lib/utils";

const BASE_NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/planner", label: "Route Planner", icon: Route },
  { href: "/matches", label: "Carpool Matches", icon: Users },
  { href: "/best-time", label: "Best Time to Leave", icon: Clock },
  { href: "/log-commute", label: "Log My Commute", icon: ClipboardPlus },
  { href: "/map", label: "Map", icon: MapIcon },
  { href: "/requests", label: "My Requests", icon: Send },
  { href: "/profile", label: "Profile", icon: UserRound },
  { href: "/future", label: "Future Scope", icon: Sparkles },
];

const MOBILE_BOTTOM_TABS = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard },
  { href: "/planner", label: "Planner", icon: Route },
  { href: "/matches", label: "Carpool", icon: Users },
  { href: "/best-time", label: "Timing", icon: Clock },
  { href: "/requests", label: "Requests", icon: Send },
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
  pendingRequestsCount = 0,
  onNavigate,
}: {
  isAdmin: boolean;
  pendingRequestsCount?: number;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const items = isAdmin
    ? [...BASE_NAV_ITEMS, { href: "/admin", label: "Admin Colleges", icon: Shield }]
    : BASE_NAV_ITEMS;

  return (
    <nav aria-label="Primary app navigation" className="flex flex-col gap-1">
      {items.map((item) => {
        const active = pathname === item.href;
        const Icon = item.icon;
        const showBadge = item.href === "/requests" && pendingRequestsCount > 0;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition-all duration-200",
              active
                ? "bg-[var(--lime)] font-bold text-[#0e1311] shadow-[0_12px_28px_-14px_rgba(232,255,89,0.55)]"
                : "text-muted-foreground hover:bg-secondary/80 hover:text-foreground"
            )}
          >
            <Icon
              className={cn(
                "size-4 shrink-0 transition-transform duration-200 group-hover:scale-105",
                active ? "text-[#0e1311]" : "text-muted-foreground group-hover:text-foreground"
              )}
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {showBadge && (
              <span
                className={cn(
                  "inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                  active
                    ? "bg-[#0e1311] text-[var(--lime)]"
                    : "bg-[var(--lime)] text-[#0e1311]"
                )}
              >
                {pendingRequestsCount}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function Brand({ collegeLabel }: { collegeLabel: string }) {
  return (
    <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--lime)] text-[#0e1311] shadow-sm">
        <Bus className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 leading-tight">
        <span className="font-display block text-sm uppercase tracking-tight text-foreground">
          CommuteBuddy
        </span>
        <span className="block truncate text-[11px] font-medium text-muted-foreground">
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
      toast.success(
        `Switched campus context to ${updated.college_short_name || updated.college}`
      );
      window.location.reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not switch college");
    }
  }

  return (
    <div className="mb-4 rounded-2xl border border-dashed border-border bg-secondary/45 p-3">
      <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
        Admin college switcher
      </p>
      <Select
        value={user.college_id ? String(user.college_id) : undefined}
        onValueChange={onSwitch}
      >
        <SelectTrigger className="h-8 rounded-xl bg-background/70 text-xs">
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
      ? "Verified student"
      : user.verification_status === "unverified_pending_college"
        ? "Pending campus"
        : "Unverified";

  return (
    <div className="rounded-2xl border border-border bg-secondary/45 p-3">
      <div className="flex items-center gap-2.5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--lime)] font-display text-xs text-[#0e1311]">
          {initials(user.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{user.name}</p>
          <p className="truncate text-[11px] text-muted-foreground">
            {user.usn ? `${user.usn} · ` : ""}
            {user.branch} · Sem {user.semester}
          </p>
        </div>
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-1">
        <Badge
          variant="secondary"
          className={cn(
            "rounded-full text-[10px] font-semibold",
            user.verified
              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
          )}
        >
          {statusLabel}
        </Badge>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Log out"
          onClick={async () => {
            await logout();
            router.push("/");
          }}
        >
          <LogOut className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const seenIncomingRef = useRef<Set<number> | null>(null);
  const seenAcceptedRef = useRef<Set<number> | null>(null);

  const checkRequests = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.get<RequestsList>("/api/requests");
      const incomingPending = res.incoming.filter((r) => r.status === "pending");
      const acceptedOutgoing = res.outgoing.filter((r) => r.status === "accepted");
      setPendingCount(incomingPending.length);

      if (seenIncomingRef.current === null) {
        seenIncomingRef.current = new Set(incomingPending.map((r) => r.id));
        seenAcceptedRef.current = new Set(acceptedOutgoing.map((r) => r.id));
        return;
      }

      for (const req of incomingPending) {
        if (!seenIncomingRef.current.has(req.id)) {
          seenIncomingRef.current.add(req.id);
          toast.info(`New ride request from ${req.from_name}`, {
            description: `${req.from_area} → ${req.to_area}${req.departure_time ? ` (${req.departure_time})` : ""}`,
            action: {
              label: "View",
              onClick: () => router.push("/requests"),
            },
          });
        }
      }

      if (seenAcceptedRef.current) {
        for (const req of acceptedOutgoing) {
          if (!seenAcceptedRef.current.has(req.id)) {
            seenAcceptedRef.current.add(req.id);
            toast.success(`${req.to_name} accepted your carpool request!`, {
              description: "Open My Requests to view contact details.",
              action: {
                label: "Open",
                onClick: () => router.push("/requests"),
              },
            });
          }
        }
      }
    } catch {
      // Ignore silent background polling errors
    }
  }, [user, router]);

  useEffect(() => {
    if (!user) {
      seenIncomingRef.current = null;
      seenAcceptedRef.current = null;
      setPendingCount(0);
      return;
    }
    checkRequests();
    const interval = window.setInterval(checkRequests, 10000);
    const onFocus = () => checkRequests();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [user, pathname, checkRequests]);

  const collegeShort = user?.college_short_name || user?.college || "Bengaluru";
  const collegeFull = user?.college || "Bengaluru Colleges";

  return (
    <div className="relative min-h-screen bg-background text-foreground">
      {/* Subtle radial atmosphere */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -top-40 right-0 h-[420px] w-[520px] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--lime)_10%,transparent),transparent)] blur-3xl" />
      </div>

      {/* Frosted glass sidebar (>= 760px / md breakpoint) */}
      <aside className="fixed inset-y-3 left-3 z-30 hidden w-64 flex-col rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-4 shadow-[var(--glass-shadow)] backdrop-blur-2xl md:flex">
        <div className="flex items-center justify-between gap-2 pb-1">
          <Brand collegeLabel={collegeShort} />
          <ThemeToggle />
        </div>
        <div className="mt-4 flex-1 overflow-y-auto pr-0.5">
          <AdminCollegeSwitcher />
          <NavLinks isAdmin={Boolean(user?.is_admin)} pendingRequestsCount={pendingCount} />
        </div>
        <div className="pt-3">
          <UserFooter />
        </div>
      </aside>

      {/* Mobile top bar (< 760px / md) */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-background/85 px-4 backdrop-blur-xl md:hidden">
        <Brand collegeLabel={collegeShort} />
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open full navigation drawer"
            onClick={() => setOpen(true)}
          >
            <Menu className="size-5" aria-hidden="true" />
          </Button>
        </div>
      </header>

      {/* Desktop subtle frosted top bar displaying active college name */}
      <header className="sticky top-0 z-20 hidden h-14 items-center justify-between border-b border-border bg-background/75 px-8 backdrop-blur-xl md:flex md:pl-[18.25rem]">
        <div className="flex min-w-0 items-center gap-2.5 text-xs">
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-[var(--lime)]/15 lime-accent-text">
            <GraduationCap className="size-3.5" aria-hidden="true" />
          </span>
          <span className="truncate font-semibold text-foreground">{collegeFull}</span>
          {user?.home_area ? (
            <span className="hidden truncate text-muted-foreground lg:inline">
              · Usual pickup: {user.home_area}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          {user?.is_admin ? (
            <Badge className="rounded-full bg-[var(--lime)] text-[#0e1311] font-bold text-[10px]">
              Admin Mode
            </Badge>
          ) : null}
          <Link
            href="/profile"
            className="rounded-full border border-border bg-secondary/60 px-3 py-1 font-medium text-foreground transition-colors hover:border-foreground/30"
          >
            {user?.name?.split(" ")[0] || "Account"}
          </Link>
        </div>
      </header>

      {/* Mobile Drawer for full link access */}
      {open && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-label="Navigation menu">
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 flex w-72 flex-col border-r border-border bg-background p-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <Brand collegeLabel={collegeShort} />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close navigation menu"
                onClick={() => setOpen(false)}
              >
                <X className="size-5" aria-hidden="true" />
              </Button>
            </div>
            <div className="mt-5 flex-1 overflow-y-auto">
              <AdminCollegeSwitcher />
              <NavLinks
                isAdmin={Boolean(user?.is_admin)}
                pendingRequestsCount={pendingCount}
                onNavigate={() => setOpen(false)}
              />
            </div>
            <UserFooter />
          </div>
        </div>
      )}

      {/* Main Content with clean route-transition fade + slide */}
      <main className="md:pl-[17.5rem]">
        <div className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 sm:px-6 md:pb-12 lg:px-8">
          <div key={pathname} className="cb-page-enter">
            {children}
          </div>
        </div>
      </main>

      {/* Mobile bottom tab bar (< 760px / md) */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-background/90 px-1 py-1.5 backdrop-blur-xl md:hidden"
      >
        {MOBILE_BOTTOM_TABS.map((tab) => {
          const active = pathname === tab.href;
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition-colors",
                active
                  ? "bg-[var(--lime)] text-[#0e1311] font-bold"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <span className="relative">
                <Icon className="size-4" aria-hidden="true" />
                {tab.href === "/requests" && pendingCount > 0 && (
                  <span
                    aria-label={`${pendingCount} pending requests`}
                    className="absolute -right-2 -top-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-[#0e1311] px-1 text-[9px] font-bold text-[var(--lime)] ring-1 ring-[var(--lime)]"
                  >
                    {pendingCount}
                  </span>
                )}
              </span>
              <span className="truncate">{tab.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

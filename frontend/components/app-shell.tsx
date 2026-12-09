"use client";

import {
  Bus,
  Clock,
  Compass,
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
import { useTheme } from "next-themes";
import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { PaletteToggle } from "@/components/palette-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  LiquidGlassExpandableSidebar,
  type GlassNavGroup,
  type GlassNavItem,
} from "@/components/ui/liquid-glass-expandable-sidebar";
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

const MOBILE_BOTTOM_TABS = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard },
  { href: "/planner", label: "Commute", icon: Route },
  { href: "/map", label: "Map", icon: MapIcon },
  { href: "/requests", label: "Requests", icon: Send },
  { href: "/profile", label: "Profile", icon: UserRound },
];

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function AdminCollegeSwitcherCompact() {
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
        `Switched campus to ${updated.college_short_name || updated.college}`
      );
      window.location.reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not switch college");
    }
  }

  return (
    <Select
      value={user.college_id ? String(user.college_id) : undefined}
      onValueChange={onSwitch}
    >
      <SelectTrigger className="h-8 w-36 rounded-full bg-secondary/60 text-xs">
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
  );
}

function activeIdFromPath(pathname: string): string {
  if (pathname === "/dashboard") return "dashboard";
  if (pathname.startsWith("/planner")) return "planner";
  if (pathname.startsWith("/map")) return "map";
  if (pathname.startsWith("/requests")) return "requests";
  if (pathname.startsWith("/profile")) return "profile";
  if (pathname.startsWith("/future")) return "future";
  if (pathname.startsWith("/admin")) return "admin";
  return "dashboard";
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [expanded, setExpanded] = useState(true);

  const collegeShort = user?.college_short_name || user?.college || "Bengaluru";
  const collegeFull = user?.college || "Bengaluru Colleges";
  const isAdmin = Boolean(user?.is_admin);
  const brandHref = isAdmin ? "/admin" : "/dashboard";

  const groups: GlassNavGroup[] = useMemo(() => {
    if (isAdmin) {
      return [
        {
          label: "Administration",
          items: [
            {
              id: "admin",
              href: "/admin",
              label: "Admin Control",
              icon: <Shield />,
            },
          ],
        },
      ];
    }
    return [
      {
        label: "Commute",
        items: [
          {
            id: "dashboard",
            href: "/dashboard",
            label: "Dashboard",
            icon: <LayoutDashboard />,
          },
          {
            id: "planner",
            href: "/planner",
            label: "Commute Hub",
            icon: <Route />,
            children: [
              {
                id: "planner",
                href: "/planner",
                label: "Route Planner",
                icon: <Compass />,
              },
              {
                id: "matches",
                href: "/planner?tab=matches",
                label: "Carpool Matches",
                icon: <Users />,
              },
              {
                id: "best-time",
                href: "/planner?tab=best-time",
                label: "Best Time",
                icon: <Clock />,
              },
            ],
          },
          {
            id: "map",
            href: "/map",
            label: "Map",
            icon: <MapIcon />,
          },
        ],
      },
      {
        label: "Connect",
        items: [
          {
            id: "requests",
            href: "/requests",
            label: "My Requests",
            icon: <Send />,
          },
          {
            id: "future",
            href: "/future",
            label: "Future Scope",
            icon: <Sparkles />,
          },
        ],
      },
    ];
  }, [isAdmin]);

  const activeId = activeIdFromPath(pathname);

  const handleNavigate = (
    item: GlassNavItem,
    event: MouseEvent<HTMLAnchorElement>
  ) => {
    event.preventDefault();
    setMobileOpen(false);
    router.push(item.href);
  };

  return (
    <div className="relative min-h-screen bg-background text-foreground">
      {/* Subtle radial atmosphere */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -top-40 right-0 h-[420px] w-[520px] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--lime)_10%,transparent),transparent)] blur-3xl" />
      </div>

      {/* Desktop Liquid Glass Expandable Sidebar (vertically centered on the left) */}
      <div className="fixed left-3 top-1/2 z-30 hidden -translate-y-1/2 md:block">
        <LiquidGlassExpandableSidebar
          groups={groups}
          activeId={activeId}
          brand="CommuteBuddy"
          brandDetail={collegeShort}
          brandIcon={<Bus />}
          expanded={expanded}
          showSearch={false}
          onExpandedChange={setExpanded}
          onNavigate={handleNavigate}
          theme={resolvedTheme === "dark" ? "dark" : "light"}
          accent="var(--lime)"
          glass={{ blur: 10, opacity: 0.14, edge: 0.85, distortion: 16 }}
          account={
            user
              ? {
                  id: isAdmin ? "admin" : "profile",
                  name: user.name,
                  detail: isAdmin ? "Primary Admin" : collegeShort,
                  initials: initials(user.name),
                  href: isAdmin ? "/admin" : "/profile",
                }
              : undefined
          }
        />
      </div>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-background/85 px-4 backdrop-blur-xl md:hidden">
        <Link href={brandHref} className="flex min-w-0 items-center gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[var(--lime)] text-[var(--lime-ink)]">
            <Bus className="size-4" aria-hidden="true" />
          </span>
          <span className="font-display truncate text-sm uppercase tracking-tight">
            CommuteBuddy
          </span>
        </Link>
        <div className="flex items-center gap-1">
          <PaletteToggle />
          <ThemeToggle />
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open navigation menu"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="size-5" aria-hidden="true" />
          </Button>
        </div>
      </header>

      {/* Desktop subtle top bar */}
      <header
        className={cn(
          "sticky top-0 z-20 hidden h-14 items-center justify-between border-b border-border bg-background/75 px-8 backdrop-blur-xl transition-all duration-300 md:flex",
          expanded ? "md:pl-[18.25rem]" : "md:pl-[6.25rem]"
        )}
      >
        <div className="flex min-w-0 items-center gap-2.5 text-xs">
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-[var(--lime)]/15 lime-accent-text">
            <GraduationCap className="size-3.5" aria-hidden="true" />
          </span>
          <span title={collegeFull} className="truncate font-semibold text-foreground">
            {collegeShort}
          </span>
          {user?.home_area && !isAdmin ? (
            <span className="hidden truncate text-muted-foreground lg:inline">
              · {user.home_area}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2.5 text-xs">
          <AdminCollegeSwitcherCompact />
          {isAdmin && (
            <Badge className="rounded-full bg-[var(--lime)] text-[10px] font-bold text-[var(--lime-ink)]">
              Admin
            </Badge>
          )}
          <PaletteToggle />
          <ThemeToggle />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Log out"
            title="Log out"
            onClick={async () => {
              await logout();
              router.push("/");
            }}
          >
            <LogOut className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden"
          role="dialog"
          aria-label="Navigation menu"
        >
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <div className="absolute inset-y-3 left-3 flex items-start">
            <div className="relative">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Close navigation menu"
                onClick={() => setMobileOpen(false)}
                className="absolute -right-10 top-2 z-10 rounded-full bg-background/90 shadow"
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
              <LiquidGlassExpandableSidebar
                groups={groups}
                activeId={activeId}
                brand="CommuteBuddy"
                brandDetail={collegeShort}
                brandIcon={<Bus />}
                expanded={true}
                showSearch={false}
                onNavigate={handleNavigate}
                theme={resolvedTheme === "dark" ? "dark" : "light"}
                accent="var(--lime)"
                account={
                  user
                    ? {
                        id: isAdmin ? "admin" : "profile",
                        name: user.name,
                        detail: isAdmin ? "Primary Admin" : collegeShort,
                        initials: initials(user.name),
                        href: isAdmin ? "/admin" : "/profile",
                      }
                    : undefined
                }
              />
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main
        className={cn(
          "transition-all duration-300",
          expanded ? "md:pl-[17.75rem]" : "md:pl-[5.75rem]"
        )}
      >
        <div className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 sm:px-6 md:pb-12 lg:px-8">
          <div key={pathname} className="cb-page-enter">
            {children}
          </div>
        </div>
      </main>

      {/* Mobile bottom tab bar */}
      {!isAdmin && (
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
                    ? "bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
                <span className="truncate">{tab.label}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}

"use client";

import {
  AlertTriangle,
  Bell,
  Bus,
  Clock,
  Compass,
  Flag,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  MessagesSquare,
  Route,
  Shield,
  UserRound,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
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
import { formatClock, formatDateLabel } from "@/lib/format";
import type {
  AdminReportsResponse,
  ChatListResponse,
  ChatSummary,
  CollegeItem,
  PublishedRide,
  PublishedRidesResponse,
  RequestItem,
  RequestsList,
  User,
  UserNoticeItem,
  UserWarningItem,
} from "@/lib/types";
import { cn } from "@/lib/utils";

const MOBILE_BOTTOM_TABS = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard },
  { href: "/planner", label: "Commute", icon: Route },
  { href: "/map", label: "Map", icon: MapIcon },
  { href: "/requests", label: "Requests", icon: Inbox },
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
  const [selected, setSelected] = useState<string>("all");

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem("cb_admin_college_filter");
      if (saved) setSelected(saved);
    } catch {
      // ignore
    }
    const onExternalChange = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail) setSelected(detail);
    };
    window.addEventListener("cb:admin-college-change", onExternalChange);
    return () => window.removeEventListener("cb:admin-college-change", onExternalChange);
  }, []);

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
    setSelected(val);
    try {
      window.sessionStorage.setItem("cb_admin_college_filter", val);
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent("cb:admin-college-change", { detail: val }));

    if (val === "all") {
      toast.success("Showing All Colleges");
      return;
    }

    try {
      const updated = await api.post<User>(`/api/admin/switch-college/${val}`);
      setUser(updated);
      toast.success(
        `Switched campus to ${updated.college_short_name || updated.college}`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not switch college");
    }
  }

  return (
    <Select value={selected} onValueChange={onSwitch}>
      <SelectTrigger className="h-8 w-40 rounded-full bg-secondary/60 text-xs">
        <SelectValue placeholder="All Colleges" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All Colleges</SelectItem>
        {colleges.map((c) => (
          <SelectItem key={c.id} value={String(c.id)}>
            {c.short_name} {!c.is_active ? "(Pending)" : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function activeIdFromPath(pathname: string, tab?: string | null): string {
  if (pathname === "/dashboard") return "dashboard";
  if (pathname.startsWith("/planner")) {
    if (tab === "matches") return "matches";
    if (tab === "best-time") return "best-time";
    return "routes";
  }
  if (pathname.startsWith("/map")) return "map";
  if (pathname.startsWith("/requests")) return "requests";
  if (pathname.startsWith("/messages")) return "messages";
  if (pathname.startsWith("/profile")) return "profile";
  if (pathname.startsWith("/future")) return "future";
  if (pathname.startsWith("/admin/reports")) return "admin-reports";
  if (pathname.startsWith("/admin")) return "admin";
  return "dashboard";
}

function AppShellInner({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [chatUnreadCount, setChatUnreadCount] = useState(0);
  const [unreadChats, setUnreadChats] = useState<ChatSummary[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [matchingRides, setMatchingRides] = useState<PublishedRide[]>([]);
  const [incomingNotifs, setIncomingNotifs] = useState<RequestItem[]>([]);
  const [newRideIds, setNewRideIds] = useState<Set<number>>(new Set());
  const [activeWarnings, setActiveWarnings] = useState<UserWarningItem[]>([]);
  const [userNotices, setUserNotices] = useState<UserNoticeItem[]>([]);
  const [adminReportAlert, setAdminReportAlert] = useState<{
    newReports: number;
    autoBannedReviews: number;
    recentReports: Array<{
      id: number;
      reportedName: string;
      reason: string;
      sourceLabel: string;
      autoBanned: boolean;
    }>;
  }>({ newReports: 0, autoBannedReviews: 0, recentReports: [] });
  const seenIncomingRef = useRef<Set<number> | null>(null);
  const seenAcceptedRef = useRef<Set<number> | null>(null);
  const seenRideIdsRef = useRef<Set<number> | null>(null);
  const seenChatMsgIdsRef = useRef<Map<number, number> | null>(null);
  const seenNoticeIdsRef = useRef<Set<number> | null>(null);
  const seenAdminReportIdsRef = useRef<Set<number> | null>(null);
  const seenAutoBannedUserIdsRef = useRef<Set<number> | null>(null);

  const checkNotifications = useCallback(async () => {
    if (!user) return;
    if (user.is_admin) {
      try {
        const repRes = await api.get<AdminReportsResponse>("/api/admin/reports");
        const newRows = repRes.groups
          .flatMap((g) => g.reports)
          .filter((r) => r.status === "new");
        const autoBannedGroups = repRes.groups.filter(
          (g) => g.auto_banned && g.needs_admin_review
        );
        const autoUserSet = new Set(autoBannedGroups.map((g) => g.reported_user_id));

        setAdminReportAlert({
          newReports: repRes.new_reports_count,
          autoBannedReviews: repRes.auto_banned_review_count,
          recentReports: newRows.slice(0, 6).map((r) => ({
            id: r.id,
            reportedName: r.reported_user_name,
            reason: r.reason,
            sourceLabel: r.source_label,
            autoBanned: autoUserSet.has(r.reported_user_id),
          })),
        });

        if (seenAdminReportIdsRef.current === null) {
          seenAdminReportIdsRef.current = new Set(newRows.map((r) => r.id));
          seenAutoBannedUserIdsRef.current = new Set(autoUserSet);
        } else {
          for (const r of newRows) {
            if (!seenAdminReportIdsRef.current.has(r.id)) {
              seenAdminReportIdsRef.current.add(r.id);
              toast.warning(`New safety report against ${r.reported_user_name}`, {
                description: `${r.reason} · ${r.source_label}`,
                action: {
                  label: "Open Reports",
                  onClick: () => router.push("/admin/reports"),
                },
              });
            }
          }
          if (seenAutoBannedUserIdsRef.current) {
            for (const g of autoBannedGroups) {
              if (!seenAutoBannedUserIdsRef.current.has(g.reported_user_id)) {
                seenAutoBannedUserIdsRef.current.add(g.reported_user_id);
                toast.error(`Auto-banned for review: ${g.reported_user_name}`, {
                  description: `${g.active_unique_reporters} unique reporters reached ban threshold`,
                  action: {
                    label: "Review",
                    onClick: () => router.push("/admin/reports"),
                  },
                });
              }
            }
          }
        }
      } catch {
        // ignore silent background poll errors
      }
      return;
    }

    try {
      const pubParams = new URLSearchParams({ cross_college: "true" });
      if (user.college) pubParams.set("destination", user.college);
      if (user.home_area) pubParams.set("origin", user.home_area);
      const [reqRes, pubRes, chatRes, warnRes, noticeRes] = await Promise.allSettled([
        api.get<RequestsList>("/api/requests"),
        api.get<PublishedRidesResponse>(`/api/trips/published?${pubParams.toString()}`),
        api.get<ChatListResponse>("/api/chats"),
        api.get<UserWarningItem[]>("/api/safety/warnings/active"),
        api.get<UserNoticeItem[]>("/api/safety/notices"),
      ]);

      if (warnRes.status === "fulfilled") {
        setActiveWarnings(warnRes.value);
      }

      if (noticeRes.status === "fulfilled") {
        const list = noticeRes.value || [];
        setUserNotices(list);
        const unread = list.filter((n) => !n.is_read);
        if (seenNoticeIdsRef.current === null) {
          seenNoticeIdsRef.current = new Set(unread.map((n) => n.id));
        } else {
          for (const n of unread) {
            if (!seenNoticeIdsRef.current.has(n.id)) {
              seenNoticeIdsRef.current.add(n.id);
              toast.warning(n.title, { description: n.message });
            }
          }
        }
      }

      if (reqRes.status === "fulfilled") {
        const res = reqRes.value;
        const incomingPending = res.incoming.filter((r) => r.status === "pending");
        const acceptedOutgoing = res.outgoing.filter((r) => r.status === "accepted");
        setPendingCount(incomingPending.length);
        setIncomingNotifs(incomingPending);

        if (seenIncomingRef.current === null) {
          seenIncomingRef.current = new Set(incomingPending.map((r) => r.id));
          seenAcceptedRef.current = new Set(acceptedOutgoing.map((r) => r.id));
        } else {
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
        }
      }

      if (pubRes.status === "fulfilled") {
        // Every ride heading toward the user's permanent campus (real + same-origin first)
        const campusRides = [...(pubRes.value.rides || [])].sort((a, b) => {
          const demoDiff = Number(Boolean(a.is_demo)) - Number(Boolean(b.is_demo));
          if (demoDiff !== 0) return demoDiff;
          const origDiff = Number(b.matches_user_origin) - Number(a.matches_user_origin);
          if (origDiff !== 0) return origDiff;
          return b.trip_id - a.trip_id;
        });
        setMatchingRides(campusRides);

        const campusLabel = user.college_short_name || user.college || "your campus";
        const storageKey = `cb_popped_rides_${user.id}`;
        let popped = new Set<number>();
        try {
          const raw = window.sessionStorage.getItem(storageKey);
          if (raw) popped = new Set(JSON.parse(raw) as number[]);
        } catch {
          // ignore storage errors
        }

        if (seenRideIdsRef.current === null) {
          seenRideIdsRef.current = new Set(campusRides.map((r) => r.trip_id));
          // Also pop up once per session for a brand-new real ride posted within last 2 min
          const nowMs = Date.now();
          const brandNew = campusRides.filter((r) => {
            if (r.is_demo || !r.created_at || popped.has(r.trip_id)) return false;
            const createdMs = new Date(
              r.created_at.endsWith("Z") ? r.created_at : `${r.created_at}Z`
            ).getTime();
            return Number.isFinite(createdMs) && nowMs - createdMs <= 120_000;
          });
          if (brandNew.length > 0) {
            const first = brandNew[0];
            popped.add(first.trip_id);
            try {
              window.sessionStorage.setItem(storageKey, JSON.stringify(Array.from(popped)));
            } catch {
              // ignore
            }
            setNewRideIds((prev) => new Set(prev).add(first.trip_id));
            toast.info(`New ride heading to ${campusLabel}: ${first.publisher_name}`, {
              description: `${first.route_key} · ${first.ride_date ? `${formatDateLabel(first.ride_date)} · ` : ""}${formatClock(first.departure_time)}`,
              action: {
                label: "View ride",
                onClick: () => router.push("/planner?tab=matches"),
              },
            });
          }
        } else {
          const freshIds: number[] = [];
          for (const ride of campusRides) {
            if (!seenRideIdsRef.current.has(ride.trip_id)) {
              seenRideIdsRef.current.add(ride.trip_id);
              freshIds.push(ride.trip_id);
              popped.add(ride.trip_id);
              toast.info(
                ride.matches_user_origin
                  ? `New ride on your route to ${campusLabel}: ${ride.publisher_name}`
                  : `New ride heading to ${campusLabel}: ${ride.publisher_name}`,
                {
                  description: `${ride.route_key} · ${ride.ride_date ? `${formatDateLabel(ride.ride_date)} · ` : ""}${formatClock(ride.departure_time)}`,
                  action: {
                    label: "View ride",
                    onClick: () => router.push("/planner?tab=matches"),
                  },
                }
              );
            }
          }
          if (freshIds.length > 0) {
            try {
              window.sessionStorage.setItem(storageKey, JSON.stringify(Array.from(popped)));
            } catch {
              // ignore
            }
            setNewRideIds((prev) => {
              const next = new Set(prev);
              freshIds.forEach((id) => next.add(id));
              return next;
            });
          }
        }
      }

      if (chatRes.status === "fulfilled") {
        const chats = chatRes.value.chats || [];
        setChatUnreadCount(chatRes.value.total_unread || 0);
        setUnreadChats(chats.filter((c) => c.unread_count > 0 && c.status !== "blocked"));

        const activeUrlChatId =
          typeof window !== "undefined" && pathname.startsWith("/messages")
            ? Number(new URLSearchParams(window.location.search).get("chatId") || "0")
            : 0;

        if (seenChatMsgIdsRef.current === null) {
          const initial = new Map<number, number>();
          for (const c of chats) {
            if (c.last_message_id) initial.set(c.id, c.last_message_id);
          }
          seenChatMsgIdsRef.current = initial;
        } else {
          for (const c of chats) {
            if (
              c.status !== "blocked" &&
              c.unread_count > 0 &&
              c.last_message_id &&
              c.last_sender_id !== user.id &&
              seenChatMsgIdsRef.current.get(c.id) !== c.last_message_id
            ) {
              seenChatMsgIdsRef.current.set(c.id, c.last_message_id);
              if (activeUrlChatId !== c.id) {
                toast.info(`New message from ${c.other_name}`, {
                  description: `${c.route_key} · ${c.ride_date ? `${formatDateLabel(c.ride_date)} · ` : ""}${formatClock(c.departure_time)}`,
                  action: {
                    label: "Open chat",
                    onClick: () => router.push(`/messages?chatId=${c.id}`),
                  },
                });
              }
            } else if (c.last_message_id) {
              seenChatMsgIdsRef.current.set(c.id, c.last_message_id);
            }
          }
        }
      }
    } catch {
      // ignore silent background poll errors
    }
  }, [user, pathname, router]);

  useEffect(() => {
    if (!user) {
      seenIncomingRef.current = null;
      seenAcceptedRef.current = null;
      seenRideIdsRef.current = null;
      seenChatMsgIdsRef.current = null;
      seenNoticeIdsRef.current = null;
      seenAdminReportIdsRef.current = null;
      seenAutoBannedUserIdsRef.current = null;
      setPendingCount(0);
      setChatUnreadCount(0);
      setUnreadChats([]);
      setMatchingRides([]);
      setIncomingNotifs([]);
      setNewRideIds(new Set());
      setActiveWarnings([]);
      setUserNotices([]);
      setAdminReportAlert({ newReports: 0, autoBannedReviews: 0, recentReports: [] });
      return;
    }
    checkNotifications();
    const interval = window.setInterval(checkNotifications, 5000);
    const onFocus = () => checkNotifications();
    window.addEventListener("focus", onFocus);
    window.addEventListener("cb-refresh-notifications", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("cb-refresh-notifications", onFocus);
    };
  }, [user, pathname, checkNotifications]);

  const collegeShort = user?.college_short_name || user?.college || "Bengaluru";
  const collegeFull = user?.college || "Bengaluru Colleges";
  const isAdmin = Boolean(user?.is_admin);
  const brandHref = !user ? "/" : isAdmin ? "/admin" : "/dashboard";

  const groups: GlassNavGroup[] = useMemo(() => {
    if (isAdmin) {
      const totalAdminAlerts =
        adminReportAlert.newReports + adminReportAlert.autoBannedReviews;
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
            {
              id: "admin-reports",
              href: "/admin/reports",
              label: totalAdminAlerts > 0 ? `Reports (${totalAdminAlerts})` : "Reports",
              icon: <Flag />,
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
                id: "routes",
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
            id: "messages",
            href: "/messages",
            label: chatUnreadCount > 0 ? `Messages (${chatUnreadCount})` : "Messages",
            icon: <MessagesSquare />,
          },
          {
            id: "requests",
            href: "/requests",
            label: pendingCount > 0 ? `My Requests (${pendingCount})` : "My Requests",
            icon: <Inbox />,
          },
        ],
      },
    ];
  }, [isAdmin, pendingCount, chatUnreadCount, adminReportAlert]);

  const activeId = activeIdFromPath(pathname, searchParams.get("tab"));

  const handleNavigate = (
    item: GlassNavItem,
    event: MouseEvent<HTMLAnchorElement>
  ) => {
    event.preventDefault();
    setMobileOpen(false);
    router.push(item.href);
  };

  async function dismissWarning(warningId: number) {
    try {
      await api.post(`/api/safety/warnings/${warningId}/acknowledge`, {});
      setActiveWarnings((prev) => prev.filter((w) => w.id !== warningId));
    } catch {
      toast.error("Could not acknowledge warning");
    }
  }

  async function markNoticesRead() {
    try {
      await api.post("/api/safety/notices/read", {});
      setUserNotices((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch {
      // ignore
    }
  }

  const unreadUserNotices = userNotices.filter((n) => !n.is_read);
  const unreadBadge = isAdmin
    ? adminReportAlert.newReports + adminReportAlert.autoBannedReviews
    : pendingCount + newRideIds.size + chatUnreadCount + unreadUserNotices.length;

  const notificationControl = isAdmin ? (
    <div className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Admin notifications"
        title="Admin notifications"
        aria-expanded={notifOpen}
        onClick={() => setNotifOpen((prev) => !prev)}
        className="relative"
      >
        <Bell className="size-5" aria-hidden="true" />
        {unreadBadge > 0 && (
          <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold text-white">
            {unreadBadge}
          </span>
        )}
      </Button>

      {notifOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setNotifOpen(false)}
          />
          <div
            role="region"
            aria-label="Admin notifications"
            className="glass-card glass-card--highlight fixed right-4 top-14 z-50 w-80 max-w-[calc(100vw-2rem)] space-y-3 p-4 shadow-2xl md:right-8"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
              <h2 className="font-display text-xs uppercase tracking-wider">
                Safety Reports Alerts
              </h2>
              <Link
                href="/admin/reports"
                onClick={() => setNotifOpen(false)}
                className="text-[11px] font-semibold lime-accent-text hover:underline"
              >
                Open Reports
              </Link>
            </div>
            <div className="max-h-72 space-y-2 overflow-y-auto text-xs">
              {adminReportAlert.autoBannedReviews > 0 && (
                <Link
                  href="/admin/reports"
                  onClick={() => setNotifOpen(false)}
                  className="block rounded-xl border border-destructive/50 bg-destructive/10 p-2.5 text-destructive"
                >
                  <p className="font-bold">
                    {adminReportAlert.autoBannedReviews} auto-banned user(s) awaiting review
                  </p>
                </Link>
              )}
              {adminReportAlert.recentReports.length === 0 ? (
                <p className="rounded-xl bg-secondary/40 px-2.5 py-2 text-[11px] text-muted-foreground">
                  No new safety reports right now.
                </p>
              ) : (
                adminReportAlert.recentReports.map((r) => (
                  <Link
                    key={r.id}
                    href="/admin/reports"
                    onClick={() => setNotifOpen(false)}
                    className="block rounded-xl border border-border/70 bg-secondary/35 p-2.5 transition-colors hover:border-[var(--lime)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-foreground">
                        {r.reportedName}
                      </span>
                      <Badge variant="secondary" className="rounded-full text-[9px] capitalize">
                        {r.reason}
                      </Badge>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {r.sourceLabel}
                    </p>
                  </Link>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  ) : (
    <div className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Notifications"
        title="Notifications"
        aria-expanded={notifOpen}
        onClick={() => setNotifOpen((prev) => !prev)}
        className="relative"
      >
        <Bell className="size-5" aria-hidden="true" />
        {unreadBadge > 0 && (
          <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-[var(--lime)] px-1 text-[9px] font-bold text-[var(--lime-ink)]">
            {unreadBadge}
          </span>
        )}
      </Button>

      {notifOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setNotifOpen(false)}
          />
          <div
            role="region"
            aria-label="Notifications"
            className="glass-card glass-card--highlight fixed right-4 top-14 z-50 w-80 max-w-[calc(100vw-2rem)] space-y-3 p-4 shadow-2xl md:right-8"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
              <h2 className="font-display text-xs uppercase tracking-wider">
                Notifications
              </h2>
              {newRideIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setNewRideIds(new Set())}
                  className="text-[11px] font-semibold text-muted-foreground hover:text-foreground"
                >
                  Mark read
                </button>
              )}
            </div>

            <div className="max-h-80 space-y-3 overflow-y-auto pr-1 text-xs">
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Rides heading to {collegeShort} ({matchingRides.length})
                </p>
                {matchingRides.length === 0 ? (
                  <p className="rounded-xl bg-secondary/40 px-2.5 py-2 text-[11px] text-muted-foreground">
                    No active rides heading to {collegeShort} yet. You&apos;ll get an alert automatically when one is posted.
                  </p>
                ) : (
                  matchingRides.slice(0, 6).map((ride) => {
                    const isFresh = newRideIds.has(ride.trip_id);
                    return (
                      <Link
                        key={ride.trip_id}
                        href="/planner?tab=matches"
                        onClick={() => {
                          setNotifOpen(false);
                          setNewRideIds((prev) => {
                            const next = new Set(prev);
                            next.delete(ride.trip_id);
                            return next;
                          });
                        }}
                        className={cn(
                          "block rounded-xl border p-2.5 transition-colors hover:border-[var(--lime)]",
                          isFresh
                            ? "border-[var(--lime)]/70 bg-[var(--lime)]/10"
                            : "border-border/70 bg-secondary/35"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold text-foreground">
                            {ride.publisher_name}
                          </span>
                          <div className="flex items-center gap-1">
                            {ride.matches_user_origin && (
                              <Badge variant="secondary" className="rounded-full px-1.5 py-0 text-[9px]">
                                Your route
                              </Badge>
                            )}
                            {ride.is_other_college && (
                              <Badge variant="secondary" className="rounded-full bg-sky-500/15 px-1.5 py-0 text-[9px] text-sky-700 dark:text-sky-300">
                                Other college
                              </Badge>
                            )}
                            {isFresh && (
                              <Badge className="rounded-full bg-[var(--lime)] px-1.5 py-0 text-[9px] font-bold text-[var(--lime-ink)]">
                                New
                              </Badge>
                            )}
                          </div>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                          {ride.route_key} ·{" "}
                          {ride.ride_date ? `${formatDateLabel(ride.ride_date)} · ` : ""}
                          {formatClock(ride.departure_time)}
                        </p>
                      </Link>
                    );
                  })
                )}
              </div>

              {unreadChats.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Unread messages ({chatUnreadCount})
                  </p>
                  {unreadChats.slice(0, 4).map((c) => (
                    <Link
                      key={c.id}
                      href={`/messages?chatId=${c.id}`}
                      onClick={() => setNotifOpen(false)}
                      className="block rounded-xl border border-[var(--lime)]/70 bg-[var(--lime)]/10 p-2.5 transition-colors hover:border-[var(--lime)]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-foreground">
                          {c.other_name}
                        </span>
                        <Badge className="rounded-full bg-[var(--lime)] px-1.5 py-0 text-[9px] font-bold text-[var(--lime-ink)]">
                          {c.unread_count} new
                        </Badge>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {c.route_key} ·{" "}
                        {c.ride_date ? `${formatDateLabel(c.ride_date)} · ` : ""}
                        {formatClock(c.departure_time)}
                      </p>
                    </Link>
                  ))}
                </div>
              )}

              {unreadUserNotices.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Safety &amp; Ride Updates ({unreadUserNotices.length})
                    </p>
                    <button
                      type="button"
                      onClick={markNoticesRead}
                      className="text-[10px] font-semibold text-muted-foreground hover:text-foreground"
                    >
                      Clear
                    </button>
                  </div>
                  {unreadUserNotices.slice(0, 4).map((notice) => (
                    <div
                      key={notice.id}
                      className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px]"
                    >
                      <p className="font-semibold text-foreground">{notice.title}</p>
                      <p className="mt-0.5 text-muted-foreground">{notice.message}</p>
                    </div>
                  ))}
                </div>
              )}

              {incomingNotifs.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Incoming ride requests ({incomingNotifs.length})
                  </p>
                  {incomingNotifs.slice(0, 4).map((req) => (
                    <Link
                      key={req.id}
                      href="/requests"
                      onClick={() => setNotifOpen(false)}
                      className="block rounded-xl border border-border/70 bg-secondary/35 p-2.5 transition-colors hover:border-[var(--lime)]"
                    >
                      <span className="font-semibold text-foreground">
                        {req.from_name}
                      </span>
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {req.from_area} → {req.to_area}
                        {req.departure_time ? ` · ${formatClock(req.departure_time)}` : ""}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );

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
          brandHref={brandHref}
          onBrandClick={(e) => {
            e.preventDefault();
            setMobileOpen(false);
            router.push(brandHref);
          }}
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
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--lime)] text-[var(--lime-ink)]">
            <Bus className="size-5" aria-hidden="true" />
          </span>
          <span className="font-display truncate text-sm uppercase tracking-tight">
            CommuteBuddy
          </span>
        </Link>
        <div className="flex items-center gap-1">
          {notificationControl}
          <PaletteToggle />
          <ThemeToggle />
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open navigation menu"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="size-6" aria-hidden="true" />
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
          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--lime)]/15 lime-accent-text">
            <GraduationCap className="size-[18px]" aria-hidden="true" />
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
          {notificationControl}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Log out"
            title="Log out"
            onClick={async () => {
              await logout();
              router.push("/");
            }}
          >
            <LogOut className="size-5" aria-hidden="true" />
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
                brandHref={brandHref}
                onBrandClick={(e) => {
                  e.preventDefault();
                  setMobileOpen(false);
                  router.push(brandHref);
                }}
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
          {!isAdmin && activeWarnings.length > 0 && (
            <div className="mb-5 space-y-2" role="region" aria-label="Account safety warnings">
              {activeWarnings.map((w) => (
                <div
                  key={w.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-500/50 bg-amber-500/12 px-4 py-3 text-xs sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className="mt-0.5 size-4 shrink-0 text-amber-500"
                      aria-hidden="true"
                    />
                    <div className="space-y-0.5">
                      <p className="font-bold uppercase tracking-wide text-amber-600 dark:text-amber-300">
                        Account Warning {w.reason ? `(${w.reason})` : ""}
                      </p>
                      <p className="text-foreground">{w.message}</p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => dismissWarning(w.id)}
                    className="shrink-0 rounded-full text-xs"
                  >
                    I understand
                  </Button>
                </div>
              ))}
            </div>
          )}

          <div key={pathname} className="cb-page-enter">
            {children}
          </div>

          <footer className="mt-14 border-t border-border pt-6 text-xs text-muted-foreground">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="leading-relaxed">
                <span className="font-semibold text-foreground">Future scope:</span>{" "}
                Cross-city VTU expansion · Live GPS tracking · In-app UPI fare split · Campus SOS alert · Live BMTC &amp; Metro feeds · Kannada support · Production SMTP verification
              </p>
            </div>
          </footer>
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
      )}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <AppShellInner>{children}</AppShellInner>
    </Suspense>
  );
}

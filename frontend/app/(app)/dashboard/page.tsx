"use client";

import {
  ArrowUpRight,
  Bell,
  Clock,
  IndianRupee,
  Leaf,
  MapPin,
  RefreshCw,
  Route,
  Timer,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/components/auth-provider";
import { EmptyState } from "@/components/empty-state";
import { MatchCard } from "@/components/match-card";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { TodayActiveRides } from "@/components/today-active-rides";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { RevealOnScroll } from "@/components/ui/reveal-on-scroll";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { formatClock, formatDateLabel, inr } from "@/lib/format";
import type {
  DashboardResponse,
  PublishedRide,
  PublishedRidesResponse,
} from "@/lib/types";

export default function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [matchingRouteRides, setMatchingRouteRides] = useState<PublishedRide[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const pubParams = new URLSearchParams({ cross_college: "true" });
      if (user?.college) pubParams.set("destination", user.college);
      if (user?.home_area) pubParams.set("origin", user.home_area);
      const [dash, pubRes] = await Promise.all([
        api.get<DashboardResponse>("/api/dashboard"),
        api
          .get<PublishedRidesResponse>(`/api/trips/published?${pubParams.toString()}`)
          .catch(() => null),
      ]);
      setData(dash);
      if (pubRes?.rides) {
        setMatchingRouteRides(
          [...pubRes.rides].sort((a, b) => {
            const demoDiff = Number(Boolean(a.is_demo)) - Number(Boolean(b.is_demo));
            if (demoDiff !== 0) return demoDiff;
            const origDiff = Number(b.matches_user_origin) - Number(a.matches_user_origin);
            if (origDiff !== 0) return origDiff;
            return b.trip_id - a.trip_id;
          })
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }, [user?.home_area, user?.college]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <>
        <PageHeader eyebrow="Overview" title="Dashboard" />
        <Skeleton className="mb-5 h-32 rounded-[24px]" />
        <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="h-32 rounded-[22px]" />
          ))}
        </div>
      </>
    );
  }

  if (error || !data) {
    return (
      <EmptyState
        icon={RefreshCw}
        title="Could not load your dashboard"
        description={error ?? "Backend may be offline."}
        action={
          <Button onClick={load} className="rounded-full">
            Retry
          </Button>
        }
      />
    );
  }

  const { summary, recent_matches } = data;
  const firstName = user?.name?.split(" ")[0] || "there";
  const campusLabel = user?.college_short_name || user?.college || "Campus";
  const bestSavingsHighlight = summary.money_saved_by_carpool >= 0;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={campusLabel} title="Dashboard" />

      {/* Hero Strip */}
      <RevealOnScroll>
        <GlassCard highlighted className="p-6">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
            <div className="space-y-2">
              <h2 className="font-display text-xl uppercase tracking-tight sm:text-2xl">
                Hey {firstName}
              </h2>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <MapPin className="size-4 lime-accent-text" aria-hidden="true" />
                  {user?.home_area ?? "Pickup"} → {campusLabel}
                </span>
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Clock className="size-4" aria-hidden="true" />
                  Usual {formatClock(summary.usual_departure)} · Best{" "}
                  <strong className="lime-accent-text">
                    {formatClock(summary.best_departure)}
                  </strong>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                asChild
                className="rounded-full bg-[var(--lime)] px-5 font-bold text-[var(--lime-ink)] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]"
              >
                <Link href="/planner">
                  <Route className="size-4" aria-hidden="true" />
                  Commute Hub
                </Link>
              </Button>
            </div>
          </div>
        </GlassCard>
      </RevealOnScroll>

      {/* Quick Feature Cards (Clickable) */}
      <RevealOnScroll delayMs={25}>
        <div className="grid gap-4 md:grid-cols-3">
          <Link
            href="/planner"
            className="group block rounded-[24px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)]"
          >
            <GlassCard
              interactive
              className="flex h-full flex-col justify-between gap-3 p-5 transition-all duration-200 group-hover:-translate-y-1 group-hover:border-[var(--lime)]/70 group-hover:shadow-lg"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex size-10 items-center justify-center rounded-2xl bg-[var(--lime)]/15 lime-accent-text transition-transform duration-200 group-hover:scale-105">
                  <Route className="size-5" aria-hidden="true" />
                </span>
                <ArrowUpRight
                  className="size-4 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
                  aria-hidden="true"
                />
              </div>
              <div>
                <h3 className="font-display text-base uppercase tracking-tight">
                  Route Planner
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Compare official BMTC, Metro, Auto &amp; shared cab fares along{" "}
                  {user?.home_area ?? "your corridor"}.
                </p>
              </div>
            </GlassCard>
          </Link>

          <Link
            href="/planner?tab=matches"
            className="group block rounded-[24px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)]"
          >
            <GlassCard
              interactive
              className="flex h-full flex-col justify-between gap-3 p-5 transition-all duration-200 group-hover:-translate-y-1 group-hover:border-[var(--lime)]/70 group-hover:shadow-lg"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex size-10 items-center justify-center rounded-2xl bg-[var(--lime)]/15 lime-accent-text transition-transform duration-200 group-hover:scale-105">
                  <Users className="size-5" aria-hidden="true" />
                </span>
                <ArrowUpRight
                  className="size-4 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
                  aria-hidden="true"
                />
              </div>
              <div>
                <h3 className="font-display text-base uppercase tracking-tight">
                  Carpool Matches
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {summary.total_matches} classmate match(es) · Publish or request a seat.
                </p>
              </div>
            </GlassCard>
          </Link>

          <Link
            href="/planner?tab=best-time"
            className="group block rounded-[24px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)]"
          >
            <GlassCard
              interactive
              className="flex h-full flex-col justify-between gap-3 p-5 transition-all duration-200 group-hover:-translate-y-1 group-hover:border-[var(--lime)]/70 group-hover:shadow-lg"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex size-10 items-center justify-center rounded-2xl bg-[var(--lime)]/15 lime-accent-text transition-transform duration-200 group-hover:scale-105">
                  <Timer className="size-5" aria-hidden="true" />
                </span>
                <ArrowUpRight
                  className="size-4 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
                  aria-hidden="true"
                />
              </div>
              <div>
                <h3 className="font-display text-base uppercase tracking-tight">
                  Best Time to Leave
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Leave at {formatClock(summary.best_departure)} to save{" "}
                  {summary.time_saved_min} min vs usual.
                </p>
              </div>
            </GlassCard>
          </Link>
        </div>
      </RevealOnScroll>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <RevealOnScroll delayMs={40}>
          <StatCard
            title="Money saved"
            value={inr(summary.money_saved_by_carpool)}
            numericValue={summary.money_saved_by_carpool}
            prefix="₹"
            subtitle="per month"
            icon={IndianRupee}
            highlighted={bestSavingsHighlight}
            sparkline={[40, 48, 52, 61, 68, 74, 86]}
            href="/planner"
          />
        </RevealOnScroll>
        <RevealOnScroll delayMs={90}>
          <StatCard
            title="Time saved"
            value={`${summary.time_saved_min} min`}
            numericValue={summary.time_saved_min}
            suffix=" min"
            subtitle={`Leave at ${formatClock(summary.best_departure)}`}
            icon={Timer}
            sparkline={[18, 22, 16, 26, 29, 25, Math.max(summary.time_saved_min, 10)]}
            href="/planner?tab=best-time"
          />
        </RevealOnScroll>
        <RevealOnScroll delayMs={140}>
          <StatCard
            title="CO₂ avoided"
            value={`${summary.co2_saved_kg} kg`}
            numericValue={summary.co2_saved_kg}
            suffix=" kg"
            decimals={1}
            subtitle="per month"
            icon={Leaf}
            sparkline={[25, 32, 41, 45, 58, 66, 75]}
            href="/planner"
          />
        </RevealOnScroll>
        <RevealOnScroll delayMs={190}>
          <StatCard
            title="Carpool matches"
            value={String(summary.total_matches)}
            numericValue={summary.total_matches}
            subtitle={`${summary.pending_requests} pending`}
            icon={Users}
            sparkline={[20, 35, 30, 50, 48, 60, Math.max(summary.total_matches * 10, 20)]}
            href="/planner?tab=matches"
          />
        </RevealOnScroll>
      </div>

      {/* Notifications Section for New Matching Rides */}
      <RevealOnScroll delayMs={100}>
        <GlassCard className="space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-xl bg-[var(--lime)]/15 lime-accent-text">
                <Bell className="size-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-display text-base uppercase tracking-tight">
                  Notifications · Rides Heading to {campusLabel}
                </h2>
                <p className="text-xs text-muted-foreground">
                  Automatic popup alerts whenever someone publishes a ride toward{" "}
                  {campusLabel} (even without searching manually).
                </p>
              </div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="rounded-full transition-all duration-200 hover:-translate-y-0.5 hover:bg-[var(--lime)]/15"
            >
              <Link href="/planner?tab=matches">
                Open matches <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>

          {matchingRouteRides.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border bg-secondary/25 px-4 py-3 text-xs text-muted-foreground">
              No active rides heading to {campusLabel} yet. You&apos;ll get an instant popup notification automatically as soon as anyone publishes one.
            </p>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {matchingRouteRides.slice(0, 3).map((ride) => (
                <Link
                  key={ride.trip_id}
                  href="/planner?tab=matches"
                  className="group block rounded-2xl border border-border/80 bg-secondary/35 p-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--lime)]/70 hover:bg-secondary/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">
                      {ride.publisher_name}
                    </span>
                    <Badge className="rounded-full bg-[var(--lime)]/15 text-[10px] font-bold lime-accent-text">
                      {ride.role === "driver" ? "Seat offered" : "Looking"}
                    </Badge>
                  </div>
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {ride.route_key} ·{" "}
                    {ride.ride_date ? `${formatDateLabel(ride.ride_date)} · ` : ""}
                    {formatClock(ride.departure_time)}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </GlassCard>
      </RevealOnScroll>

      {/* Recent Matches */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg uppercase tracking-tight">
            Recent matches
          </h2>
          <Button
            variant="ghost"
            size="sm"
            asChild
            className="rounded-full transition-all duration-200 hover:-translate-y-0.5 hover:bg-[var(--lime)]/15"
          >
            <Link href="/planner?tab=matches">
              View all <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </div>
        {recent_matches.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No matches yet"
            description="Check Commute Hub to find riders."
            action={
              <Button asChild size="sm" className="rounded-full">
                <Link href="/planner?tab=matches">Find matches</Link>
              </Button>
            }
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {recent_matches.map((match) => (
              <MatchCard key={match.user_id} match={match} />
            ))}
          </div>
        )}
      </div>

      {/* Today's Active Rides (Grouped by Route) */}
      <RevealOnScroll delayMs={120}>
        <TodayActiveRides
          origin={user?.home_area}
          destination={user?.college}
          onRequested={load}
        />
      </RevealOnScroll>
    </div>
  );
}

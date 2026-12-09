"use client";

import {
  ArrowUpRight,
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
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { RevealOnScroll } from "@/components/ui/reveal-on-scroll";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { formatClock, inr } from "@/lib/format";
import type { DashboardResponse } from "@/lib/types";

export default function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const dash = await api.get<DashboardResponse>("/api/dashboard");
      setData(dash);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }, []);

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
          />
        </RevealOnScroll>
      </div>

      {/* Recent Matches */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg uppercase tracking-tight">
            Recent matches
          </h2>
          <Button variant="ghost" size="sm" asChild className="rounded-full">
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
    </div>
  );
}

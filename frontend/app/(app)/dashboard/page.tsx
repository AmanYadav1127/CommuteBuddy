"use client";

import {
  ArrowUpRight,
  Clock,
  IndianRupee,
  Leaf,
  Loader2,
  MapPin,
  RefreshCw,
  Route,
  Timer,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useAuth } from "@/components/auth-provider";
import { DataBadge } from "@/components/data-badge";
import { EmptyState } from "@/components/empty-state";
import { HowAiWorks } from "@/components/how-ai-works";
import { MatchCard } from "@/components/match-card";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { RevealOnScroll } from "@/components/ui/reveal-on-scroll";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { formatClock, inr } from "@/lib/format";
import type { DashboardResponse, ModelMetrics } from "@/lib/types";

const CHART_TOOLTIP = {
  backgroundColor: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: "14px",
  fontSize: "12px",
  color: "var(--popover-foreground)",
};

const COST_LABELS: Record<string, { label: string; color: string }> = {
  bus: { label: "BMTC Bus", color: "#34d399" },
  metro: { label: "Metro", color: "#38bdf8" },
  auto: { label: "Auto", color: "#fbbf24" },
  bike: { label: "Bike", color: "#a78bfa" },
  cab: { label: "Cab alone", color: "#fb7185" },
  carpool_share: { label: "Carpool (your share)", color: "#e8ff59" },
};

const COST_ORDER = ["bus", "metro", "bike", "auto", "carpool_share", "cab"];

export default function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [metrics, setMetrics] = useState<ModelMetrics | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dash, info] = await Promise.all([
        api.get<DashboardResponse>("/api/dashboard"),
        api.get<{ metrics: ModelMetrics }>("/api/ml/model-info").catch(() => null),
      ]);
      setData(dash);
      if (info?.metrics) setMetrics(info.metrics);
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
        <PageHeader
          eyebrow="Commute overview"
          title="Dashboard"
          description="Loading your corridor metrics and campus matches..."
        />
        <Skeleton className="mb-5 h-32 rounded-[24px]" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-[24px]" />
          ))}
        </div>
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <Skeleton className="h-80 rounded-[24px]" />
          <Skeleton className="h-80 rounded-[24px]" />
        </div>
      </>
    );
  }

  if (error || !data) {
    return (
      <>
        <PageHeader
          eyebrow="Commute overview"
          title="Dashboard"
          description="Your daily Bengaluru campus commute at a glance."
        />
        <EmptyState
          icon={RefreshCw}
          title="Could not load your dashboard"
          description={error ?? "Something went wrong while fetching your commute summary."}
          action={
            <Button onClick={load} className="rounded-full">
              <RefreshCw className="size-4" aria-hidden="true" /> Retry
            </Button>
          }
        />
      </>
    );
  }

  const { summary, recent_matches, peak_hours } = data;
  const firstName = user?.name?.split(" ")[0] || "Student";
  const campusLabel =
    summary.college_short_name || user?.college_short_name || summary.college_name || "Campus";

  const costEntries = Object.entries(summary.monthly_cost_by_mode).sort(
    ([a], [b]) =>
      (COST_ORDER.indexOf(a) === -1 ? 99 : COST_ORDER.indexOf(a)) -
      (COST_ORDER.indexOf(b) === -1 ? 99 : COST_ORDER.indexOf(b))
  );

  const costData = costEntries.map(([key, cost]) => ({
    key,
    mode: COST_LABELS[key]?.label ?? key,
    cost,
    color: COST_LABELS[key]?.color ?? "#5eead4",
  }));

  const bestSavingsHighlight = summary.money_saved_by_carpool >= 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`${campusLabel} · 22 working days`}
        title="Dashboard"
        description={`Live summary for ${user?.home_area ?? "home"} → ${campusLabel} with road distance & ML timing.`}
      >
        <div className="flex flex-wrap gap-2">
          <DataBadge
            kind={summary.distance_source === "osrm" ? "Real data" : "Assumed"}
            label={summary.distance_source === "osrm" ? "OSRM distance" : "Haversine×1.3"}
          />
          <DataBadge kind="Estimate" label="Fares" />
          <DataBadge
            kind={summary.hourly_profile_source}
            label={`Hourly (${summary.hourly_profile_source})`}
          />
        </div>
      </PageHeader>

      {/* Hero Strip */}
      <RevealOnScroll>
        <GlassCard highlighted className="p-6">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
            <div className="space-y-2">
              <p className="eyebrow">Welcome back</p>
              <h2 className="font-display text-xl uppercase tracking-tight sm:text-2xl">
                Hey {firstName}, ready for campus?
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
                className="rounded-full bg-[var(--lime)] px-5 font-bold text-[#0e1311] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]"
              >
                <Link href="/planner">
                  <Route className="size-4" aria-hidden="true" />
                  Plan a route
                </Link>
              </Button>
              <Button variant="outline" asChild className="rounded-full px-5">
                <Link href="/log-commute">
                  Log commute ({summary.logged_commutes_count})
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
            title="Money saved by carpooling"
            value={inr(summary.money_saved_by_carpool)}
            numericValue={summary.money_saved_by_carpool}
            prefix="₹"
            subtitle="vs taking a cab alone"
            icon={IndianRupee}
            highlighted={bestSavingsHighlight}
            sparkline={[40, 48, 52, 61, 68, 74, 86]}
          />
        </RevealOnScroll>
        <RevealOnScroll delayMs={90}>
          <StatCard
            title="Time saved per day"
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
            subtitle="per month (approx.)"
            icon={Leaf}
            sparkline={[25, 32, 41, 45, 58, 66, 75]}
          />
        </RevealOnScroll>
        <RevealOnScroll delayMs={190}>
          <StatCard
            title="Carpool matches"
            value={String(summary.total_matches)}
            numericValue={summary.total_matches}
            subtitle={`${summary.pending_requests} pending request(s)`}
            icon={Users}
            sparkline={[20, 35, 30, 50, 48, 60, Math.max(summary.total_matches * 10, 20)]}
          />
        </RevealOnScroll>
      </div>

      {/* Charts */}
      <div className="grid gap-5 lg:grid-cols-2">
        <RevealOnScroll delayMs={60}>
          <GlassCard>
            <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="eyebrow">Cost comparison</p>
                <h3 className="font-display mt-1 text-lg uppercase tracking-tight">
                  Monthly cost by mode
                </h3>
                <p className="text-xs text-muted-foreground">
                  Placeholder estimate × 2 trips × 22 working days (Carpool share next to Cab alone)
                </p>
              </div>
              <DataBadge kind="Estimate" label="Placeholder estimate" />
            </div>

            <div className="h-68 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={costData} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="mode"
                    tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    interval={0}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `₹${v}`}
                  />
                  <Tooltip
                    contentStyle={CHART_TOOLTIP}
                    cursor={{ fill: "rgba(232, 255, 89, 0.08)" }}
                    formatter={(value) => [inr(Number(value)), "Monthly estimate"]}
                  />
                  <Legend
                    formatter={() => "Monthly cost (₹) — Placeholder estimate"}
                    wrapperStyle={{ fontSize: "11px", color: "var(--muted-foreground)" }}
                  />
                  <Bar dataKey="cost" name="Monthly cost" radius={[8, 8, 0, 0]}>
                    {costData.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </GlassCard>
        </RevealOnScroll>

        <RevealOnScroll delayMs={120}>
          <GlassCard>
            <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="eyebrow">Hourly congestion profile</p>
                <h3 className="font-display mt-1 text-lg uppercase tracking-tight">
                  Peak-hours curve
                </h3>
                <p className="text-xs text-muted-foreground">
                  Amber = peak hours · Lime = off-peak ({summary.hourly_profile_source} hourly profile)
                </p>
              </div>
              <DataBadge kind={summary.hourly_profile_source} />
            </div>

            <div className="h-68 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={peak_hours.filter((h) => h.hour >= 6 && h.hour <= 21)}
                  margin={{ top: 10, right: 8, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    interval={1}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    unit="m"
                  />
                  <Tooltip
                    contentStyle={CHART_TOOLTIP}
                    cursor={{ fill: "rgba(232, 255, 89, 0.08)" }}
                    formatter={(value) => [`${value} min`, "Relative 30m trip"]}
                  />
                  <Legend
                    formatter={() => "Relative travel time (min)"}
                    wrapperStyle={{ fontSize: "11px", color: "var(--muted-foreground)" }}
                  />
                  <Bar dataKey="avg_minutes" name="Avg minutes" radius={[6, 6, 0, 0]}>
                    {peak_hours
                      .filter((h) => h.hour >= 6 && h.hour <= 21)
                      .map((entry) => (
                        <Cell
                          key={entry.hour}
                          fill={entry.is_peak ? "#f59e0b" : "#e8ff59"}
                        />
                      ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </GlassCard>
        </RevealOnScroll>
      </div>

      {/* Matches + Peak windows */}
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <p className="eyebrow">Campus matches</p>
              <h2 className="font-display text-lg uppercase tracking-tight">
                Recent matches
              </h2>
            </div>
            <Button variant="ghost" size="sm" asChild className="rounded-full">
              <Link href="/matches">
                View all <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
          {recent_matches.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No matches yet"
              description="Update your trip pickup/drop or departure time on the Matches page."
              action={
                <Button asChild size="sm" className="rounded-full">
                  <Link href="/matches">Find matches</Link>
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {recent_matches.map((match) => (
                <MatchCard key={match.user_id} match={match} />
              ))}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <GlassCard>
            <div className="mb-3 flex items-center gap-2">
              <Clock className="size-4 lime-accent-text" aria-hidden="true" />
              <h3 className="font-display text-sm uppercase tracking-tight">
                Peak windows
              </h3>
            </div>
            <div className="space-y-2 text-sm">
              {peak_hours.filter((h) => h.is_peak).length === 0 ? (
                <p className="text-muted-foreground">No peaks detected.</p>
              ) : (
                peak_hours
                  .filter((h) => h.is_peak)
                  .map((h) => (
                    <div
                      key={h.hour}
                      className="flex items-center justify-between rounded-2xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2"
                    >
                      <span className="font-medium">{h.label}</span>
                      <Badge variant="secondary" className="rounded-full tabular-nums">
                        {h.avg_multiplier}×
                      </Badge>
                    </div>
                  ))
              )}
              <p className="pt-2 text-xs text-muted-foreground">
                Best departure today:{" "}
                <span className="font-semibold lime-accent-text tabular-nums">
                  {formatClock(summary.best_departure)}
                </span>{" "}
                (usual {formatClock(summary.usual_departure)})
              </p>
            </div>
          </GlassCard>

          <HowAiWorks metrics={metrics} />
        </div>
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3 animate-spin" aria-hidden="true" /> Refreshing...
        </div>
      )}
    </div>
  );
}

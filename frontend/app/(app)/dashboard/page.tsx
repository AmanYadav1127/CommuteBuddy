"use client";

import {
  ArrowUpRight,
  Clock,
  IndianRupee,
  Leaf,
  Loader2,
  RefreshCw,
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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { formatClock, inr, MODE_META } from "@/lib/format";
import type { DashboardResponse, ModelMetrics } from "@/lib/types";

const CHART_TOOLTIP = {
  backgroundColor: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: "8px",
  fontSize: "12px",
  color: "var(--popover-foreground)",
};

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
        <PageHeader title="Dashboard" description="Loading your commute summary..." />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-80 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
      </>
    );
  }

  if (error || !data) {
    return (
      <>
        <PageHeader title="Dashboard" />
        <EmptyState
          icon={RefreshCw}
          title="Could not load your dashboard"
          description={error ?? "Something went wrong."}
          action={
            <Button onClick={load}>
              <RefreshCw className="size-4" /> Retry
            </Button>
          }
        />
      </>
    );
  }

  const { summary, recent_matches, peak_hours } = data;

  const costData = Object.entries(summary.monthly_cost_by_mode).map(
    ([mode, cost]) => ({
      mode: MODE_META[mode]?.label ?? mode,
      cost,
    })
  );

  const modeColors: Record<string, string> = {
    bus: "#10b981",
    metro: "#8b5cf6",
    auto: "#f59e0b",
    cab: "#3b82f6",
    bike: "#14b8a6",
  };

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={`Your commute from ${user?.home_area ?? "home"} to ${user?.college ?? "Sir MVIT"}, summarised for 22 working days.`}
      >
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/log-commute">
              Log commute ({summary.logged_commutes_count})
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/planner">
              Plan a route <ArrowUpRight className="size-4" />
            </Link>
          </Button>
        </div>
      </PageHeader>

      <div className="mb-4 flex flex-wrap gap-2">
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Money saved by carpooling"
          value={inr(summary.money_saved_by_carpool)}
          subtitle="vs taking a cab alone"
          icon={IndianRupee}
          tone="green"
        />
        <StatCard
          title="Time saved per day"
          value={`${summary.time_saved_min} min`}
          subtitle={`Leave at ${formatClock(summary.best_departure)}`}
          icon={Timer}
          tone="blue"
        />
        <StatCard
          title="CO₂ avoided"
          value={`${summary.co2_saved_kg} kg`}
          subtitle="per month (approx.)"
          icon={Leaf}
          tone="teal"
        />
        <StatCard
          title="Carpool matches"
          value={String(summary.total_matches)}
          subtitle={`${summary.pending_requests} pending request(s)`}
          icon={Users}
          tone="amber"
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {/* Monthly cost by mode */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Monthly cost by mode</CardTitle>
            <CardDescription>
              Placeholder estimate × 2 trips × 22 working days
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={costData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="mode"
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `₹${v}`}
                  />
                  <Tooltip
                    contentStyle={CHART_TOOLTIP}
                    cursor={{ fill: "rgba(148, 163, 184, 0.15)" }}
                    formatter={(value) => [inr(Number(value)), "Monthly"]}
                  />
                  <Bar dataKey="cost" radius={[6, 6, 0, 0]}>
                    {costData.map((entry) => (
                      <Cell
                        key={entry.mode}
                        fill={
                          modeColors[
                            Object.keys(MODE_META).find(
                              (k) => MODE_META[k].label === entry.mode
                            ) ?? "cab"
                          ] ?? "#14b8a6"
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        {/* Peak hours */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Peak-hours curve</CardTitle>
            <CardDescription>
              Amber bars are peak hours ({summary.hourly_profile_source} hourly profile)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={peak_hours.filter((h) => h.hour >= 6 && h.hour <= 21)}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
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
                    cursor={{ fill: "rgba(148, 163, 184, 0.15)" }}
                    formatter={(value) => [`${value} min`, "Relative 30m trip"]}
                  />
                  <Bar dataKey="avg_minutes" radius={[4, 4, 0, 0]}>
                    {peak_hours
                      .filter((h) => h.hour >= 6 && h.hour <= 21)
                      .map((entry) => (
                        <Cell
                          key={entry.hour}
                          fill={entry.is_peak ? "#f59e0b" : "#14b8a6"}
                        />
                      ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold">Recent matches</h2>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/matches">
                View all <ArrowUpRight className="size-3.5" />
              </Link>
            </Button>
          </div>
          {recent_matches.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No matches yet"
              description="Update your trip pickup/drop or departure time on the Matches page."
              action={
                <Button asChild size="sm">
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
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Clock className="size-4 text-teal-600" /> Peak windows
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {peak_hours.filter((h) => h.is_peak).length === 0 ? (
                <p className="text-muted-foreground">No peaks detected.</p>
              ) : (
                peak_hours
                  .filter((h) => h.is_peak)
                  .map((h) => (
                    <div
                      key={h.hour}
                      className="flex items-center justify-between rounded-lg bg-amber-500/10 px-3 py-2"
                    >
                      <span className="font-medium">{h.label}</span>
                      <Badge variant="secondary">{h.avg_multiplier}×</Badge>
                    </div>
                  ))
              )}
              <p className="pt-1 text-xs text-muted-foreground">
                Best departure today:{" "}
                <span className="font-semibold text-teal-600 dark:text-teal-300">
                  {formatClock(summary.best_departure)}
                </span>{" "}
                (usual {formatClock(summary.usual_departure)})
              </p>
            </CardContent>
          </Card>

          <HowAiWorks metrics={metrics} />
        </div>
      </div>

      {loading && (
        <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3 animate-spin" /> Refreshing...
        </div>
      )}
    </>
  );
}

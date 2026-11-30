"use client";

import {
  AlertTriangle,
  ArrowDownRight,
  Brain,
  Clock,
  CloudRain,
  Loader2,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useAuth } from "@/components/auth-provider";
import { DataBadge } from "@/components/data-badge";
import { EmptyState } from "@/components/empty-state";
import { HowAiWorks } from "@/components/how-ai-works";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { formatClock } from "@/lib/format";
import type {
  Area,
  BestTimeResponse,
  PeakHoursResponse,
} from "@/lib/types";

const CHART_TOOLTIP = {
  backgroundColor: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: "8px",
  fontSize: "12px",
  color: "var(--popover-foreground)",
};

export default function BestTimePage() {
  const { user } = useAuth();
  const [areas, setAreas] = useState<Area[]>([]);
  const [form, setForm] = useState({
    origin_area: "",
    destination_area: "Sir MVIT Campus (Nellukunte)",
    usual_departure: "08:15",
    rain: false,
  });
  const [data, setData] = useState<BestTimeResponse | null>(null);
  const [peaks, setPeaks] = useState<PeakHoursResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoRan = useRef(false);

  useEffect(() => {
    api.get<Area[]>("/api/areas").then(setAreas).catch(() => undefined);
    api.get<PeakHoursResponse>("/api/ml/peak-hours").then(setPeaks).catch(() => undefined);
  }, []);

  const predict = useCallback(
    async (payload: {
      origin_area: string;
      destination_area: string;
      usual_departure: string;
      rain: boolean;
    }) => {
      if (!payload.origin_area) {
        toast.error("Choose an origin area first");
        return;
      }
      setLoading(true);
      setError(null);
      try {
        setData(await api.post<BestTimeResponse>("/api/ml/best-time", payload));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Prediction failed");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (user && !autoRan.current) {
      autoRan.current = true;
      const initial = {
        origin_area: user.home_area,
        destination_area: "Sir MVIT Campus (Nellukunte)",
        usual_departure: user.usual_departure,
        rain: false,
      };
      setForm(initial);
      predict(initial);
    }
  }, [user, predict]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    predict(form);
  }

  return (
    <>
      <PageHeader
        title="Best Time to Leave"
        description="Predicts every 15-minute slot from 6:00–11:00 AM and 4:00–9:00 PM using the Kaggle daily area-severity model × hourly multiplier."
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/model-report">Model Report</Link>
        </Button>
      </PageHeader>

      <Card>
        <CardContent className="p-4">
          <form
            onSubmit={submit}
            className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5"
          >
            <div className="space-y-1.5">
              <Label>Origin area</Label>
              <Select
                value={form.origin_area}
                onValueChange={(v) => setForm((f) => ({ ...f, origin_area: v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Choose origin" />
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
              <Label>Destination area</Label>
              <Select
                value={form.destination_area}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, destination_area: v }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Choose destination" />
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
              <Label htmlFor="usual">Usual departure</Label>
              <Input
                id="usual"
                type="time"
                value={form.usual_departure}
                onChange={(e) =>
                  setForm((f) => ({ ...f, usual_departure: e.target.value }))
                }
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
              <div className="flex items-center gap-2 text-sm">
                <CloudRain className="size-4 text-blue-500" />
                <span>Rainy day</span>
              </div>
              <Switch
                checked={form.rain}
                onCheckedChange={(v) => setForm((f) => ({ ...f, rain: v }))}
              />
            </div>
            <Button type="submit" disabled={loading}>
              {loading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Sparkles className="size-4" />
              )}
              Predict best time
            </Button>
          </form>
        </CardContent>
      </Card>

      {loading && (
        <div className="mt-4 space-y-4">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
      )}

      {!loading && error && (
        <div className="mt-4">
          <EmptyState
            icon={RefreshCw}
            title="Prediction failed"
            description={error}
            action={<Button onClick={() => predict(form)}>Retry</Button>}
          />
        </div>
      )}

      {!loading && !error && data && (
        <>
          <Card className="mt-4 border-teal-500/30 bg-gradient-to-br from-teal-500/10 to-blue-500/10">
            <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Recommendation
                </p>
                <p className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
                  Leave at {formatClock(data.best_time)} instead of{" "}
                  {formatClock(data.usual_departure)}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {data.explanation} Predicted: {data.best_minutes} min vs{" "}
                  {data.usual_minutes} min ({data.distance_km} km).
                </p>
              </div>
              <div className="flex items-center gap-3 rounded-xl bg-background/70 px-4 py-3">
                <ArrowDownRight className="size-7 text-emerald-600" />
                <div>
                  <p className="text-2xl font-bold text-emerald-600">
                    {data.savings_minutes} min
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    saved vs usual time
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="mt-4 flex flex-wrap gap-2">
            <Badge variant="secondary" className="gap-1">
              <Clock className="size-3" /> {data.origin_area} → {data.destination_area}
            </Badge>
            <Badge variant="secondary">
              {data.rain ? "Rainy day" : "Dry day"}
            </Badge>
            <Badge variant="secondary" className="gap-1">
              <TrendingUp className="size-3" /> Worst slot{" "}
              {formatClock(data.worst_time)}
            </Badge>
            <DataBadge kind="Real data" label="Area model (Kaggle)" />
            <DataBadge
              kind={data.data_sources.hourly_profile}
              label={`Hourly (${data.data_sources.hourly_profile_label})`}
            />
            <DataBadge
              kind={data.distance_source === "osrm" ? "Real data" : "Assumed"}
              label={data.distance_source === "osrm" ? "OSRM road" : "Haversine×1.3"}
            />
            {peaks?.peak_windows.map((window) => (
              <Badge
                key={window}
                variant="secondary"
                className="bg-amber-500/10 text-amber-700 dark:text-amber-300"
              >
                Peak {window}
              </Badge>
            ))}
          </div>

          {(data.origin_mapping.fallback || data.destination_mapping.fallback) && (
            <Card className="mt-3 border-amber-500/30 bg-amber-500/5">
              <CardContent className="flex items-start gap-2.5 p-3 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <div>
                  <span className="font-semibold">Estimated from nearby area: </span>
                  {data.origin_mapping.fallback && (
                    <span>
                      {data.origin_mapping.app_area} maps to Kaggle area{" "}
                      <strong>{data.origin_mapping.kaggle_area}</strong> (
                      {data.origin_mapping.fallback_distance_km} km away).{" "}
                    </span>
                  )}
                  {data.destination_mapping.fallback && (
                    <span>
                      {data.destination_mapping.app_area} maps to Kaggle area{" "}
                      <strong>{data.destination_mapping.kaggle_area}</strong> (
                      {data.destination_mapping.fallback_distance_km} km away).
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">
                  Predicted travel time (6–11 AM &amp; 4–9 PM, 15-min slots)
                </CardTitle>
                <CardDescription>
                  Lower is better. Dashed line marks the recommended slot in your window.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={data.slots}
                      margin={{ top: 12, right: 16, left: -8, bottom: 0 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="var(--border)"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="time"
                        tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                        axisLine={false}
                        tickLine={false}
                        interval={3}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                        axisLine={false}
                        tickLine={false}
                        unit="m"
                      />
                      <Tooltip
                        contentStyle={CHART_TOOLTIP}
                        formatter={(value) => [`${value} min`, "Predicted"]}
                        labelFormatter={(label) => `Leave at ${label}`}
                      />
                      <ReferenceLine
                        x={data.best_time}
                        stroke="#0d9488"
                        strokeDasharray="4 4"
                        label={{
                          value: "Best",
                          position: "insideTopRight",
                          fontSize: 11,
                          fill: "#0d9488",
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="predicted_minutes"
                        stroke="#0d9488"
                        strokeWidth={2.5}
                        dot={{ r: 2, fill: "#0d9488" }}
                        activeDot={{ r: 5 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            <div className="space-y-4">
              <HowAiWorks metrics={data.model_metrics} />
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Brain className="size-4 text-teal-600" /> Assumptions &amp; inputs
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-1.5 text-xs text-muted-foreground">
                  <p>
                    • Severity: <strong>{data.severity}×</strong> (predicted daily
                    avg speed {data.predicted_speed_kmph} km/h vs 50 km/h free-flow)
                  </p>
                  {data.assumptions.map((a) => (
                    <p key={a}>• {a}</p>
                  ))}
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </>
  );
}

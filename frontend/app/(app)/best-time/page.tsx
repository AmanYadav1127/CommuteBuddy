"use client";

import {
  AlertTriangle,
  ArrowDownRight,
  Brain,
  CheckCircle2,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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

interface SanityCheckRow {
  origin: string;
  destination: string;
  time: string;
  google_maps_minutes: number;
  predicted_minutes: number;
  abs_error: number;
}

interface SanityCheckResponse {
  enabled: boolean;
  csv_found?: boolean;
  mae_minutes?: number;
  rows: SanityCheckRow[];
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export default function BestTimePage() {
  const { user } = useAuth();
  const [areas, setAreas] = useState<Area[]>([]);
  const [form, setForm] = useState({
    origin_area: "",
    destination_area: "",
    date: todayIso(),
    usual_departure: "08:15",
    rain: false,
  });
  const [windowTab, setWindowTab] = useState<"morning" | "evening">("morning");
  const [data, setData] = useState<BestTimeResponse | null>(null);
  const [peaks, setPeaks] = useState<PeakHoursResponse | null>(null);
  const [sanity, setSanity] = useState<SanityCheckResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoRan = useRef(false);

  useEffect(() => {
    api.get<Area[]>("/api/areas").then(setAreas).catch(() => undefined);
    api.get<PeakHoursResponse>("/api/ml/peak-hours").then(setPeaks).catch(() => undefined);
    api.get<SanityCheckResponse>("/api/ml/sanity-check").then(setSanity).catch(() => undefined);
  }, []);

  const predict = useCallback(
    async (payload: {
      origin_area: string;
      destination_area: string;
      date: string;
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
        const res = await api.post<BestTimeResponse>("/api/ml/best-time", payload);
        setData(res);
        const usualHour = Number(payload.usual_departure.split(":")[0] ?? 8);
        setWindowTab(usualHour < 12 ? "morning" : "evening");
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
        destination_area: user.college,
        date: todayIso(),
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

  const morningSlots = data?.slots.filter((s) => s.minute <= 11 * 60) ?? [];
  const eveningSlots = data?.slots.filter((s) => s.minute >= 16 * 60) ?? [];
  const activeSlots = windowTab === "morning" ? morningSlots : eveningSlots;
  const activeBest = activeSlots.find((s) => s.is_best) ??
    (activeSlots.length ? activeSlots.reduce((a, b) => (a.predicted_minutes <= b.predicted_minutes ? a : b)) : undefined);
  const activeUsual = activeSlots.find((s) => s.is_usual);

  return (
    <>
      <PageHeader
        title="Best Time to Leave"
        description="Predicts every 15-minute slot from 6:00–11:00 AM and 4:00–9:00 PM using free-flow time × Kaggle area severity × direction-aware hourly multiplier."
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/model-report">Model Report</Link>
        </Button>
      </PageHeader>

      <Card>
        <CardContent className="p-4">
          <form
            onSubmit={submit}
            className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-6"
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
                  {user && (
                    <SelectItem value={user.college}>
                      {user.college} ({user.college_short_name || "Campus"})
                    </SelectItem>
                  )}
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
                  {user && (
                    <SelectItem value={user.college}>
                      {user.college} ({user.college_short_name || "Campus"})
                    </SelectItem>
                  )}
                  {areas.map((area) => (
                    <SelectItem key={area.id} value={area.name}>
                      {area.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="trip-date">Date (weekday/weekend)</Label>
              <Input
                id="trip-date"
                type="date"
                value={form.date}
                onChange={(e) => {
                  const next = { ...form, date: e.target.value };
                  setForm(next);
                  if (next.origin_area) predict(next);
                }}
              />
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
                onCheckedChange={(v) => {
                  const next = { ...form, rain: v };
                  setForm(next);
                  if (next.origin_area) predict(next);
                }}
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

      {!loading && !error && !data && (
        <div className="mt-4">
          <EmptyState
            icon={Clock}
            title="Pick a route to predict"
            description="Choose your origin, destination, date and departure time."
          />
        </div>
      )}

      {!loading && !error && data && (
        <>
          <Card className="mt-4 border-teal-500/30 bg-gradient-to-br from-teal-500/10 to-blue-500/10">
            <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Recommendation ({data.direction.replace("_", " ")})
                </p>
                <p className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
                  {data.savings_minutes > 0
                    ? `Leave at ${formatClock(data.best_time)} instead of ${formatClock(
                        data.usual_departure
                      )}`
                    : `${formatClock(data.usual_departure)} is already the best slot`}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {data.explanation} Predicted: {data.best_minutes} min vs{" "}
                  {data.usual_minutes} min ({data.distance_km} km, free-flow{" "}
                  {data.free_flow_minutes} min).
                </p>
              </div>
              <div className="flex items-center gap-3 rounded-xl bg-background/70 px-4 py-3">
                {data.savings_minutes > 0 ? (
                  <ArrowDownRight className="size-7 text-emerald-600" />
                ) : (
                  <CheckCircle2 className="size-7 text-teal-600" />
                )}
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

          {/* Data source note & badges */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="gap-1">
              <Clock className="size-3" /> {data.origin_area} → {data.destination_area}
            </Badge>
            <Badge variant="secondary">
              {data.weekday >= 5 ? "Weekend" : "Weekday"} · {data.rain ? "Rainy" : "Dry"}
            </Badge>
            <Badge variant="secondary" className="gap-1">
              <TrendingUp className="size-3" /> Worst slot {formatClock(data.worst_time)}
            </Badge>
            <DataBadge kind="Real data" label="Area model: real Kaggle data" />
            <DataBadge
              kind={data.data_sources.hourly_profile}
              label={`Hourly pattern: ${data.data_sources.hourly_profile_label}`}
            />
            <DataBadge
              kind={data.distance_source === "osrm" ? "Real data" : "Assumed"}
              label={data.distance_source === "osrm" ? "Distance: OSRM" : "Distance: Haversine×1.3"}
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
              <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="text-base">
                    Predicted travel time (15-min slots)
                  </CardTitle>
                  <CardDescription>
                    Teal dashed = best slot · Amber dashed = your usual departure
                  </CardDescription>
                </div>
                <Tabs
                  value={windowTab}
                  onValueChange={(v) => setWindowTab(v as "morning" | "evening")}
                >
                  <TabsList>
                    <TabsTrigger value="morning">Morning (6–11 AM)</TabsTrigger>
                    <TabsTrigger value="evening">Evening (4–9 PM)</TabsTrigger>
                  </TabsList>
                </Tabs>
              </CardHeader>
              <CardContent>
                <div className="h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={activeSlots}
                      margin={{ top: 14, right: 16, left: -8, bottom: 0 }}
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
                        interval={1}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                        axisLine={false}
                        tickLine={false}
                        unit="m"
                        domain={["auto", "auto"]}
                      />
                      <Tooltip
                        contentStyle={CHART_TOOLTIP}
                        formatter={(value, _name, props) => [
                          `${value} min (${props?.payload?.hourly_multiplier ?? 1}× hourly, ${props?.payload?.severity ?? 1}× sev)`,
                          "Predicted",
                        ]}
                        labelFormatter={(label) => `Leave at ${label}`}
                      />
                      {activeBest && (
                        <ReferenceLine
                          x={activeBest.time}
                          stroke="#0d9488"
                          strokeDasharray="4 4"
                          label={{
                            value: `Best (${activeBest.time})`,
                            position: "insideTopRight",
                            fontSize: 11,
                            fill: "#0d9488",
                          }}
                        />
                      )}
                      {activeUsual && activeUsual.time !== activeBest?.time && (
                        <ReferenceLine
                          x={activeUsual.time}
                          stroke="#f59e0b"
                          strokeDasharray="3 3"
                          label={{
                            value: `Usual (${activeUsual.time})`,
                            position: "insideTopLeft",
                            fontSize: 11,
                            fill: "#d97706",
                          }}
                        />
                      )}
                      <Line
                        type="monotone"
                        dataKey="predicted_minutes"
                        stroke="#0d9488"
                        strokeWidth={2.5}
                        dot={{ r: 2.5, fill: "#0d9488" }}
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
                    <Brain className="size-4 text-teal-600" /> Formula &amp; assumptions
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-1.5 text-xs text-muted-foreground">
                  <p>
                    • Formula: <code>free_flow ({data.free_flow_minutes}m) × severity ({data.severity}) × hourly_mult</code>
                  </p>
                  {data.assumptions.map((a) => (
                    <p key={a}>• {a}</p>
                  ))}
                </CardContent>
              </Card>
            </div>
          </div>

          {/* Dev-mode Sanity Check panel */}
          {sanity?.enabled && sanity.csv_found && sanity.rows.length > 0 && (
            <Card className="mt-4">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">
                  Dev Sanity Check vs Google Maps (<code>validation_template.csv</code>)
                </CardTitle>
                <CardDescription>
                  Predicted travel minutes vs reference Google Maps times · MAE:{" "}
                  <strong>{sanity.mae_minutes} min</strong>
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Origin → Destination</TableHead>
                      <TableHead>Time</TableHead>
                      <TableHead className="text-right">Google Maps</TableHead>
                      <TableHead className="text-right">Predicted</TableHead>
                      <TableHead className="text-right">|Error|</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sanity.rows.map((row, idx) => (
                      <TableRow key={idx}>
                        <TableCell className="text-xs font-medium">
                          {row.origin} → {row.destination}
                        </TableCell>
                        <TableCell className="text-xs">{formatClock(row.time)}</TableCell>
                        <TableCell className="text-right text-xs">
                          {row.google_maps_minutes} min
                        </TableCell>
                        <TableCell className="text-right text-xs font-semibold">
                          {row.predicted_minutes} min
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground">
                          {row.abs_error} min
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </>
  );
}

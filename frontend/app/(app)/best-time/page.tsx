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
import { GlassCard } from "@/components/ui/glass-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RevealOnScroll } from "@/components/ui/reveal-on-scroll";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { SplitFlap } from "@/components/ui/split-flap";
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
  borderRadius: "14px",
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
  const activeBest =
    activeSlots.find((s) => s.is_best) ??
    (activeSlots.length
      ? activeSlots.reduce((a, b) =>
          a.predicted_minutes <= b.predicted_minutes ? a : b
        )
      : undefined);
  const activeUsual = activeSlots.find((s) => s.is_usual);

  const boardTop = data ? `LEAVE ${data.best_time}` : "LEAVE --:--";
  const boardBottom = data
    ? data.savings_minutes > 0
      ? `SAVE ${data.savings_minutes} MIN`
      : `ALREADY BEST`
    : "CHECKING";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="ML departure engine"
        title="Best Time to Leave"
        description="15-minute slots (6–11 AM & 4–9 PM) using free-flow time × Kaggle area severity × direction-aware hourly multiplier."
      />

      {/* Query Bar */}
      <GlassCard>
        <form
          onSubmit={submit}
          className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          <div className="min-w-0 space-y-1.5">
            <Label>Origin area</Label>
            <Select
              value={form.origin_area}
              onValueChange={(v) => setForm((f) => ({ ...f, origin_area: v }))}
            >
              <SelectTrigger className="h-10 w-full rounded-xl">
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
          <div className="min-w-0 space-y-1.5">
            <Label>Destination area</Label>
            <Select
              value={form.destination_area}
              onValueChange={(v) =>
                setForm((f) => ({ ...f, destination_area: v }))
              }
            >
              <SelectTrigger className="h-10 w-full rounded-xl">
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
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="trip-date">Date</Label>
            <Input
              id="trip-date"
              type="date"
              className="h-10 w-full rounded-xl"
              value={form.date}
              onChange={(e) => {
                const next = { ...form, date: e.target.value };
                setForm(next);
                if (next.origin_area) predict(next);
              }}
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="usual">Usual departure</Label>
            <Input
              id="usual"
              type="time"
              className="h-10 w-full rounded-xl"
              value={form.usual_departure}
              onChange={(e) =>
                setForm((f) => ({ ...f, usual_departure: e.target.value }))
              }
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label>Weather condition</Label>
            <div className="flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-border bg-background/60 px-3">
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <CloudRain className="size-4 shrink-0 text-sky-400" aria-hidden="true" />
                <span className="truncate">Rainy day</span>
              </div>
              <Switch
                aria-label="Toggle rainy day prediction"
                checked={form.rain}
                onCheckedChange={(v) => {
                  const next = { ...form, rain: v };
                  setForm(next);
                  if (next.origin_area) predict(next);
                }}
              />
            </div>
          </div>
          <div className="min-w-0 flex items-end">
            <Button
              type="submit"
              disabled={loading}
              className="h-10 w-full rounded-full bg-[var(--lime)] font-bold text-[#0e1311] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]"
            >
              {loading ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="size-4" aria-hidden="true" />
              )}
              Predict best time
            </Button>
          </div>
        </form>
      </GlassCard>

      {loading && (
        <div className="space-y-4">
          <Skeleton className="h-44 rounded-[24px]" />
          <Skeleton className="h-84 rounded-[24px]" />
        </div>
      )}

      {!loading && error && (
        <EmptyState
          icon={RefreshCw}
          title="Prediction failed"
          description={error}
          action={
            <Button onClick={() => predict(form)} className="rounded-full">
              Retry
            </Button>
          }
        />
      )}

      {!loading && !error && !data && (
        <EmptyState
          icon={Clock}
          title="Pick a route to predict"
          description="Choose your origin, destination, date and departure time."
        />
      )}

      {!loading && !error && data && (
        <div className="space-y-5">
          {/* SplitFlap Recommendation Hero */}
          <RevealOnScroll>
            <GlassCard highlighted>
              <div className="grid grid-cols-1 items-center gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
                <div className="min-w-0 space-y-2.5">
                  <p className="eyebrow">
                    Recommendation · {data.direction.replace("_", " ")}
                  </p>
                  <h2 className="font-display text-2xl uppercase tracking-tight sm:text-3xl">
                    {data.savings_minutes > 0
                      ? `Leave at ${formatClock(data.best_time)} instead of ${formatClock(
                          data.usual_departure
                        )}`
                      : `${formatClock(data.usual_departure)} is already the best slot`}
                  </h2>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {data.explanation} Predicted:{" "}
                    <strong className="text-foreground tabular-nums">
                      {data.best_minutes} min
                    </strong>{" "}
                    vs{" "}
                    <strong className="text-foreground tabular-nums">
                      {data.usual_minutes} min
                    </strong>{" "}
                    ({data.distance_km} km, free-flow {data.free_flow_minutes} min).
                  </p>

                  <div className="flex items-center gap-3 pt-1">
                    {data.savings_minutes > 0 ? (
                      <ArrowDownRight
                        className="size-6 lime-accent-text"
                        aria-hidden="true"
                      />
                    ) : (
                      <CheckCircle2
                        className="size-6 lime-accent-text"
                        aria-hidden="true"
                      />
                    )}
                    <span className="font-display text-xl lime-accent-text tabular-nums">
                      {data.savings_minutes} min saved vs usual
                    </span>
                  </div>
                </div>

                <div className="min-w-0 overflow-x-auto pb-1">
                  <SplitFlap
                    compact
                    lines={[boardTop, boardBottom]}
                    label={`BEST DEPARTURE · ${data.rain ? "RAIN" : "DRY"}`}
                    badge={`${data.best_minutes} MIN TRIP`}
                  />
                </div>
              </div>
            </GlassCard>
          </RevealOnScroll>

          {/* Data source note & badges */}
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="gap-1 rounded-full">
              <Clock className="size-3" aria-hidden="true" /> {data.origin_area} →{" "}
              {data.destination_area}
            </Badge>
            <Badge variant="secondary" className="rounded-full">
              {data.weekday >= 5 ? "Weekend" : "Weekday"} ·{" "}
              {data.rain ? "Rainy" : "Dry"}
            </Badge>
            <Badge variant="secondary" className="gap-1 rounded-full">
              <TrendingUp className="size-3" aria-hidden="true" /> Worst slot{" "}
              {formatClock(data.worst_time)}
            </Badge>
            <DataBadge kind="Real data" label="Area model: real Kaggle data" />
            <DataBadge
              kind={data.data_sources.hourly_profile}
              label={`Hourly pattern: ${data.data_sources.hourly_profile_label}`}
            />
            <DataBadge
              kind={data.distance_source === "osrm" ? "Real data" : "Assumed"}
              label={
                data.distance_source === "osrm"
                  ? "Distance: OSRM"
                  : "Distance: Haversine×1.3"
              }
            />
            {peaks?.peak_windows.map((window) => (
              <Badge
                key={window}
                variant="secondary"
                className="rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300"
              >
                Peak {window}
              </Badge>
            ))}
          </div>

          {(data.origin_mapping.fallback || data.destination_mapping.fallback) && (
            <GlassCard className="border-amber-500/35 bg-amber-500/5 p-4">
              <div className="flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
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
              </div>
            </GlassCard>
          )}

          {/* Chart & Model details */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <GlassCard className="min-w-0 xl:col-span-2">
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="eyebrow">15-minute slot curve</p>
                  <h3 className="font-display mt-1 text-lg uppercase tracking-tight">
                    Predicted travel time
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Lime dashed = best slot · Amber dashed = usual departure
                  </p>
                </div>
                <Tabs
                  value={windowTab}
                  onValueChange={(v) => setWindowTab(v as "morning" | "evening")}
                >
                  <TabsList className="grid w-full grid-cols-2 rounded-full sm:inline-flex sm:w-auto">
                    <TabsTrigger value="morning" className="rounded-full text-xs">
                      Morning (6–11 AM)
                    </TabsTrigger>
                    <TabsTrigger value="evening" className="rounded-full text-xs">
                      Evening (4–9 PM)
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              </div>

              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={activeSlots}
                    margin={{ top: 16, right: 16, left: -8, bottom: 0 }}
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
                        stroke="var(--lime-text)"
                        strokeDasharray="4 4"
                        label={{
                          value: `Best (${activeBest.time})`,
                          position: "insideTopRight",
                          fontSize: 11,
                          fill: "var(--lime-text)",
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
                          fill: "#f59e0b",
                        }}
                      />
                    )}
                    <Line
                      type="monotone"
                      dataKey="predicted_minutes"
                      stroke="var(--lime-text)"
                      strokeWidth={2.75}
                      dot={{ r: 3, fill: "var(--lime-text)" }}
                      activeDot={{ r: 6 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>

            <div className="space-y-4">
              <HowAiWorks metrics={data.model_metrics} />
              <GlassCard>
                <div className="mb-2.5 flex items-center gap-2">
                  <Brain className="size-4 lime-accent-text" aria-hidden="true" />
                  <h3 className="font-display text-sm uppercase tracking-tight">
                    Formula &amp; assumptions
                  </h3>
                </div>
                <div className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
                  <p>
                    • Formula:{" "}
                    <code>
                      free_flow ({data.free_flow_minutes}m) × severity (
                      {data.severity}) × hourly_mult
                    </code>
                  </p>
                  {data.assumptions.map((a) => (
                    <p key={a}>• {a}</p>
                  ))}
                </div>
              </GlassCard>
            </div>
          </div>

          {sanity?.enabled && sanity.csv_found && sanity.rows.length > 0 && (
            <GlassCard>
              <div className="mb-3">
                <p className="eyebrow">Developer verification</p>
                <h3 className="font-display mt-1 text-base uppercase tracking-tight">
                  Dev Sanity Check vs Google Maps (<code>validation_template.csv</code>)
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Predicted travel minutes vs reference Google Maps times · MAE:{" "}
                  <strong className="text-foreground">{sanity.mae_minutes} min</strong>
                </p>
              </div>
              <div className="overflow-x-auto">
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
                      <TableCell className="text-xs tabular-nums">
                        {formatClock(row.time)}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {row.google_maps_minutes} min
                      </TableCell>
                      <TableCell className="text-right text-xs font-semibold tabular-nums">
                        {row.predicted_minutes} min
                      </TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                        {row.abs_error} min
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              </div>
            </GlassCard>
          )}
        </div>
      )}
    </div>
  );
}

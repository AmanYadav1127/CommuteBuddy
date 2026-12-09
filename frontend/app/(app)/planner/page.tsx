"use client";

import {
  AlertTriangle,
  Car,
  CloudRain,
  Compass,
  IndianRupee,
  Loader2,
  MapPin,
  RefreshCw,
  Route,
  Timer,
  TrendingUp,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { DataBadge } from "@/components/data-badge";
import { EmptyState } from "@/components/empty-state";
import { ModeIcon } from "@/components/mode-icon";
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
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { formatClock, inr } from "@/lib/format";
import type { Area, RouteCompareResponse, RouteOption } from "@/lib/types";
import { cn } from "@/lib/utils";

const TAG_STYLES: Record<string, string> = {
  cheapest: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  fastest: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  balanced: "bg-[var(--lime)] text-[#0e1311] font-bold",
};

const AIRPORT_PRESETS = ["Yelahanka", "Jakkur", "Hebbal", "Devanahalli"];
const SHARED_TILTS = [-1.6, 0.8, -1.0];
const SOLO_TILTS = [-1.2, 1.4, -0.8];

export default function PlannerPage() {
  const { user } = useAuth();
  const [areas, setAreas] = useState<Area[]>([]);
  const [commonAreas, setCommonAreas] = useState<string[]>([]);
  const [form, setForm] = useState({
    home_area: "",
    destination_area: "",
    departure_time: "08:15",
    rain: false,
  });
  const [result, setResult] = useState<RouteCompareResponse | null>(null);
  const [compareSeq, setCompareSeq] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoRan = useRef(false);

  useEffect(() => {
    api
      .get<Area[]>("/api/areas")
      .then(setAreas)
      .catch(() => toast.error("Could not load areas. Is the backend running?"));
    api
      .get<{ common_areas?: string[] }>("/api/college")
      .then((c) => setCommonAreas(c.common_areas ?? []))
      .catch(() => undefined);
  }, []);

  const runCompare = useCallback(
    async (payload: {
      home_area: string;
      destination_area: string;
      departure_time: string;
      rain: boolean;
    }) => {
      if (!payload.home_area) {
        toast.error("Choose a starting area first");
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await api.post<RouteCompareResponse>(
          "/api/route/compare",
          payload
        );
        setResult(res);
        setCompareSeq((s) => s + 1);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not compare routes");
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
        home_area: user.home_area,
        destination_area: user.college,
        departure_time: user.usual_departure,
        rain: false,
      };
      setForm(initial);
      runCompare(initial);
    }
  }, [user, runCompare]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    runCompare(form);
  }

  const sortOptions = (opts: RouteOption[], recommendedMode: string) =>
    [...opts].sort((a, b) => {
      if (a.mode === recommendedMode) return -1;
      if (b.mode === recommendedMode) return 1;
      const aCost = a.category === "shared" ? a.per_rider_cost ?? a.cost : a.cost;
      const bCost = b.category === "shared" ? b.per_rider_cost ?? b.cost : b.cost;
      return aCost - bCost;
    });

  const sharedOptions = result
    ? sortOptions(
        result.options.filter(
          (o) => o.category === "shared" || ["cab", "auto", "own_car"].includes(o.mode)
        ),
        result.recommended_mode
      )
    : [];

  const soloOptions = result
    ? sortOptions(
        result.options.filter(
          (o) => o.category === "solo" || ["bus", "metro", "bike"].includes(o.mode)
        ),
        result.recommended_mode
      )
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Corridor comparison"
        title="Compare ways to commute"
        description="Shared rides split cost cleanly among riders; solo transit never splits fares and lets you travel together with classmates."
      />

      {/* Form Card */}
      <GlassCard>
        <form
          onSubmit={submit}
          className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-12"
        >
          <div className="min-w-0 space-y-1.5 sm:col-span-1 lg:col-span-6">
            <Label>Origin area</Label>
            <Select
              value={form.home_area}
              onValueChange={(v) => setForm((f) => ({ ...f, home_area: v }))}
            >
              <SelectTrigger className="h-10 w-full rounded-xl">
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

          <div className="min-w-0 space-y-1.5 sm:col-span-1 lg:col-span-6">
            <Label>Destination</Label>
            <Select
              value={form.destination_area}
              onValueChange={(v) =>
                setForm((f) => ({ ...f, destination_area: v }))
              }
            >
              <SelectTrigger className="h-10 w-full rounded-xl">
                <SelectValue placeholder={user?.college_short_name || "Choose destination"} />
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

          <div className="min-w-0 space-y-1.5 sm:col-span-1 lg:col-span-4">
            <Label htmlFor="departure">Departure time</Label>
            <Input
              id="departure"
              type="time"
              className="h-10 w-full rounded-xl"
              value={form.departure_time}
              onChange={(e) =>
                setForm((f) => ({ ...f, departure_time: e.target.value }))
              }
            />
          </div>

          <div className="min-w-0 space-y-1.5 sm:col-span-1 lg:col-span-4">
            <Label>Weather condition</Label>
            <div className="flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-border bg-background/60 px-3">
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <CloudRain className="size-4 shrink-0 text-sky-400" aria-hidden="true" />
                <span className="truncate">Rainy day</span>
              </div>
              <Switch
                aria-label="Toggle rainy day traffic"
                checked={form.rain}
                onCheckedChange={(v) => {
                  const next = { ...form, rain: v };
                  setForm(next);
                  if (next.home_area) runCompare(next);
                }}
              />
            </div>
          </div>

          <div className="min-w-0 sm:col-span-2 lg:col-span-4">
            <Button
              type="submit"
              disabled={loading}
              className="h-10 w-full rounded-full bg-[var(--lime)] font-bold text-[#0e1311] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]"
            >
              {loading ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Route className="size-4" aria-hidden="true" />
              )}
              Compare routes
            </Button>
          </div>
        </form>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3 text-xs">
          <span className="font-medium text-muted-foreground">
            Common pickups → {user?.college_short_name || "campus"}:
          </span>
          {(commonAreas.length > 0 ? commonAreas : AIRPORT_PRESETS).map((preset) => (
            <Button
              key={preset}
              type="button"
              size="sm"
              variant="outline"
              className="h-7 rounded-full text-xs"
              onClick={() => {
                const next = {
                  ...form,
                  home_area: preset,
                  destination_area: user?.college || form.destination_area,
                };
                setForm(next);
                runCompare(next);
              }}
            >
              {preset}
            </Button>
          ))}
        </div>
      </GlassCard>

      {loading && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-60 rounded-[24px]" />
          ))}
        </div>
      )}

      {!loading && error && (
        <EmptyState
          icon={RefreshCw}
          title="Could not compare routes"
          description={error}
          action={
            <Button onClick={() => runCompare(form)} className="rounded-full">
              <RefreshCw className="size-4" aria-hidden="true" /> Retry
            </Button>
          }
        />
      )}

      {!loading && !error && !result && (
        <EmptyState
          icon={Compass}
          title="Plan your trip"
          description="Choose your origin, destination and departure time, then press Compare routes."
        />
      )}

      {!loading && result && (
        <div className="space-y-6">
          {/* Context pills & data source badges */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="secondary" className="gap-1 rounded-full">
              <MapPin className="size-3" aria-hidden="true" /> {result.home_area} →{" "}
              {result.destination_area}
            </Badge>
            <Badge variant="secondary" className="gap-1 rounded-full tabular-nums">
              <Timer className="size-3" aria-hidden="true" />{" "}
              {formatClock(result.departure_time)}
            </Badge>
            <Badge variant="secondary" className="rounded-full tabular-nums">
              {result.distance_km} km (
              {result.distance_source === "osrm" ? "OSRM road" : "Haversine × 1.3"})
            </Badge>
            <Badge variant="secondary" className="gap-1 rounded-full tabular-nums">
              <TrendingUp className="size-3" aria-hidden="true" />{" "}
              {result.traffic_multiplier}× traffic
            </Badge>
            {result.rain && (
              <Badge variant="secondary" className="gap-1 rounded-full">
                <CloudRain className="size-3" aria-hidden="true" /> Rain included
              </Badge>
            )}
            <DataBadge kind={result.data_badges?.distance ?? "Assumed"} label="Distance" />
            <DataBadge kind={result.data_badges?.fares ?? "Estimate"} label="Fares" />
            <DataBadge kind={result.data_badges?.hourly_profile ?? "Assumed"} label="Hourly" />
          </div>

          {result.transit_info?.metro_reason && (
            <GlassCard className="border-amber-500/35 bg-amber-500/5 p-4">
              <div className="flex items-start gap-3 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Namma Metro not shown for this route</p>
                  <p className="mt-0.5">{result.transit_info.metro_reason}</p>
                </div>
              </div>
            </GlassCard>
          )}

          {result.transit_info?.airport_corridor && (
            <GlassCard className="border-[#e8ff59]/30 p-4">
              <div className="text-xs">
                <p className="font-semibold text-foreground">
                  {result.transit_info.airport_corridor.name}
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  {result.transit_info.airport_corridor.description} Key stops:{" "}
                  {result.transit_info.airport_corridor.stops.join(" → ")}
                </p>
              </div>
            </GlassCard>
          )}

          {/* GROUP 1: Shared rides */}
          <RevealOnScroll>
            <section aria-labelledby="shared-heading" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="eyebrow">Cost-sharing modes</p>
                  <h2
                    id="shared-heading"
                    className="font-display text-xl uppercase tracking-tight sm:text-2xl"
                  >
                    Shared rides
                  </h2>
                </div>
                <Button variant="outline" size="sm" asChild className="rounded-full">
                  <Link href="/matches">
                    <Car className="size-3.5" aria-hidden="true" />
                    Offer a seat / Find riders
                  </Link>
                </Button>
              </div>

              <div
                key={`shared-${compareSeq}`}
                className="grid gap-5 py-2 sm:grid-cols-2 xl:grid-cols-3"
              >
                {sharedOptions.map((option, idx) => {
                  const recommended = option.mode === result.recommended_mode;
                  const perRider = option.per_rider_cost ?? option.cost;
                  const riders = option.shared_riders ?? option.max_riders ?? 1;
                  const cardStyle = {
                    "--card-tilt": `${SHARED_TILTS[idx % SHARED_TILTS.length]}deg`,
                    animationDelay: `${idx * 70}ms`,
                  } as CSSProperties;

                  return (
                    <div
                      key={option.mode}
                      style={cardStyle}
                      className={cn(
                        "cb-mode-card glass-card flex flex-col justify-between p-5",
                        recommended && "glass-card--highlight"
                      )}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={cn(
                              "flex size-10 items-center justify-center rounded-2xl border",
                              recommended
                                ? "border-[#e8ff59] bg-[#e8ff59] text-[#0e1311]"
                                : "border-border bg-secondary/70 text-foreground"
                            )}
                          >
                            <ModeIcon mode={option.mode} className="size-5" />
                          </span>
                          <div className="flex flex-wrap justify-end gap-1">
                            {recommended && (
                              <span className="rounded-full bg-[var(--lime)] px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#0e1311]">
                                Best pick
                              </span>
                            )}
                            {option.best_for.map((tag) => (
                              <span
                                key={tag}
                                className={cn(
                                  "rounded-full px-2.5 py-0.5 text-[10px] font-semibold capitalize",
                                  TAG_STYLES[tag] ?? "bg-secondary text-foreground"
                                )}
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        </div>

                        <h3 className="font-display mt-4 text-lg uppercase tracking-tight">
                          {option.label}
                        </h3>
                        <p className="mt-0.5 text-xs font-semibold lime-accent-text">
                          Split among {riders} riders
                          {option.max_riders ? ` (max ${option.max_riders})` : ""}
                        </p>

                        <div className="mt-3 grid grid-cols-2 gap-2.5">
                          <div className="rounded-2xl border border-border bg-background/55 p-3">
                            <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                              <Timer className="size-3" aria-hidden="true" /> Time
                            </p>
                            <p className="font-display mt-0.5 text-lg tabular-nums">
                              {option.time_minutes}
                              <span className="font-sans text-xs font-normal text-muted-foreground">
                                {" "}
                                min
                              </span>
                            </p>
                          </div>
                          <div className="rounded-2xl border border-border bg-background/55 p-3">
                            <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                              <IndianRupee className="size-3" aria-hidden="true" /> Per rider
                            </p>
                            <p className="font-display mt-0.5 text-lg tabular-nums lime-accent-text">
                              {inr(perRider)}
                            </p>
                            <p className="text-[10px] text-muted-foreground tabular-nums">
                              {inr(option.cost)} total
                            </p>
                          </div>
                        </div>

                        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                          {option.notes}
                        </p>
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                        <DataBadge kind={option.data_badge} />
                        <span className="text-[11px] font-medium text-muted-foreground">
                          Shared fare split
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </RevealOnScroll>

          {/* GROUP 2: Solo options */}
          <RevealOnScroll delayMs={100}>
            <section aria-labelledby="solo-heading" className="space-y-4">
              <div>
                <p className="eyebrow">Individual ticket / No fare split</p>
                <h2
                  id="solo-heading"
                  className="font-display text-xl uppercase tracking-tight sm:text-2xl"
                >
                  Solo options
                </h2>
              </div>

              <div
                key={`solo-${compareSeq}`}
                className="grid gap-5 py-2 sm:grid-cols-2 xl:grid-cols-3"
              >
                {soloOptions.map((option, idx) => {
                  const recommended = option.mode === result.recommended_mode;
                  const cardStyle = {
                    "--card-tilt": `${SOLO_TILTS[idx % SOLO_TILTS.length]}deg`,
                    animationDelay: `${idx * 70 + 120}ms`,
                  } as CSSProperties;

                  return (
                    <div
                      key={option.mode}
                      style={cardStyle}
                      className={cn(
                        "cb-mode-card glass-card flex flex-col justify-between p-5",
                        recommended && "glass-card--highlight"
                      )}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={cn(
                              "flex size-10 items-center justify-center rounded-2xl border",
                              recommended
                                ? "border-[#e8ff59] bg-[#e8ff59] text-[#0e1311]"
                                : "border-border bg-secondary/70 text-foreground"
                            )}
                          >
                            <ModeIcon mode={option.mode} className="size-5" />
                          </span>
                          <div className="flex flex-wrap justify-end gap-1">
                            {recommended && (
                              <span className="rounded-full bg-[var(--lime)] px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#0e1311]">
                                Recommended
                              </span>
                            )}
                            {option.best_for.map((tag) => (
                              <span
                                key={tag}
                                className={cn(
                                  "rounded-full px-2.5 py-0.5 text-[10px] font-semibold capitalize",
                                  TAG_STYLES[tag] ?? "bg-secondary text-foreground"
                                )}
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        </div>

                        <h3 className="font-display mt-4 text-lg uppercase tracking-tight">
                          {option.label}
                        </h3>

                        <div className="mt-3 grid grid-cols-2 gap-2.5">
                          <div className="rounded-2xl border border-border bg-background/55 p-3">
                            <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                              <Timer className="size-3" aria-hidden="true" /> Time
                            </p>
                            <p className="font-display mt-0.5 text-lg tabular-nums">
                              {option.time_minutes}
                              <span className="font-sans text-xs font-normal text-muted-foreground">
                                {" "}
                                min
                              </span>
                            </p>
                          </div>
                          <div className="rounded-2xl border border-border bg-background/55 p-3">
                            <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                              <IndianRupee className="size-3" aria-hidden="true" /> Ticket / Cost
                            </p>
                            <p className="font-display mt-0.5 text-lg tabular-nums">
                              {inr(option.cost)}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              Individual fare
                            </p>
                          </div>
                        </div>

                        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                          {option.notes}
                        </p>

                        {option.travel_together_note && (
                          <div className="mt-3 flex items-start justify-between gap-2 rounded-2xl border border-[#e8ff59]/30 bg-[#e8ff59]/8 p-2.5 text-[11px]">
                            <div className="flex items-start gap-2">
                              <Users
                                className="mt-0.5 size-3.5 shrink-0 lime-accent-text"
                                aria-hidden="true"
                              />
                              <span className="text-foreground">
                                {option.travel_together_note}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                        <DataBadge kind={option.data_badge} />
                        {option.travel_together_note ? (
                          <Link
                            href="/matches"
                            className="text-[11px] font-semibold lime-accent-text hover:underline"
                          >
                            Travel together →
                          </Link>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">Solo ride</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </RevealOnScroll>

          <p className="text-xs text-muted-foreground">{result.disclaimer}</p>
        </div>
      )}
    </div>
  );
}

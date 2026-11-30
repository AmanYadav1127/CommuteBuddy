"use client";

import {
  AlertTriangle,
  CloudRain,
  Compass,
  IndianRupee,
  Loader2,
  MapPin,
  RefreshCw,
  Route,
  Timer,
  TrendingUp,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { DataBadge } from "@/components/data-badge";
import { EmptyState } from "@/components/empty-state";
import { ModeIcon } from "@/components/mode-icon";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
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
import { formatClock, inr } from "@/lib/format";
import type { Area, RouteCompareResponse } from "@/lib/types";

const TAG_STYLES: Record<string, string> = {
  cheapest: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  fastest: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  balanced: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
};

const AIRPORT_PRESETS = ["Yelahanka", "Jakkur", "Hebbal", "Devanahalli"];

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

  return (
    <>
      <PageHeader
        title="Route Planner"
        description="Compare BMTC bus, Namma Metro (only if within 2 km), auto, cab and bike with OSRM road distances and Airport Road corridor support."
      />

      <Card>
        <CardContent className="space-y-3 p-4">
          <form
            onSubmit={submit}
            className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5"
          >
            <div className="space-y-1.5">
              <Label>Origin area</Label>
              <Select
                value={form.home_area}
                onValueChange={(v) => setForm((f) => ({ ...f, home_area: v }))}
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
              <Label>Destination</Label>
              <Select
                value={form.destination_area}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, destination_area: v }))
                }
              >
                <SelectTrigger>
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

            <div className="space-y-1.5">
              <Label htmlFor="departure">Departure time</Label>
              <Input
                id="departure"
                type="time"
                value={form.departure_time}
                onChange={(e) =>
                  setForm((f) => ({ ...f, departure_time: e.target.value }))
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
                <Route className="size-4" />
              )}
              Compare routes
            </Button>
          </form>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-muted-foreground">
              Common pickups → {user?.college_short_name || "campus"}:
            </span>
            {(commonAreas.length > 0 ? commonAreas : AIRPORT_PRESETS).map((preset) => (
              <Button
                key={preset}
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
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
        </CardContent>
      </Card>

      {loading && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-56 rounded-xl" />
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="mt-4">
          <EmptyState
            icon={RefreshCw}
            title="Could not compare routes"
            description={error}
            action={
              <Button onClick={() => runCompare(form)}>
                <RefreshCw className="size-4" /> Retry
              </Button>
            }
          />
        </div>
      )}

      {!loading && !error && !result && (
        <div className="mt-4">
          <EmptyState
            icon={Compass}
            title="Plan your trip"
            description="Choose your origin, destination and departure time, then press Compare routes."
          />
        </div>
      )}

      {!loading && result && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="secondary" className="gap-1">
              <MapPin className="size-3" /> {result.home_area} →{" "}
              {result.destination_area}
            </Badge>
            <Badge variant="secondary" className="gap-1">
              <Timer className="size-3" /> {formatClock(result.departure_time)}
            </Badge>
            <Badge variant="secondary">
              {result.distance_km} km (
              {result.distance_source === "osrm" ? "OSRM road" : "Haversine × 1.3"}
              )
            </Badge>
            <Badge variant="secondary" className="gap-1">
              <TrendingUp className="size-3" /> {result.traffic_multiplier}× traffic
            </Badge>
            {result.rain && (
              <Badge variant="secondary" className="gap-1">
                <CloudRain className="size-3" /> Rain included
              </Badge>
            )}
            <DataBadge kind={result.data_badges?.distance ?? "Assumed"} label="Distance" />
            <DataBadge kind={result.data_badges?.fares ?? "Estimate"} label="Fares" />
            <DataBadge kind={result.data_badges?.hourly_profile ?? "Assumed"} label="Hourly" />
          </div>

          {result.transit_info?.metro_reason && (
            <Card className="mt-4 border-amber-500/30 bg-amber-500/5">
              <CardContent className="flex items-start gap-3 p-3.5 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-semibold">Namma Metro not shown for this route</p>
                  <p className="mt-0.5">{result.transit_info.metro_reason}</p>
                </div>
              </CardContent>
            </Card>
          )}

          {result.transit_info?.airport_corridor && (
            <Card className="mt-3 border-teal-500/20 bg-teal-500/5">
              <CardContent className="p-3.5 text-xs">
                <p className="font-semibold text-foreground">
                  {result.transit_info.airport_corridor.name}
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  {result.transit_info.airport_corridor.description} Key stops:{" "}
                  {result.transit_info.airport_corridor.stops.join(" → ")}
                </p>
              </CardContent>
            </Card>
          )}

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {result.options.map((option) => {
              const recommended = option.mode === result.recommended_mode;
              return (
                <Card
                  key={option.mode}
                  className={
                    recommended
                      ? "relative border-teal-500/60 ring-2 ring-teal-500/30"
                      : "relative"
                  }
                >
                  {recommended && (
                    <span className="absolute right-3 top-3 rounded-full bg-teal-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                      Recommended
                    </span>
                  )}
                  <CardHeader className="pb-2">
                    <span className="mb-1 flex size-10 items-center justify-center rounded-xl bg-muted text-foreground">
                      <ModeIcon mode={option.mode} className="size-5" />
                    </span>
                    <CardTitle className="text-base">{option.label}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-lg bg-muted/50 p-2.5">
                        <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                          <Timer className="size-3" /> Time
                        </p>
                        <p className="text-lg font-bold">
                          {option.time_minutes}
                          <span className="text-xs font-normal"> min</span>
                        </p>
                      </div>
                      <div className="rounded-lg bg-muted/50 p-2.5">
                        <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                          <IndianRupee className="size-3" /> Cost
                        </p>
                        <p className="text-lg font-bold">{inr(option.cost)}</p>
                      </div>
                    </div>
                    <p className="mt-3 text-xs text-muted-foreground">
                      {option.notes}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {option.best_for.map((tag) => (
                        <span
                          key={tag}
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${TAG_STYLES[tag] ?? "bg-muted"}`}
                        >
                          {tag}
                        </span>
                      ))}
                      <DataBadge kind={option.data_badge} />
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <p className="mt-4 text-xs text-muted-foreground">
            {result.disclaimer}
          </p>
        </>
      )}
    </>
  );
}

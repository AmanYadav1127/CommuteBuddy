"use client";

import {
  AlertTriangle,
  BadgeCheck,
  Bus,
  Car,
  Check,
  IndianRupee,
  Loader2,
  Phone,
  RefreshCw,
  Send,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { EmptyState } from "@/components/empty-state";
import { MatchCard } from "@/components/match-card";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { formatClock, inr, statusBadge } from "@/lib/format";
import type {
  Area,
  Match,
  MatchResponse,
  RequestBroadcastResponse,
  RequestItem,
  RequestsList,
  Trip,
} from "@/lib/types";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function MatchesPage() {
  const { user } = useAuth();
  const [areas, setAreas] = useState<Area[]>([]);
  const [crossCollege, setCrossCollege] = useState(false);
  const [includeUnverified, setIncludeUnverified] = useState(false);
  const [travelTogetherOnly, setTravelTogetherOnly] = useState(false);
  const [data, setData] = useState<MatchResponse | null>(null);
  const [requests, setRequests] = useState<RequestsList | null>(null);
  const [activeTrip, setActiveTrip] = useState<Trip | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingTrip, setSavingTrip] = useState(false);
  const [broadcasting, setBroadcasting] = useState(false);

  const [tripForm, setTripForm] = useState({
    pickup_area: "",
    pickup_lat: "",
    pickup_lng: "",
    drop_area: "",
    drop_lat: "",
    drop_lng: "",
    departure_time: "08:15",
    days_of_week: ["Mon", "Tue", "Wed", "Thu", "Fri"],
    role: "rider" as "rider" | "driver",
    vehicle_type: "car",
    seats_available: "3",
    fuel_cost: "120",
  });

  const [selected, setSelected] = useState<Match | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [respondingId, setRespondingId] = useState<number | null>(null);

  const [reportTarget, setReportTarget] = useState<Match | null>(null);
  const [reportReason, setReportReason] = useState("Inappropriate behaviour");
  const [reportDetails, setReportDetails] = useState("");
  const [reporting, setReporting] = useState(false);

    const load = useCallback(async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const [areaList, matches, reqs, trips] = await Promise.all([
          api.get<Area[]>("/api/areas"),
          api.get<MatchResponse>(
              `/api/matches?window=20&cross_college=${crossCollege}&include_unverified=${includeUnverified}`
          ),
          api.get<RequestsList>("/api/requests"),
          api.get<Trip[]>("/api/trips"),
        ]);
        setAreas(areaList);
        setData(matches);
        setRequests(reqs);
        const t = trips[0] ?? null;
        setActiveTrip(t);
          if (!silent) {
            if (t) {
              setTripForm({
                pickup_area: t.pickup_area,
                pickup_lat: "",
                pickup_lng: "",
                drop_area: t.drop_area,
                drop_lat: "",
                drop_lng: "",
                departure_time: t.departure_time,
                days_of_week: t.days_of_week.length
                  ? t.days_of_week
                  : ["Mon", "Tue", "Wed", "Thu", "Fri"],
                role: t.role === "driver" ? "driver" : "rider",
                vehicle_type: t.vehicle_type || "car",
                seats_available: String(t.seats_available || 3),
                fuel_cost: t.fuel_cost != null ? String(t.fuel_cost) : "120",
              });
            } else if (user) {
              setTripForm((f) => ({
                ...f,
                pickup_area: user.home_area,
                drop_area: user.college_short_name || user.college,
                departure_time: user.usual_departure,
              }));
            }
          }
        } catch (err) {
          if (!silent) {
            setError(err instanceof Error ? err.message : "Could not load matches");
          }
        } finally {
          if (!silent) setLoading(false);
        }
  }, [user, crossCollege, includeUnverified]);

  useEffect(() => {
    load(false);
    const interval = window.setInterval(() => load(true), 15000);
    const onFocus = () => load(true);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  function toggleDay(day: string) {
    setTripForm((prev) => {
      const exists = prev.days_of_week.includes(day);
      const next = exists
        ? prev.days_of_week.filter((d) => d !== day)
        : [...prev.days_of_week, day];
      return { ...prev, days_of_week: next.length ? next : [day] };
    });
  }

  async function saveTrip(event: React.FormEvent) {
    event.preventDefault();
    if (!tripForm.pickup_area && (!tripForm.pickup_lat || !tripForm.pickup_lng)) {
      toast.error("Select a pickup area or provide pin coordinates");
      return;
    }
    setSavingTrip(true);
    try {
      await api.post("/api/trips", {
        pickup_area: tripForm.pickup_area || "Custom Map Pin",
        pickup_lat: tripForm.pickup_lat ? Number(tripForm.pickup_lat) : undefined,
        pickup_lng: tripForm.pickup_lng ? Number(tripForm.pickup_lng) : undefined,
        drop_area:
          tripForm.drop_area || user?.college_short_name || "Sir MVIT Campus (Nellukunte)",
        drop_lat: tripForm.drop_lat ? Number(tripForm.drop_lat) : undefined,
        drop_lng: tripForm.drop_lng ? Number(tripForm.drop_lng) : undefined,
        departure_time: tripForm.departure_time,
        days_of_week: tripForm.days_of_week,
        role: tripForm.role,
        vehicle_type:
          tripForm.role === "driver" ? tripForm.vehicle_type : undefined,
        seats_available:
          tripForm.role === "driver"
            ? Math.max(1, Number(tripForm.seats_available || 1))
            : 1,
        fuel_cost:
          tripForm.role === "driver" && tripForm.fuel_cost
            ? Number(tripForm.fuel_cost)
            : undefined,
      });
      toast.success(
        tripForm.role === "driver"
          ? "Seat offer published — classmates on your corridor can request to join!"
          : "Trip updated — matches recalculated!"
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save trip");
    } finally {
      setSavingTrip(false);
    }
  }

  async function sendRequest() {
    if (!selected) return;
    setSending(true);
    try {
      await api.post("/api/requests", {
        to_user_id: selected.user_id,
        trip_id: selected.trip_id ?? undefined,
        allow_cross_college: selected.is_other_college,
        allow_unverified: includeUnverified,
        message: message || undefined,
      });
      toast.success(`Request sent to ${selected.display_name}`);
      setSelected(null);
      setMessage("");
      await load(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send request");
    } finally {
      setSending(false);
    }
  }

  async function broadcastRouteRequest() {
    setBroadcasting(true);
    try {
      const res = await api.post<RequestBroadcastResponse>("/api/requests/broadcast", {
        window: 20,
        cross_college: crossCollege,
        include_unverified: includeUnverified,
      });
      if (res.sent_count > 0) {
        toast.success(
          `Request sent to ${res.sent_count} classmate${res.sent_count > 1 ? "s" : ""} on your route!`
        );
      } else {
        toast.info("All matched classmates on this route already have an active request.");
      }
      await load(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not broadcast route request");
    } finally {
      setBroadcasting(false);
    }
  }

  async function respond(request: RequestItem, status: "accepted" | "declined") {
    setRespondingId(request.id);
    try {
      await api.post(`/api/requests/${request.id}/respond`, { status });
      toast.success(
        status === "accepted"
          ? `You accepted ${request.from_name}'s request`
          : `You declined ${request.from_name}'s request`
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not respond");
    } finally {
      setRespondingId(null);
    }
  }

  async function handleBlock(match: Match) {
    try {
      await api.post("/api/safety/block", { user_id: match.user_id });
      toast.success(
        `Blocked ${match.display_name}. They won't appear in your matches.`
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not block user");
    }
  }

  async function submitReport() {
    if (!reportTarget) return;
    setReporting(true);
    try {
      await api.post("/api/safety/report", {
        user_id: reportTarget.user_id,
        reason: reportReason,
        details: reportDetails || undefined,
      });
      toast.success(`Report submitted for ${reportTarget.display_name}`);
      setReportTarget(null);
      setReportDetails("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit report");
    } finally {
      setReporting(false);
    }
  }

  const pendingIncoming =
    requests?.incoming.filter((r) => r.status === "pending") ?? [];
  const eligibleBroadcastCount =
    data?.matches.filter(
      (m) => m.request_status !== "pending" && m.request_status !== "accepted"
    ).length ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Campus ride matching"
        title="Carpool & Ride Sharing"
        description="Offer a seat in your car/bike, split a cab or auto (<=2 km pickup/drop, ±20 min), or find Bus/Metro travel-together companions."
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-full border border-border bg-background/70 px-3.5 py-1.5 text-xs">
            <span>Cross-college corridor</span>
            <Switch
              aria-label="Toggle cross-college corridor matching"
              checked={crossCollege}
              onCheckedChange={setCrossCollege}
            />
          </div>
          {user?.verified && (
            <div className="flex items-center gap-2 rounded-full border border-border bg-background/70 px-3.5 py-1.5 text-xs">
              <span>Include unverified</span>
              <Switch
                aria-label="Include unverified personal email classmates"
                checked={includeUnverified}
                onCheckedChange={setIncludeUnverified}
              />
            </div>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => load(false)}
            className="rounded-full"
          >
            <RefreshCw className="size-4" aria-hidden="true" /> Refresh
          </Button>
        </div>
      </PageHeader>

      {data && !data.viewer_verified && (
        <GlassCard className="border-amber-500/40 bg-amber-500/10 p-4">
          <div className="flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              Your account is marked <strong>Unverified</strong> (personal email).
              You only match with users who selected the same college, and
              unverified matches show an Unverified label.
            </span>
          </div>
        </GlassCard>
      )}

      {/* Trip / Offer-a-seat editor */}
      <RevealOnScroll>
        <GlassCard>
          <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <p className="eyebrow">Step 1 · Set your trip or offer a seat</p>
              <h2 className="font-display mt-1 text-lg uppercase tracking-tight">
                Your active commute
              </h2>
            </div>

            {/* Role Toggle: Find shared ride vs Offer a seat */}
            <div
              role="group"
              aria-label="Trip role"
              className="inline-flex rounded-full border border-border bg-background/70 p-1"
            >
              <button
                type="button"
                onClick={() => setTripForm((f) => ({ ...f, role: "rider" }))}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors",
                  tripForm.role === "rider"
                    ? "bg-[var(--lime)] text-[#0e1311]"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Looking for ride
              </button>
              <button
                type="button"
                onClick={() => setTripForm((f) => ({ ...f, role: "driver" }))}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors",
                  tripForm.role === "driver"
                    ? "bg-[var(--lime)] text-[#0e1311]"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Car className="size-3.5" aria-hidden="true" />
                Offer a seat
              </button>
            </div>
          </div>

          <form onSubmit={saveTrip} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <Label>Pickup area</Label>
                <Select
                  value={tripForm.pickup_area}
                  onValueChange={(v) =>
                    setTripForm((f) => ({ ...f, pickup_area: v }))
                  }
                >
                  <SelectTrigger className="h-10 w-full rounded-xl">
                    <SelectValue placeholder="Choose pickup" />
                  </SelectTrigger>
                  <SelectContent>
                    {areas.map((a) => (
                      <SelectItem key={a.id} value={a.name}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label>Drop area (default campus)</Label>
                <Select
                  value={tripForm.drop_area}
                  onValueChange={(v) =>
                    setTripForm((f) => ({ ...f, drop_area: v }))
                  }
                >
                  <SelectTrigger className="h-10 w-full rounded-xl">
                    <SelectValue
                      placeholder={user?.college_short_name || "Your college"}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {user && (
                      <SelectItem
                        value={user.college_short_name || user.college}
                      >
                        {user.college} ({user.college_short_name || "Campus"})
                      </SelectItem>
                    )}
                    {areas.map((a) => (
                      <SelectItem key={a.id} value={a.name}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-12">
              <div className="min-w-0 space-y-1.5 lg:col-span-4">
                <Label htmlFor="trip-dep">Departure time</Label>
                <Input
                  id="trip-dep"
                  type="time"
                  className="h-10 w-full rounded-xl"
                  value={tripForm.departure_time}
                  onChange={(e) =>
                    setTripForm((f) => ({ ...f, departure_time: e.target.value }))
                  }
                />
              </div>

              <div className="min-w-0 space-y-1.5 sm:col-span-2 lg:col-span-5">
                <Label>Commute days</Label>
                <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-xl border border-border bg-background/50 px-2.5 py-1.5">
                  {WEEKDAYS.map((day) => {
                    const active = tripForm.days_of_week.includes(day);
                    return (
                      <Button
                        key={day}
                        type="button"
                        size="sm"
                        variant={active ? "default" : "outline"}
                        className={cn(
                          "h-7 rounded-full px-2.5 text-xs",
                          active && "bg-[var(--lime)] font-bold text-[#0e1311]"
                        )}
                        onClick={() => toggleDay(day)}
                      >
                        {day}
                      </Button>
                    );
                  })}
                </div>
              </div>

              <div className="min-w-0 sm:col-span-2 lg:col-span-3">
                <Button
                  type="submit"
                  className="h-10 w-full rounded-full bg-[var(--lime)] font-bold text-[#0e1311] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]"
                  disabled={savingTrip}
                >
                  {savingTrip && (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  )}
                  {tripForm.role === "driver"
                    ? "Publish seat offer"
                    : "Save trip & match"}
                </Button>
              </div>
            </div>

            {tripForm.role === "driver" && (
              <div className="grid grid-cols-1 gap-4 rounded-2xl border border-[#e8ff59]/35 bg-[#e8ff59]/6 p-4 sm:grid-cols-3">
                <div className="min-w-0 space-y-1.5">
                  <Label>Vehicle</Label>
                  <Select
                    value={tripForm.vehicle_type}
                    onValueChange={(v) =>
                      setTripForm((f) => ({
                        ...f,
                        vehicle_type: v,
                        seats_available: v === "bike" ? "1" : f.seats_available,
                      }))
                    }
                  >
                    <SelectTrigger className="h-10 w-full rounded-xl bg-background/80">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="car">Own Car (up to 4 seats)</SelectItem>
                      <SelectItem value="bike">Two-Wheeler (1 pillion)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="seats-avail">Seats available</Label>
                  <Input
                    id="seats-avail"
                    type="number"
                    min={1}
                    max={tripForm.vehicle_type === "bike" ? 1 : 6}
                    className="h-10 w-full rounded-xl bg-background/80"
                    value={tripForm.seats_available}
                    onChange={(e) =>
                      setTripForm((f) => ({
                        ...f,
                        seats_available: e.target.value,
                      }))
                    }
                  />
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="fuel-cost">Est. fuel / toll split total (₹)</Label>
                  <Input
                    id="fuel-cost"
                    type="number"
                    min={0}
                    max={2000}
                    className="h-10 w-full rounded-xl bg-background/80"
                    value={tripForm.fuel_cost}
                    onChange={(e) =>
                      setTripForm((f) => ({ ...f, fuel_cost: e.target.value }))
                    }
                  />
                </div>
              </div>
            )}

            {activeTrip && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                <span>
                  Active ({activeTrip.role === "driver" ? "Driver" : "Rider"}):{" "}
                  <strong className="text-foreground">
                    {activeTrip.pickup_area} → {activeTrip.drop_area}
                  </strong>{" "}
                  @ {formatClock(activeTrip.departure_time)}
                </span>
              </div>
            )}
          </form>
        </GlassCard>
      </RevealOnScroll>

      {/* Travel together Bus/Metro separate notice */}
      <GlassCard className="p-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary/80">
              <Bus className="size-4 lime-accent-text" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold">
                BMTC Bus &amp; Namma Metro — Travel together (₹0 cost split)
              </p>
              <p className="text-xs text-muted-foreground">
                Going by transit? Meet matched classmates at the same bus stop or
                metro station and ride together — everyone buys their own ticket.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs font-medium">
            <span>Show transit note</span>
            <Switch
              aria-label="Toggle Bus and Metro travel together framing"
              checked={travelTogetherOnly}
              onCheckedChange={setTravelTogetherOnly}
            />
          </div>
        </div>
      </GlassCard>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-56 rounded-[24px]" />
          ))}
        </div>
      ) : error || !data || !requests ? (
        <EmptyState
          icon={RefreshCw}
          title="Could not load carpool matches"
          description={error ?? "Something went wrong."}
          action={
              <Button onClick={() => load(false)} className="rounded-full">
                Retry
              </Button>
          }
        />
              ) : (
              <div className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-3">
                  <StatCard
                    title="Matching classmates"
                    value={String(data.count)}
                    numericValue={data.count}
                    subtitle="along your campus corridor"
                    icon={Users}
                    highlighted={data.count > 0}
                  />
                  <StatCard
                    title="DBSCAN clusters"
                    value={String(data.cluster_count)}
                    numericValue={data.cluster_count}
                    subtitle="<= 2 km pickup clusters"
                    icon={ShieldCheck}
                  />
                  <StatCard
                    title="Shared cab split"
                    value={inr(data.per_person_cost)}
                    numericValue={data.per_person_cost}
                    prefix="₹"
                    subtitle={`${inr(data.cab_total)} cab ÷ ${data.seats || 1} riders`}
                    icon={IndianRupee}
                  />
                </div>

                <Tabs defaultValue="matches">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <TabsList className="rounded-full">
                      <TabsTrigger value="matches" className="rounded-full">
                        Matches ({data.count})
                      </TabsTrigger>
                      <TabsTrigger value="requests" className="rounded-full">
                        My requests
                        {pendingIncoming.length > 0 && (
                          <Badge className="ml-1.5 rounded-full bg-[var(--lime)] px-1.5 text-[10px] font-bold text-[#0e1311]">
                            {pendingIncoming.length}
                          </Badge>
                        )}
                      </TabsTrigger>
                    </TabsList>

                    {eligibleBroadcastCount > 0 && (
                      <Button
                        type="button"
                        onClick={broadcastRouteRequest}
                        disabled={broadcasting}
                        className="h-9 rounded-full bg-[var(--lime)] px-4 text-xs font-bold text-[#0e1311] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]"
                      >
                        {broadcasting ? (
                          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Send className="size-3.5" aria-hidden="true" />
                        )}
                        Request all on my route ({eligibleBroadcastCount})
                      </Button>
                    )}
                  </div>

                  <TabsContent value="matches" className="mt-4">
                    {data.matches.length === 0 ? (
                      <EmptyState
                        icon={Users}
                        title="No classmates matched yet"
                        description="Try adjusting your pickup area, drop area, or departure time above (±20 min, <=2 km pickup & drop)."
                      />
                    ) : (
                      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                        {data.matches.map((match) => (
                          <MatchCard
                            key={match.user_id}
                            match={match}
                            onRequest={(m) => {
                              setSelected(m);
                              setMessage(
                                travelTogetherOnly
                                  ? `Hi ${m.display_name.split(" ")[0]}! Let's travel together by Bus/Metro from ${m.home_area} around ${formatClock(
                                    m.departure_time
                                  )} to ${m.drop_area}.`
                                  : m.role === "driver"
                                    ? `Hi ${m.display_name.split(" ")[0]}! Can I join your ${m.vehicle_type || "car"} from ${m.home_area} at ${formatClock(
                                      m.departure_time
                                    )} to ${m.drop_area}?`
                                    : `Hi ${m.display_name.split(" ")[0]}! We both leave ${m.home_area} around ${formatClock(
                                      m.departure_time
                                    )}. Want to share a ride to ${m.drop_area}?`
                              );
                            }}
                            onReport={(m) => setReportTarget(m)}
                            onBlock={handleBlock}
                          />
                        ))}
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="requests" className="mt-4 space-y-5">
                    <div>
                      <h3 className="font-display mb-2.5 flex items-center gap-2 text-sm uppercase tracking-tight">
                        <Send className="size-4 lime-accent-text" aria-hidden="true" />{" "}
                        Incoming
                      </h3>
                      {requests.incoming.length === 0 ? (
                        <EmptyState
                          icon={Send}
                          title="No incoming requests"
                          description="When a classmate asks to join your shared ride, it will appear here."
                        />
                      ) : (
                        <div className="space-y-2.5">
                          {requests.incoming.map((req) => (
                            <GlassCard
                              key={req.id}
                              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-semibold">
                                    {req.from_name}
                                  </p>
                                  {req.from_verified ? (
                                    <BadgeCheck
                                      className="size-4 text-emerald-500"
                                      aria-label="Verified"
                                    />
                                  ) : (
                                    <Badge variant="secondary" className="rounded-full text-[10px]">
                                      Unverified
                                    </Badge>
                                  )}
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${statusBadge(req.status)}`}
                                  >
                                    {req.status}
                                  </span>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  {req.from_area} → {req.to_area}
                                  {req.departure_time ? ` · ${formatClock(req.departure_time)}` : ""} ·{" "}
                                  {new Date(req.created_at).toLocaleDateString()}
                                </p>
                                {req.partner_phone && (
                                  <p className="mt-1 flex items-center gap-1 text-xs font-medium lime-accent-text">
                                    <Phone className="size-3" aria-hidden="true" />{" "}
                                    {req.partner_phone}
                                  </p>
                                )}
                                {req.message && (
                                  <p className="mt-1 text-xs italic text-muted-foreground">
                                    “{req.message}”
                                  </p>
                                )}
                              </div>
                              {req.status === "pending" && (
                                <div className="flex gap-2">
                                  <Button
                                    size="sm"
                                    className="rounded-full bg-[var(--lime)] font-bold text-[#0e1311]"
                                    disabled={respondingId === req.id}
                                    onClick={() => respond(req, "accepted")}
                                  >
                                    {respondingId === req.id ? (
                                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                                    ) : (
                                      <Check className="size-3.5" aria-hidden="true" />
                                    )}
                                    Accept
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="rounded-full"
                                    disabled={respondingId === req.id}
                                    onClick={() => respond(req, "declined")}
                                  >
                                    <X className="size-3.5" aria-hidden="true" /> Decline
                                  </Button>
                                </div>
                              )}
                            </GlassCard>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <h3 className="font-display mb-2.5 flex items-center gap-2 text-sm uppercase tracking-tight">
                        <Send className="size-4 text-sky-400" aria-hidden="true" /> Sent
                        by you
                      </h3>
                      {requests.outgoing.length === 0 ? (
                        <EmptyState
                          icon={Send}
                          title="No sent requests"
                          description="Request to join a classmate's ride from the Matches tab."
                        />
                      ) : (
                        <div className="space-y-2.5">
                          {requests.outgoing.map((req) => (
                            <GlassCard
                              key={req.id}
                              className="flex items-center justify-between gap-3 p-4"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <p className="text-sm font-semibold">
                                    To {req.to_name}
                                  </p>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${statusBadge(req.status)}`}
                                  >
                                    {req.status}
                                  </span>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  {req.from_area} → {req.to_area}
                                  {req.departure_time ? ` · ${formatClock(req.departure_time)}` : ""} ·{" "}
                                  {new Date(req.created_at).toLocaleDateString()}
                                </p>
                                {req.partner_phone && (
                                  <p className="mt-1 flex items-center gap-1 text-xs font-medium lime-accent-text">
                                    <Phone className="size-3" aria-hidden="true" />{" "}
                                    {req.partner_phone}
                                  </p>
                                )}
                                {req.message && (
                                  <p className="mt-1 text-xs italic text-muted-foreground">
                                    “{req.message}”
                                  </p>
                                )}
                              </div>
                            </GlassCard>
                          ))}
                        </div>
                      )}
                    </div>
                  </TabsContent>
                </Tabs>
              </div>
      )}

              {/* Request dialog */}
              <Dialog
                open={selected !== null}
                onOpenChange={(open) => !open && setSelected(null)}
              >
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Request to join ride</DialogTitle>
                    <DialogDescription>
                      Send a request to {selected?.display_name} ({selected?.home_area},
                      leaves {selected ? formatClock(selected.departure_time) : ""}).
                    </DialogDescription>
                  </DialogHeader>
                  <Textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Add a short message..."
                    rows={3}
                  />
                  <DialogFooter>
                    <Button
                      variant="outline"
                      onClick={() => setSelected(null)}
                      className="rounded-full"
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={sendRequest}
                      disabled={sending}
                      className="rounded-full bg-[var(--lime)] font-bold text-[#0e1311]"
                    >
                      {sending ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="size-4" aria-hidden="true" />
                      )}
                      Send request
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              {/* Report dialog */}
              <Dialog
                open={reportTarget !== null}
                onOpenChange={(open) => !open && setReportTarget(null)}
              >
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Report {reportTarget?.display_name}</DialogTitle>
                    <DialogDescription>
                      Reports are logged for campus safety review. You can also block
                      this student to hide them immediately.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label>Reason</Label>
                      <Select value={reportReason} onValueChange={setReportReason}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Inappropriate behaviour">
                            Inappropriate behaviour
                          </SelectItem>
                          <SelectItem value="No-show / unreliable">
                            No-show / unreliable
                          </SelectItem>
                          <SelectItem value="Fake profile / wrong college">
                            Fake profile / wrong college
                          </SelectItem>
                          <SelectItem value="Safety concern">Safety concern</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <Textarea
                      value={reportDetails}
                      onChange={(e) => setReportDetails(e.target.value)}
                      placeholder="Optional details..."
                      rows={3}
                    />
                  </div>
                  <DialogFooter>
                    <Button
                      variant="outline"
                      onClick={() => setReportTarget(null)}
                      className="rounded-full"
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={submitReport}
                      disabled={reporting}
                      className="rounded-full"
                    >
                      {reporting && (
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      )}
                      Submit report
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
  );
}

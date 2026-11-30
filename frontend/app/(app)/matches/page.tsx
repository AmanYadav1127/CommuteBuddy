"use client";

import {
  AlertTriangle,
  BadgeCheck,
  Check,
  Clock,
  Loader2,
  MapPin,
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { formatClock, inr, statusBadge } from "@/lib/format";
import type {
  Area,
  Match,
  MatchResponse,
  RequestItem,
  RequestsList,
  Trip,
} from "@/lib/types";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function MatchesPage() {
  const { user } = useAuth();
  const [areas, setAreas] = useState<Area[]>([]);
  const [crossCollege, setCrossCollege] = useState(false);
  const [data, setData] = useState<MatchResponse | null>(null);
  const [requests, setRequests] = useState<RequestsList | null>(null);
  const [activeTrip, setActiveTrip] = useState<Trip | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingTrip, setSavingTrip] = useState(false);

  const [tripForm, setTripForm] = useState({
    pickup_area: "",
    pickup_lat: "",
    pickup_lng: "",
    drop_area: "",
    drop_lat: "",
    drop_lng: "",
    departure_time: "08:15",
    days_of_week: ["Mon", "Tue", "Wed", "Thu", "Fri"],
  });

  const [selected, setSelected] = useState<Match | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [respondingId, setRespondingId] = useState<number | null>(null);

  const [reportTarget, setReportTarget] = useState<Match | null>(null);
  const [reportReason, setReportReason] = useState("Inappropriate behaviour");
  const [reportDetails, setReportDetails] = useState("");
  const [reporting, setReporting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [areaList, matches, reqs, trips] = await Promise.all([
        api.get<Area[]>("/api/areas"),
        api.get<MatchResponse>(`/api/matches?window=20&cross_college=${crossCollege}`),
        api.get<RequestsList>("/api/requests"),
        api.get<Trip[]>("/api/trips"),
      ]);
      setAreas(areaList);
      setData(matches);
      setRequests(reqs);
      const t = trips[0] ?? null;
      setActiveTrip(t);
      if (t) {
        setTripForm({
          pickup_area: t.pickup_area,
          pickup_lat: "",
          pickup_lng: "",
          drop_area: t.drop_area,
          drop_lat: "",
          drop_lng: "",
          departure_time: t.departure_time,
          days_of_week: t.days_of_week.length ? t.days_of_week : ["Mon", "Tue", "Wed", "Thu", "Fri"],
        });
      } else if (user) {
        setTripForm((f) => ({
          ...f,
          pickup_area: user.home_area,
          drop_area: user.college_short_name || user.college,
          departure_time: user.usual_departure,
        }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load matches");
    } finally {
      setLoading(false);
    }
  }, [user, crossCollege]);

  useEffect(() => {
    load();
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
        drop_area: tripForm.drop_area || "Sir MVIT Campus (Nellukunte)",
        drop_lat: tripForm.drop_lat ? Number(tripForm.drop_lat) : undefined,
        drop_lng: tripForm.drop_lng ? Number(tripForm.drop_lng) : undefined,
        departure_time: tripForm.departure_time,
        days_of_week: tripForm.days_of_week,
      });
      toast.success("Trip updated — matches recalculated!");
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
        message: message || undefined,
      });
      toast.success(`Request sent to ${selected.display_name}`);
      setSelected(null);
      setMessage("");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send request");
    } finally {
      setSending(false);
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
      toast.success(`Blocked ${match.display_name}. They won't appear in your matches.`);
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

  return (
    <>
      <PageHeader
        title="Trips & Carpool Matches"
        description="Scoped to your college by default (pickup <= 2 km, drop <= 2 km, ±20 min, same direction, 40/40/20 score)."
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs">
            <span>Cross-college corridor</span>
            <Switch checked={crossCollege} onCheckedChange={setCrossCollege} />
          </div>
          <Button variant="outline" size="sm" onClick={load}>
            <RefreshCw className="size-4" /> Refresh
          </Button>
        </div>
      </PageHeader>

      {data && !data.viewer_verified && (
        <Card className="mb-4 border-amber-500/40 bg-amber-500/10">
          <CardContent className="flex items-start gap-2.5 p-3.5 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>
              Your account is marked <strong>Unverified</strong> (signed up with a
              personal email). You only match with users who selected the same
              college, and unverified matches display an Unverified label.
            </span>
          </CardContent>
        </Card>
      )}

      {/* Trip editor */}
      <Card className="mb-4">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <MapPin className="size-4 text-teal-600" /> Your active trip
          </CardTitle>
          <CardDescription>
            Pick a pickup area (or optional lat/lng pin), drop destination (default Sir MVIT), departure time and days of week.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={saveTrip} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <Label>Pickup area</Label>
                <Select
                  value={tripForm.pickup_area}
                  onValueChange={(v) =>
                    setTripForm((f) => ({ ...f, pickup_area: v }))
                  }
                >
                  <SelectTrigger>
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
              <div className="space-y-1.5">
                <Label>Drop area (default: your college)</Label>
                <Select
                  value={tripForm.drop_area}
                  onValueChange={(v) =>
                    setTripForm((f) => ({ ...f, drop_area: v }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={user?.college_short_name || "Your college"} />
                  </SelectTrigger>
                  <SelectContent>
                    {user && (
                      <SelectItem value={user.college_short_name || user.college}>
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
              <div className="space-y-1.5">
                <Label htmlFor="trip-dep">Departure time</Label>
                <Input
                  id="trip-dep"
                  type="time"
                  value={tripForm.departure_time}
                  onChange={(e) =>
                    setTripForm((f) => ({ ...f, departure_time: e.target.value }))
                  }
                />
              </div>
              <div className="flex items-end">
                <Button type="submit" className="w-full" disabled={savingTrip}>
                  {savingTrip && <Loader2 className="size-4 animate-spin" />}
                  Save trip &amp; match
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-muted-foreground mr-1">Days:</span>
                {WEEKDAYS.map((day) => {
                  const active = tripForm.days_of_week.includes(day);
                  return (
                    <Button
                      key={day}
                      type="button"
                      size="sm"
                      variant={active ? "default" : "outline"}
                      className="h-7 px-2.5 text-xs"
                      onClick={() => toggleDay(day)}
                    >
                      {day}
                    </Button>
                  );
                })}
              </div>
              {activeTrip && (
                <span className="text-xs text-muted-foreground">
                  Active: {activeTrip.pickup_area} → {activeTrip.drop_area} @{" "}
                  {formatClock(activeTrip.departure_time)}
                </span>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-52 rounded-xl" />
          ))}
        </div>
      ) : error || !data || !requests ? (
        <EmptyState
          icon={RefreshCw}
          title="Could not load carpool matches"
          description={error ?? "Something went wrong."}
          action={<Button onClick={load}>Retry</Button>}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card>
              <CardContent className="flex items-center gap-3 p-4">
                <span className="flex size-10 items-center justify-center rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-300">
                  <Users className="size-5" />
                </span>
                <div>
                  <p className="text-2xl font-bold">{data.count}</p>
                  <p className="text-xs text-muted-foreground">
                    classmates matching your trip
                  </p>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-3 p-4">
                <span className="flex size-10 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-300">
                  <ShieldCheck className="size-5" />
                </span>
                <div>
                  <p className="text-2xl font-bold">{data.cluster_count}</p>
                  <p className="text-xs text-muted-foreground">
                    DBSCAN pickup clusters
                  </p>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-3 p-4">
                <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">
                  <Clock className="size-5" />
                </span>
                <div>
                  <p className="text-2xl font-bold">
                    {inr(data.per_person_cost)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    per person ({inr(data.cab_total)} cab ÷ {data.seats || 1})
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <Tabs defaultValue="matches" className="mt-4">
            <TabsList>
              <TabsTrigger value="matches">
                Matches ({data.count})
              </TabsTrigger>
              <TabsTrigger value="requests">
                My requests
                {pendingIncoming.length > 0 && (
                  <Badge className="ml-1.5 bg-amber-500 px-1.5 text-[10px] text-white">
                    {pendingIncoming.length}
                  </Badge>
                )}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="matches" className="mt-3">
              {data.matches.length === 0 ? (
                <EmptyState
                  icon={Users}
                  title="No classmates matched yet"
                  description="Try adjusting your pickup area, drop area, or departure time above (±20 min, <=2 km pickup & drop)."
                />
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {data.matches.map((match) => (
                    <MatchCard
                      key={match.user_id}
                      match={match}
                      onRequest={(m) => {
                        setSelected(m);
                        setMessage(
                          `Hi ${m.display_name.split(" ")[0]}! We both leave ${m.home_area} around ${formatClock(
                            m.departure_time
                          )}. Want to share a cab to ${m.drop_area}?`
                        );
                      }}
                      onReport={(m) => setReportTarget(m)}
                      onBlock={handleBlock}
                    />
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="requests" className="mt-3 space-y-5">
              <div>
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <Send className="size-4 text-teal-600" /> Incoming
                </h3>
                {requests.incoming.length === 0 ? (
                  <EmptyState
                    icon={Send}
                    title="No incoming requests"
                    description="When a classmate asks to join your carpool, it will appear here."
                  />
                ) : (
                  <div className="space-y-2">
                    {requests.incoming.map((req) => (
                      <Card key={req.id}>
                        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold">
                                {req.from_name}
                              </p>
                              {req.from_verified ? (
                                <BadgeCheck className="size-4 text-teal-600" />
                              ) : (
                                <Badge variant="secondary" className="text-[10px]">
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
                              {req.from_area} → {req.to_area} ·{" "}
                              {new Date(req.created_at).toLocaleDateString()}
                            </p>
                            {req.partner_phone && (
                              <p className="mt-1 flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-300">
                                <Phone className="size-3" /> {req.partner_phone}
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
                                disabled={respondingId === req.id}
                                onClick={() => respond(req, "accepted")}
                              >
                                {respondingId === req.id ? (
                                  <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                  <Check className="size-3.5" />
                                )}
                                Accept
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={respondingId === req.id}
                                onClick={() => respond(req, "declined")}
                              >
                                <X className="size-3.5" /> Decline
                              </Button>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <Send className="size-4 text-blue-600" /> Sent by you
                </h3>
                {requests.outgoing.length === 0 ? (
                  <EmptyState
                    icon={Send}
                    title="No sent requests"
                    description="Request to join a carpool from the Matches tab."
                  />
                ) : (
                  <div className="space-y-2">
                    {requests.outgoing.map((req) => (
                      <Card key={req.id}>
                        <CardContent className="flex items-center justify-between gap-3 p-4">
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
                              {req.from_area} → {req.to_area} ·{" "}
                              {new Date(req.created_at).toLocaleDateString()}
                            </p>
                            {req.partner_phone && (
                              <p className="mt-1 flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-300">
                                <Phone className="size-3" /> {req.partner_phone}
                              </p>
                            )}
                            {req.message && (
                              <p className="mt-1 text-xs italic text-muted-foreground">
                                “{req.message}”
                              </p>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
              </div>
            </TabsContent>
          </Tabs>
        </>
      )}

      {/* Request dialog */}
      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request to carpool</DialogTitle>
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
            <Button variant="outline" onClick={() => setSelected(null)}>
              Cancel
            </Button>
            <Button onClick={sendRequest} disabled={sending}>
              {sending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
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
            <Button variant="outline" onClick={() => setReportTarget(null)}>
              Cancel
            </Button>
            <Button onClick={submitReport} disabled={reporting}>
              {reporting && <Loader2 className="size-4 animate-spin" />}
              Submit report
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

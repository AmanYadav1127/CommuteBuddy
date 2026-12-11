"use client";

import {
  Car,
  Check,
  Clock,
  CloudRain,
  Compass,
  Flag,
  IndianRupee,
  Loader2,
  MapPin,
  MessageSquare,
  Plus,
  RefreshCw,
  Route,
  Send,
  ShieldCheck,
  Sparkles,
  Timer,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { toast } from "sonner";

import { AreaAutocomplete } from "@/components/area-autocomplete";
import { useAuth } from "@/components/auth-provider";
import { DataBadge } from "@/components/data-badge";
import { DlVerificationModal } from "@/components/dl-verification-modal";
import { EmptyState } from "@/components/empty-state";
import { FareBreakdownBox } from "@/components/fare-breakdown";
import { MatchCard } from "@/components/match-card";
import { ModeIcon } from "@/components/mode-icon";
import { PageHeader } from "@/components/page-header";
import { ReportDialog } from "@/components/report-dialog";
import { TodayActiveRides } from "@/components/today-active-rides";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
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
import { SplitFlap } from "@/components/ui/split-flap";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import {
  addDaysIso,
  formatClock,
  formatDateLabel,
  inr,
  todayIsoLocal,
} from "@/lib/format";
import type {
  Area,
  BestTimeResponse,
  Match,
  MatchResponse,
  PublishedRide,
  PublishedRidesResponse,
  RequestsList,
  RouteCompareResponse,
  RouteOption,
} from "@/lib/types";
import { cn } from "@/lib/utils";

const TAG_STYLES: Record<string, string> = {
  cheapest: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  fastest: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  balanced: "bg-[var(--lime)] text-[var(--lime-ink)] font-bold",
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const VEHICLE_MAX_SEATS: Record<string, number> = {
  bike: 1,
  auto: 3,
  cab: 4,
  car: 4,
};

function nowHHMMLocal(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function isSamePlace(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
const SHARED_TILTS = [-1.6, 0.8, -1.0];
const SOLO_TILTS = [-1.2, 1.4, -0.8];

function todayIso() {
  return todayIsoLocal();
}

function mapRouteModeToVehicle(mode: string): "car" | "cab" | "auto" | "bike" {
  if (mode === "auto") return "auto";
  if (mode === "bike") return "bike";
  if (mode === "cab") return "cab";
  return "car";
}

function CommuteHubInner() {
  const { user, refresh } = useAuth();
  const [dlModalOpen, setDlModalOpen] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState<string>(
    initialTab === "matches" || initialTab === "best-time" ? initialTab : "routes"
  );

  useEffect(() => {
    const tab = searchParams.get("tab");
    setActiveTab(tab === "matches" || tab === "best-time" ? tab : "routes");
  }, [searchParams]);

  const handleTabChange = (nextTab: string) => {
    setActiveTab(nextTab);
    router.replace(
      nextTab === "routes" ? "/planner" : `/planner?tab=${nextTab}`,
      { scroll: false }
    );
  };

  const [areas, setAreas] = useState<Area[]>([]);
  const [form, setForm] = useState({
    home_area: "",
    destination_area: "",
    departure_time: nowHHMMLocal(),
    date: todayIso(),
    rain: false,
  });

  // Route Planner state
  const [result, setResult] = useState<RouteCompareResponse | null>(null);
  const [compareSeq, setCompareSeq] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Carpool Matches & Requests state
  const [crossCollege, setCrossCollege] = useState(true);
  const [includeUnverified, setIncludeUnverified] = useState(false);
  const [matchesData, setMatchesData] = useState<MatchResponse | null>(null);
  const [publishedData, setPublishedData] = useState<PublishedRidesResponse | null>(null);
  const [requestsData, setRequestsData] = useState<RequestsList | null>(null);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [selectedMatch, setSelectedMatch] = useState<Match | null>(null);
  const [selectedRide, setSelectedRide] = useState<PublishedRide | null>(null);
  const [reportRideTarget, setReportRideTarget] = useState<PublishedRide | null>(null);
  const [editPriceRide, setEditPriceRide] = useState<PublishedRide | null>(null);
  const [editPriceValue, setEditPriceValue] = useState("");
  const [savingPrice, setSavingPrice] = useState(false);
  const [activeRidesKey, setActiveRidesKey] = useState(0);
  const [reqDate, setReqDate] = useState(todayIsoLocal());
  const [reqMessage, setReqMessage] = useState("");
  const [ackFareTerms, setAckFareTerms] = useState(false);
  const [sendingReq, setSendingReq] = useState(false);
  const [respondingId, setRespondingId] = useState<number | null>(null);

  // Create / Offer Ride Dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [creatingRide, setCreatingRide] = useState(false);
  const [rideForm, setRideForm] = useState({
    role: "driver" as "driver" | "rider",
    pickup_area: "",
    drop_area: "",
    departure_time: nowHHMMLocal(),
    vehicle_type: "car" as "car" | "cab" | "auto" | "bike",
    seats_available: "3",
    fuel_cost: "120",
    repeat_mode: "single" as "single" | "daily" | "weekdays",
    ride_date: todayIsoLocal(),
    start_date: todayIsoLocal(),
    end_date: addDaysIso(todayIsoLocal(), 14),
    days_of_week: ["Mon", "Tue", "Wed", "Thu", "Fri"],
  });

  // Best Time to Leave state
  const [bestTimeData, setBestTimeData] = useState<BestTimeResponse | null>(null);
  const [bestTimeLoading, setBestTimeLoading] = useState(false);
  const [bestTimeError, setBestTimeError] = useState<string | null>(null);

  const lastUserIdRef = useRef<number | null>(null);

  useEffect(() => {
    api.get<Area[]>("/api/areas").then(setAreas).catch(() => undefined);
  }, []);

  const loadMatchesAndRequests = useCallback(
    async (
      cross: boolean,
      origin?: string,
      destination?: string,
      allowUnverified: boolean = false,
      targetDate?: string,
      targetTime?: string
    ) => {
      setMatchesLoading(true);
      try {
        const params = new URLSearchParams({
          window: "30",
          cross_college: String(cross),
          include_unverified: String(allowUnverified),
          posted_only: "true",
        });
        if (origin) params.set("origin", origin);
        if (destination) params.set("destination", destination);
        if (targetDate) params.set("date", targetDate);
        if (targetTime) params.set("time", targetTime);

        const pubParams = new URLSearchParams({
          cross_college: String(cross),
          include_unverified: String(allowUnverified),
        });
        if (origin) pubParams.set("origin", origin);
        if (destination) pubParams.set("destination", destination);
        if (targetDate) pubParams.set("date", targetDate);

        const [mRes, pRes, rRes] = await Promise.all([
          api.get<MatchResponse>(`/api/matches?${params.toString()}`),
          api.get<PublishedRidesResponse>(`/api/trips/published?${pubParams.toString()}`).catch(() => null),
          api.get<RequestsList>("/api/requests").catch(() => null),
        ]);
        setMatchesData(mRes);
        if (pRes) setPublishedData(pRes);
        if (rRes) setRequestsData(rRes);
      } catch {
        // handled gracefully in empty state
      } finally {
        setMatchesLoading(false);
      }
    },
    []
  );

  const runBestTimeOnly = useCallback(
    async (origin: string, destination: string, date: string, departure: string, rain: boolean) => {
      if (!origin.trim() || !destination.trim()) return;
      setBestTimeLoading(true);
      setBestTimeError(null);
      try {
        const bestRes = await api.post<BestTimeResponse>("/api/ml/best-time", {
          origin_area: origin,
          destination_area: destination,
          date,
          usual_departure: departure,
          rain,
        });
        setBestTimeData(bestRes);
      } catch (err) {
        setBestTimeError(
          err instanceof Error ? err.message : "Could not load departure prediction"
        );
      } finally {
        setBestTimeLoading(false);
      }
    },
    []
  );

  const runAll = useCallback(async (payload: typeof form) => {
    if (!payload.home_area) {
      toast.error("Choose an origin area first");
      return;
    }
    setLoading(true);
    setBestTimeLoading(true);
    setError(null);
    setBestTimeError(null);
    try {
      const [routeRes, bestRes] = await Promise.all([
        api.post<RouteCompareResponse>("/api/route/compare", {
          home_area: payload.home_area,
          destination_area: payload.destination_area,
          departure_time: payload.departure_time,
          rain: payload.rain,
        }),
        api
          .post<BestTimeResponse>("/api/ml/best-time", {
            origin_area: payload.home_area,
            destination_area: payload.destination_area,
            date: payload.date,
            usual_departure: payload.departure_time,
            rain: payload.rain,
          })
          .catch((err) => {
            setBestTimeError(
              err instanceof Error ? err.message : "Could not load departure prediction"
            );
            return null;
          }),
      ]);
      setResult(routeRes);
      setCompareSeq((s) => s + 1);
      if (bestRes) setBestTimeData(bestRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not compare routes");
    } finally {
      setLoading(false);
      setBestTimeLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user && lastUserIdRef.current !== user.id) {
      lastUserIdRef.current = user.id;
      const nowTime = nowHHMMLocal();
      const initial = {
        home_area: user.home_area,
        destination_area: "",
        departure_time: nowTime,
        date: todayIso(),
        rain: false,
      };
      setForm(initial);
      setRideForm((rf) => ({
        ...rf,
        pickup_area: user.home_area,
        drop_area: "",
        departure_time: nowTime,
      }));
      loadMatchesAndRequests(
        crossCollege,
        initial.home_area,
        initial.destination_area,
        includeUnverified,
        initial.date,
        initial.departure_time
      );
    }
  }, [user, loadMatchesAndRequests, crossCollege, includeUnverified]);

  useEffect(() => {
    if (user && form.home_area) {
      loadMatchesAndRequests(
        crossCollege,
        form.home_area,
        form.destination_area,
        includeUnverified,
        form.date,
        form.departure_time
      );
    }
  }, [
    crossCollege,
    includeUnverified,
    user,
    form.home_area,
    form.destination_area,
    form.date,
    form.departure_time,
    loadMatchesAndRequests,
  ]);

  useEffect(() => {
    if (
      activeTab === "best-time" &&
      !bestTimeData &&
      !bestTimeLoading &&
      !bestTimeError &&
      user &&
      (form.home_area || user.home_area)
    ) {
      const origin = form.home_area || user.home_area;
      const dest = form.destination_area || user.college;
      if (origin && dest && !isSamePlace(origin, dest)) {
        runBestTimeOnly(origin, dest, form.date, form.departure_time, form.rain);
      }
    }
  }, [
    activeTab,
    bestTimeData,
    bestTimeLoading,
    bestTimeError,
    user,
    form.home_area,
    form.destination_area,
    form.date,
    form.departure_time,
    form.rain,
    runBestTimeOnly,
  ]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!form.home_area.trim() || !form.destination_area.trim()) {
      toast.error("Please select both Origin and Destination");
      return;
    }
    if (isSamePlace(form.home_area, form.destination_area)) {
      toast.error("Origin and Destination cannot be the same");
      return;
    }
    if (form.date === todayIsoLocal() && form.departure_time < nowHHMMLocal()) {
      toast.error("Departure time cannot be in the past for today's date");
      return;
    }
    runAll(form);
    loadMatchesAndRequests(
      crossCollege,
      form.home_area,
      form.destination_area,
      includeUnverified,
      form.date,
      form.departure_time
    );
  }

  function openCreateRide(opts?: {
    mode?: string;
    seats?: number;
    cost?: number;
    role?: "driver" | "rider";
  }) {
    const today = todayIsoLocal();
    const chosenDate = form.date >= today ? form.date : today;
    const vehicleType = opts?.mode ? mapRouteModeToVehicle(opts.mode) : "car";
    const maxSeats = VEHICLE_MAX_SEATS[vehicleType] ?? 4;
    const initialSeats = Math.min(opts?.seats ?? Math.min(3, maxSeats), maxSeats);
    setRideForm({
      role: opts?.role ?? "driver",
      pickup_area: form.home_area || user?.home_area || "",
      drop_area: form.destination_area || "",
      departure_time: form.departure_time || user?.usual_departure || "08:15",
      vehicle_type: vehicleType,
      seats_available: String(initialSeats),
      fuel_cost: String(Math.round(opts?.cost ?? 120)),
      repeat_mode: "single",
      ride_date: chosenDate,
      start_date: chosenDate,
      end_date: addDaysIso(chosenDate, 14),
      days_of_week: ["Mon", "Tue", "Wed", "Thu", "Fri"],
    });
    setCreateOpen(true);
  }

  async function saveRide(event: React.FormEvent) {
    event.preventDefault();
    if (!rideForm.pickup_area || !rideForm.drop_area) {
      toast.error("Please select both From and To locations");
      return;
    }
    if (isSamePlace(rideForm.pickup_area, rideForm.drop_area)) {
      toast.error("From and To locations cannot be the same");
      return;
    }
    const today = todayIsoLocal();
    const nowTime = nowHHMMLocal();
    if (rideForm.repeat_mode === "single") {
      if (!rideForm.ride_date || rideForm.ride_date < today) {
        toast.error("Past dates are not allowed. Choose today or a future date.");
        return;
      }
      if (rideForm.ride_date === today && rideForm.departure_time < nowTime) {
        toast.error("Departure time cannot be in the past for today's ride.");
        return;
      }
    } else {
      if (!rideForm.start_date || rideForm.start_date < today || rideForm.end_date < today) {
        toast.error("Past dates are not allowed for repeating rides.");
        return;
      }
      if (rideForm.start_date === today && rideForm.departure_time < nowTime) {
        toast.error("Departure time cannot be in the past for today's start date.");
        return;
      }
      if (rideForm.end_date < rideForm.start_date) {
        toast.error("End date must be on or after start date.");
        return;
      }
    }
    setCreatingRide(true);
    try {
      await api.post("/api/trips", {
        pickup_area: rideForm.pickup_area,
        drop_area: rideForm.drop_area,
        departure_time: rideForm.departure_time,
        repeat_mode: rideForm.repeat_mode,
        ride_date: rideForm.repeat_mode === "single" ? rideForm.ride_date : undefined,
        start_date: rideForm.repeat_mode !== "single" ? rideForm.start_date : undefined,
        end_date: rideForm.repeat_mode !== "single" ? rideForm.end_date : undefined,
        days_of_week:
          rideForm.repeat_mode === "daily"
            ? WEEKDAYS
            : rideForm.days_of_week.length
              ? rideForm.days_of_week
              : ["Mon", "Tue", "Wed", "Thu", "Fri"],
        role: rideForm.role,
        vehicle_type: rideForm.vehicle_type,
        seats_available: Number(rideForm.seats_available) || 1,
        fuel_cost: rideForm.fuel_cost ? Number(rideForm.fuel_cost) : undefined,
      });
      toast.success(
        rideForm.repeat_mode === "single"
          ? `Ride published for ${formatDateLabel(rideForm.ride_date)}!`
          : `Repeating ride published (${rideForm.start_date} → ${rideForm.end_date})!`
      );
      setCreateOpen(false);
      setActiveTab("matches");
      setActiveRidesKey((k) => k + 1);
      window.dispatchEvent(new Event("cb-refresh-notifications"));
      loadMatchesAndRequests(
        crossCollege,
        form.home_area,
        form.destination_area,
        includeUnverified,
        form.date,
        form.departure_time
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save ride");
    } finally {
      setCreatingRide(false);
    }
  }

  async function saveRidePrice(event: React.FormEvent) {
    event.preventDefault();
    if (!editPriceRide) return;
    const cost = Number(editPriceValue);
    if (!Number.isFinite(cost) || cost < 0 || cost > 5000) {
      toast.error("Please enter a valid fare between ₹0 and ₹5000");
      return;
    }
    setSavingPrice(true);
    try {
      await api.patch(`/api/trips/${editPriceRide.trip_id}`, { fuel_cost: cost });
      toast.success("Ride price updated");
      setEditPriceRide(null);
      setActiveRidesKey((k) => k + 1);
      if (form.home_area && form.destination_area && !isSamePlace(form.home_area, form.destination_area)) {
        runAll(form);
      }
      loadMatchesAndRequests(
        crossCollege,
        form.home_area,
        form.destination_area,
        includeUnverified,
        form.date,
        form.departure_time
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update price");
    } finally {
      setSavingPrice(false);
    }
  }

  async function sendCarpoolRequest() {
    const targetUserId = selectedMatch?.user_id ?? selectedRide?.user_id;
    const targetName = selectedMatch?.display_name ?? selectedRide?.publisher_name;
    const targetTripId = selectedMatch?.trip_id ?? selectedRide?.trip_id;
    const isOtherCol = selectedMatch?.is_other_college ?? selectedRide?.is_other_college ?? false;
    const isVerified = selectedMatch?.verified ?? selectedRide?.verified ?? true;
    const chosenDate = reqDate || selectedMatch?.ride_date || selectedRide?.ride_date || form.date || todayIsoLocal();

    if (!targetUserId || !ackFareTerms) return;
    if (chosenDate < todayIsoLocal()) {
      toast.error("Cannot request a ride in the past");
      return;
    }
    setSendingReq(true);
    try {
      await api.post("/api/requests", {
        to_user_id: targetUserId,
        trip_id: targetTripId ?? undefined,
        ride_date: chosenDate,
        allow_cross_college: isOtherCol,
        allow_unverified: includeUnverified || !isVerified,
        message: reqMessage.trim() || "Hey! Would love to share the commute.",
      });
      toast.success(`Request sent to ${targetName} for ${formatDateLabel(chosenDate)}`);
      setSelectedMatch(null);
      setSelectedRide(null);
      setAckFareTerms(false);
      setReqMessage("");
      loadMatchesAndRequests(
        crossCollege,
        form.home_area,
        form.destination_area,
        includeUnverified,
        form.date,
        form.departure_time
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send request");
    } finally {
      setSendingReq(false);
    }
  }

  async function respondRequest(requestId: number, action: "accept" | "decline") {
    setRespondingId(requestId);
    try {
      await api.post(`/api/requests/${requestId}/respond`, {
        status: action === "accept" ? "accepted" : "declined",
      });
      toast.success(
        action === "accept" ? "Ride request accepted!" : "Ride request declined."
      );
      loadMatchesAndRequests(
        crossCollege,
        form.home_area,
        form.destination_area,
        includeUnverified,
        form.date,
        form.departure_time
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
    } finally {
      setRespondingId(null);
    }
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

  const pendingIncoming =
    requestsData?.incoming.filter((r) => r.status === "pending") ?? [];

  const boardTop = bestTimeData ? `LEAVE ${bestTimeData.best_time}` : "LEAVE --:--";
  const boardBottom = bestTimeData
    ? bestTimeData.savings_minutes > 0
      ? `SAVE ${bestTimeData.savings_minutes} MIN`
      : "ALREADY BEST"
    : "CHECKING";

  return (
    <div className="space-y-6">
      <PageHeader title="Commute Hub">
        <Button
          type="button"
          onClick={() => openCreateRide()}
          className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)] hover:opacity-90"
        >
          <Plus className="size-4" aria-hidden="true" />
          Create / Offer Ride
        </Button>
      </PageHeader>

      {/* Shared Query Bar */}
      <GlassCard>
        <form
          onSubmit={submit}
          className="grid items-end gap-3.5 sm:grid-cols-2 lg:grid-cols-12"
        >
          <div className="min-w-0 space-y-1.5 lg:col-span-3">
            <Label htmlFor="planner-origin">Origin</Label>
            <AreaAutocomplete
              id="planner-origin"
              areas={areas}
              value={form.home_area}
              onChange={(v) => setForm((f) => ({ ...f, home_area: v }))}
              placeholder="City, bus stop, or pin code..."
            />
          </div>

          <div className="min-w-0 space-y-1.5 lg:col-span-3">
            <Label htmlFor="planner-dest">Destination</Label>
            <AreaAutocomplete
              id="planner-dest"
              areas={areas}
              value={form.destination_area}
              onChange={(v) => setForm((f) => ({ ...f, destination_area: v }))}
              extraOption={
                user
                  ? {
                      value: user.college,
                      label: user.college_short_name
                        ? `${user.college_short_name} (Campus)`
                        : user.college,
                      sublabel: "Campus",
                      searchTerms: [user.college, user.college_short_name || ""],
                    }
                  : null
              }
              placeholder="Campus, area, or pin code..."
            />
          </div>

          <div className="space-y-1.5 lg:col-span-2">
            <Label htmlFor="planner-date">Date</Label>
            <Input
              id="planner-date"
              type="date"
              min={todayIsoLocal()}
              className="h-10 w-full rounded-xl"
              value={form.date}
              onChange={(e) => {
                const val = e.target.value;
                if (val && val < todayIsoLocal()) {
                  toast.error("Past dates are not allowed");
                  return;
                }
                setForm((f) => ({ ...f, date: val || todayIsoLocal() }));
              }}
            />
          </div>

          <div className="space-y-1.5 lg:col-span-2">
            <Label htmlFor="departure">Time</Label>
            <Input
              id="departure"
              type="time"
              min={form.date === todayIsoLocal() ? nowHHMMLocal() : undefined}
              className="h-10 w-full rounded-xl"
              value={form.departure_time}
              onChange={(e) =>
                setForm((f) => ({ ...f, departure_time: e.target.value }))
              }
            />
          </div>

          <div className="flex items-center justify-between gap-2 sm:col-span-2 lg:col-span-2">
            <div className="flex items-center gap-1.5 rounded-xl border border-border bg-background/60 px-2.5 py-2">
              <CloudRain className="size-4 text-sky-400" aria-hidden="true" />
              <Switch
                aria-label="Toggle rainy day traffic"
                checked={form.rain}
                onCheckedChange={(v) => {
                  const next = { ...form, rain: v };
                  setForm(next);
                  if (next.home_area && next.destination_area && !isSamePlace(next.home_area, next.destination_area)) {
                    runAll(next);
                  }
                }}
              />
            </div>

            <Button
              type="submit"
              disabled={loading}
              className="h-10 flex-1 rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)] hover:opacity-90"
            >
              {loading ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Route className="size-4" aria-hidden="true" />
              )}
              Update
            </Button>
          </div>
        </form>
      </GlassCard>

      {/* Merged Tabs */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-5">
        <TabsList className="rounded-full">
          <TabsTrigger value="routes" className="gap-1.5 rounded-full">
            <Route className="size-3.5" aria-hidden="true" />
            Route Planner
          </TabsTrigger>
          <TabsTrigger value="matches" className="gap-1.5 rounded-full">
            <Users className="size-3.5" aria-hidden="true" />
            Carpool Matches ({matchesData?.matches.length ?? 0})
            {pendingIncoming.length > 0 && (
              <Badge className="ml-1 rounded-full bg-[var(--lime)] px-1.5 py-0 text-[10px] text-[var(--lime-ink)]">
                {pendingIncoming.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="best-time" className="gap-1.5 rounded-full">
            <Clock className="size-3.5" aria-hidden="true" />
            Best Time to Leave
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: ROUTE PLANNER */}
        <TabsContent value="routes" className="space-y-6">
          {loading && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-56 rounded-[24px]" />
              ))}
            </div>
          )}

          {!loading && error && (
            <EmptyState
              icon={RefreshCw}
              title="Could not compare routes"
              description={error}
              action={
                <Button onClick={() => runAll(form)} className="rounded-full">
                  Retry
                </Button>
              }
            />
          )}

          {!loading && !error && !result && (
            <EmptyState
              icon={Compass}
              title="Plan your trip"
              description="Choose origin, destination, and time above."
            />
          )}

          {!loading && result && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge variant="secondary" className="gap-1 rounded-full">
                  <MapPin className="size-3" aria-hidden="true" /> {result.home_area} →{" "}
                  {user?.college_short_name && result.destination_area === user.college
                    ? user.college_short_name
                    : result.destination_area}
                </Badge>
                <Badge variant="secondary" className="gap-1 rounded-full tabular-nums">
                  <Timer className="size-3" aria-hidden="true" />{" "}
                  {formatClock(result.departure_time)}
                </Badge>
                <Badge variant="secondary" className="rounded-full tabular-nums">
                  {result.distance_km} km
                </Badge>
                <Badge variant="secondary" className="gap-1 rounded-full tabular-nums">
                  <TrendingUp className="size-3" aria-hidden="true" />{" "}
                  {result.traffic_multiplier}× traffic
                </Badge>
              </div>

              <RevealOnScroll>
                <section aria-labelledby="shared-heading" className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2
                      id="shared-heading"
                      className="font-display text-lg uppercase tracking-tight"
                    >
                      Shared rides (click to create or join)
                    </h2>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {sharedOptions.map((option, idx) => {
                      const recommended = option.mode === result.recommended_mode;
                      const perRider = option.per_rider_cost ?? option.cost;
                      return (
                        <div
                          key={`${compareSeq}-${option.mode}`}
                          style={
                            {
                              "--cb-tilt": `${SHARED_TILTS[idx % SHARED_TILTS.length]}deg`,
                            } as CSSProperties
                          }
                          className="cb-tilt"
                        >
                          <GlassCard
                            highlighted={recommended}
                            interactive
                            className="flex h-full flex-col justify-between p-5"
                          >
                            <div className="space-y-3">
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                  <span className="flex size-10 items-center justify-center rounded-2xl bg-[var(--lime)]/15 lime-accent-text">
                                    <ModeIcon mode={option.mode} className="size-5" />
                                  </span>
                                  <div>
                                    <h3 className="font-display text-base uppercase tracking-tight">
                                      {option.label}
                                    </h3>
                                    <p className="text-[11px] text-muted-foreground">
                                      {option.max_riders
                                        ? `Up to ${option.max_riders} riders`
                                        : "Shared"}
                                    </p>
                                  </div>
                                </div>
                                {option.best_for?.[0] && (
                                  <Badge
                                    className={cn(
                                      "rounded-full text-[10px]",
                                      TAG_STYLES[option.best_for[0]] || ""
                                    )}
                                  >
                                    {option.best_for[0]}
                                  </Badge>
                                )}
                              </div>

                              <div className="grid grid-cols-2 gap-2 rounded-2xl bg-secondary/45 p-3">
                                <div>
                                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                                    If full ({option.fare_breakdown?.max_people ?? option.shared_riders ?? option.max_riders} people)
                                  </p>
                                  <p className="font-display text-xl tabular-nums lime-accent-text">
                                    {inr(option.fare_breakdown?.best_case_per_person ?? perRider)} each
                                  </p>
                                  <p className="text-[10px] text-muted-foreground tabular-nums">
                                    Total {inr(option.cost)}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                                    Time
                                  </p>
                                  <p className="font-display text-xl tabular-nums">
                                    {option.time_minutes}m
                                  </p>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                {option.data_badge && (
                                  <DataBadge kind={option.data_badge} />
                                )}
                              </div>
                              {option.fare_breakdown && (
                                <FareBreakdownBox
                                  breakdown={option.fare_breakdown}
                                  fareBadge={option.data_badge || "Estimate"}
                                  compact
                                />
                              )}
                              {option.notes && (
                                <p className="text-[11px] leading-snug text-muted-foreground">
                                  {option.notes}
                                </p>
                              )}
                            </div>

                            <div className="mt-4 flex flex-wrap gap-2">
                              <Button
                                type="button"
                                size="sm"
                                className="flex-1 rounded-full bg-[var(--lime)] text-xs font-bold text-[var(--lime-ink)] hover:opacity-90"
                                onClick={() =>
                                  openCreateRide({
                                    mode: option.mode,
                                    seats: Math.max(1, (option.max_riders ?? 3) - 1),
                                    cost: option.cost,
                                    role: "driver",
                                  })
                                }
                              >
                                <Car className="size-3.5" aria-hidden="true" />
                                Offer Ride
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={(matchesData?.matches.length ?? 0) === 0}
                                className="flex-1 rounded-full text-xs"
                                onClick={() => setActiveTab("matches")}
                              >
                                <Users className="size-3.5" aria-hidden="true" />
                                {(matchesData?.matches.length ?? 0) > 0
                                  ? `Join (${matchesData?.matches.length})`
                                  : "No active rides"}
                              </Button>
                            </div>
                          </GlassCard>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </RevealOnScroll>

              <RevealOnScroll delayMs={60}>
                <section aria-labelledby="solo-heading" className="space-y-3">
                  <h2
                    id="solo-heading"
                    className="font-display text-lg uppercase tracking-tight"
                  >
                    Solo transit
                  </h2>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {soloOptions.map((option, idx) => {
                      const recommended = option.mode === result.recommended_mode;
                      return (
                        <div
                          key={`${compareSeq}-solo-${option.mode}`}
                          style={
                            {
                              "--cb-tilt": `${SOLO_TILTS[idx % SOLO_TILTS.length]}deg`,
                            } as CSSProperties
                          }
                          className="cb-tilt"
                        >
                          <GlassCard
                            highlighted={recommended}
                            className="flex h-full flex-col justify-between p-5"
                          >
                            <div className="space-y-3">
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                  <span className="flex size-10 items-center justify-center rounded-2xl bg-secondary text-foreground">
                                    <ModeIcon mode={option.mode} className="size-5" />
                                  </span>
                                  <div>
                                    <h3 className="font-display text-base uppercase tracking-tight">
                                      {option.label}
                                    </h3>
                                  </div>
                                </div>
                                {option.best_for?.[0] && (
                                  <Badge
                                    className={cn(
                                      "rounded-full text-[10px]",
                                      TAG_STYLES[option.best_for[0]] || ""
                                    )}
                                  >
                                    {option.best_for[0]}
                                  </Badge>
                                )}
                              </div>

                              <div className="grid grid-cols-2 gap-2 rounded-2xl bg-secondary/45 p-3">
                                <div>
                                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                                    Fare
                                  </p>
                                  <p className="font-display flex items-center gap-0.5 text-xl tabular-nums">
                                    <IndianRupee className="size-4" aria-hidden="true" />
                                    {Math.round(option.cost)}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                                    Time
                                  </p>
                                  <p className="font-display text-xl tabular-nums">
                                    {option.time_minutes}m
                                  </p>
                                </div>
                              </div>
                            </div>

                            {option.data_badge && (
                              <div className="mt-3">
                                <DataBadge kind={option.data_badge} />
                              </div>
                            )}
                            {option.notes && (
                              <p className="mt-2 text-xs text-muted-foreground">
                                {option.notes}
                              </p>
                            )}
                          </GlassCard>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </RevealOnScroll>
            </div>
          )}
        </TabsContent>

        {/* TAB 2: CARPOOL MATCHES + CREATE + ACCEPT/DECLINE */}
        <TabsContent value="matches" className="space-y-5">
          {/* Incoming Ride Requests (Accept / Decline) */}
          {pendingIncoming.length > 0 && (
            <GlassCard highlighted className="space-y-3 p-5">
              <h3 className="font-display text-base uppercase tracking-tight">
                Incoming Ride Requests ({pendingIncoming.length})
              </h3>
              <div className="grid gap-3 md:grid-cols-2">
                {pendingIncoming.map((req) => (
                  <div
                    key={req.id}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-background/60 p-3.5"
                  >
                    <div>
                      <p className="text-sm font-semibold">{req.from_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {req.from_area} → {req.to_area}
                      </p>
                      {req.message && (
                        <p className="mt-1.5 text-xs italic text-muted-foreground">
                          &ldquo;{req.message}&rdquo;
                        </p>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        disabled={respondingId === req.id}
                        onClick={() => respondRequest(req.id, "accept")}
                        className="flex-1 rounded-full bg-[var(--lime)] text-xs font-bold text-[var(--lime-ink)]"
                      >
                        <Check className="size-3.5" aria-hidden="true" />
                        Accept
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={respondingId === req.id}
                        onClick={() => respondRequest(req.id, "decline")}
                        className="flex-1 rounded-full text-xs"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                        Decline
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </GlassCard>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg uppercase tracking-tight">
                Active Rides ({matchesData?.matches.length ?? 0})
              </h2>
              {form.home_area && (
                <p className="text-xs text-muted-foreground">
                  Showing posted rides for {form.home_area} →{" "}
                  {user?.college_short_name && form.destination_area === user.college
                    ? user.college_short_name
                    : form.destination_area}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                size="sm"
                onClick={() => openCreateRide()}
                className="rounded-full bg-[var(--lime)] text-xs font-bold text-[var(--lime-ink)]"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                Create / Offer Ride
              </Button>
              <div className="flex items-center gap-2 rounded-full border border-border bg-secondary/40 px-3.5 py-1.5 text-xs">
                <span>Cross-college</span>
                <Switch
                  aria-label="Toggle cross-college matches"
                  checked={crossCollege}
                  onCheckedChange={setCrossCollege}
                />
              </div>
              {user?.verified && (
                <div className="flex items-center gap-2 rounded-full border border-border bg-secondary/40 px-3.5 py-1.5 text-xs">
                  <span>Include unverified</span>
                  <Switch
                    aria-label="Include unverified commuters"
                    checked={includeUnverified}
                    onCheckedChange={setIncludeUnverified}
                  />
                </div>
              )}
            </div>
          </div>

          {matchesLoading ? (
            <div className="grid gap-4 md:grid-cols-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-36 rounded-[24px]" />
              ))}
            </div>
          ) : !matchesData || matchesData.matches.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No matching riders right now"
              description="Create a ride or enable cross-college matches."
              action={
                <Button
                  type="button"
                  onClick={() => openCreateRide()}
                  className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
                >
                  <Plus className="size-4" aria-hidden="true" />
                  Create Ride
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {matchesData.matches.map((match) => (
                <MatchCard
                  key={match.user_id}
                  match={match}
                  onRequest={(m) => {
                    setSelectedRide(null);
                    setSelectedMatch(m);
                    setAckFareTerms(false);
                    setReqDate(m.ride_date || form.date || todayIsoLocal());
                    setReqMessage(
                      `Hi ${m.display_name.split(" ")[0]}, heading from ${m.home_area} around ${formatClock(m.departure_time)}. Want to share a ride?`
                    );
                  }}
                />
              ))}
            </div>
          )}
          {/* Published Rides Matching Selected Route */}
          {(() => {
            const relevantRides = publishedData
              ? publishedData.rides.filter(
                  (r) => !form.home_area.trim() || r.matches_user_origin
                )
              : [];
            if (relevantRides.length === 0) return null;
            return (
              <div className="space-y-3 pt-2">
                <div>
                  <h3 className="font-display text-base uppercase tracking-tight">
                    Published Rides to{" "}
                    {user?.college_short_name &&
                    publishedData?.destination === user.college
                      ? user.college_short_name
                      : publishedData?.destination}{" "}
                    ({relevantRides.length})
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Showing rides matching your selected origin and destination.
                  </p>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  {relevantRides.map((ride) => (
                  <GlassCard
                    key={ride.trip_id}
                    highlighted={ride.role === "driver"}
                    className="flex flex-col justify-between gap-3 p-4"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-display text-sm uppercase tracking-tight">
                          {ride.publisher_name}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          <Badge
                            className={cn(
                              "rounded-full text-[10px]",
                              ride.role === "driver"
                                ? "bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
                                : "bg-secondary text-foreground"
                            )}
                          >
                            {ride.role === "driver"
                              ? `Offering ${ride.seats_available} seat${ride.seats_available > 1 ? "s" : ""}`
                              : "Looking for ride"}
                          </Badge>
                          {ride.matches_user_origin && (
                            <Badge variant="secondary" className="rounded-full text-[10px]">
                              Same origin corridor
                            </Badge>
                          )}
                          {ride.is_recurring && (
                            <Badge variant="outline" className="rounded-full text-[10px]">
                              Repeating
                            </Badge>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-foreground">
                        {ride.pickup_area} → {ride.drop_area} ·{" "}
                        <strong className="tabular-nums">
                          {ride.ride_date ? `${formatDateLabel(ride.ride_date)} · ` : ""}
                          {formatClock(ride.departure_time)}
                        </strong>
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {ride.branch} · Sem {ride.semester}
                        {ride.vehicle_type ? ` · ${ride.vehicle_type.toUpperCase()}` : ""}
                      </p>
                      {ride.fare_breakdown && (
                        <FareBreakdownBox
                          breakdown={ride.fare_breakdown}
                          fareBadge={ride.fare_badge || "Estimate"}
                          compact
                        />
                      )}
                      {ride.partner_phone && ride.request_status === "accepted" && (
                        <p className="text-xs font-semibold lime-accent-text">
                          Contact: {ride.partner_phone}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5">
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Report ${ride.publisher_name}`}
                          title="Report user"
                          onClick={() => setReportRideTarget(ride)}
                          className="rounded-full"
                        >
                          <Flag className="size-3.5" aria-hidden="true" />
                        </Button>
                        <span className="text-[11px] text-muted-foreground">
                          {ride.is_recurring && ride.start_date && ride.end_date
                            ? `${ride.days_of_week.join(", ")} · ${formatDateLabel(ride.start_date)} – ${formatDateLabel(ride.end_date)}`
                            : ride.ride_date
                              ? formatDateLabel(ride.ride_date)
                              : ride.days_of_week.join(", ")}
                        </span>
                      </div>
                      {ride.user_id === user?.id ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditPriceRide(ride);
                            setEditPriceValue(
                              String(Math.round(ride.fare_breakdown?.total_fare ?? 120))
                            );
                          }}
                          className="h-8 rounded-full px-3 text-xs"
                        >
                          <IndianRupee className="size-3" aria-hidden="true" />
                          Edit Price
                        </Button>
                      ) : ride.request_status === "accepted" ? (
                        <div className="flex items-center gap-2">
                          <Badge className="rounded-full bg-emerald-600 text-[10px] text-white">
                            Accepted
                          </Badge>
                          <Button
                            asChild
                            size="sm"
                            className="h-8 rounded-full bg-[var(--lime)] px-3 text-xs font-bold text-[var(--lime-ink)]"
                          >
                            <Link href={ride.chat_id ? `/messages?chatId=${ride.chat_id}` : "/messages"}>
                              <MessageSquare className="size-3" aria-hidden="true" />
                              Chat
                            </Link>
                          </Button>
                        </div>
                      ) : ride.request_status === "pending" ? (
                        <Badge variant="secondary" className="rounded-full text-[10px]">
                          Request Pending
                        </Badge>
                      ) : (
                        <Button
                          size="sm"
                          onClick={() => {
                            setSelectedMatch(null);
                            setSelectedRide(ride);
                            setAckFareTerms(false);
                            setReqDate(ride.ride_date || form.date || todayIsoLocal());
                            setReqMessage(
                              `Hi ${ride.publisher_name.split(" ")[0]}, heading to ${ride.drop_area} around ${formatClock(ride.departure_time)}. Can I join your ride from ${ride.pickup_area}?`
                            );
                          }}
                          className="h-8 rounded-full bg-[var(--lime)] px-3.5 text-xs font-bold text-[var(--lime-ink)]"
                        >
                          <Send className="size-3" aria-hidden="true" />
                          Request Ride
                        </Button>
                      )}
                    </div>
                  </GlassCard>
                ))}
              </div>
            </div>
            );
          })()}
          {/* Today's Active Rides grouped by route */}
          <TodayActiveRides
            key={activeRidesKey}
            origin={form.home_area || user?.home_area}
            destination={form.destination_area || user?.college}
            crossCollege={crossCollege}
            includeUnverified={includeUnverified}
            onRequested={() =>
              loadMatchesAndRequests(
                crossCollege,
                form.home_area,
                form.destination_area,
                includeUnverified
              )
            }
          />
        </TabsContent>

        {/* TAB 3: BEST TIME TO LEAVE */}
        <TabsContent value="best-time" className="space-y-5">
          {bestTimeLoading ? (
            <Skeleton className="h-56 rounded-[24px]" />
          ) : !bestTimeData ? (
            <EmptyState
              icon={Sparkles}
              title={bestTimeError ? "Could not compute Best Time" : "No timing data yet"}
              description={
                bestTimeError ||
                "Select your origin and destination (or use your campus) to compute optimal departure slots."
              }
              action={
                <Button
                  onClick={() => {
                    const origin = form.home_area || user?.home_area || "";
                    const dest = form.destination_area || user?.college || "";
                    if (!origin || !dest) {
                      toast.error("Please select both Origin and Destination first");
                      return;
                    }
                    runBestTimeOnly(origin, dest, form.date, form.departure_time, form.rain);
                  }}
                  className="rounded-full"
                >
                  Calculate Best Time
                </Button>
              }
            />
          ) : (
            <div className="space-y-5">
              <GlassCard highlighted className="p-6">
                <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                  <div className="space-y-2">
                    <SplitFlap lines={[boardTop, boardBottom]} />
                    <p className="text-sm font-semibold lime-accent-text">
                      {boardBottom} · {bestTimeData.best_minutes} min trip
                    </p>
                    {bestTimeData.explanation && (
                      <p className="max-w-xl text-xs leading-relaxed text-muted-foreground">
                        {bestTimeData.explanation}
                      </p>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                    <div className="rounded-2xl bg-secondary/50 p-3">
                      <p className="text-muted-foreground">Best slot</p>
                      <p className="font-display mt-0.5 text-lg tabular-nums">
                        {formatClock(bestTimeData.best_time)}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-secondary/50 p-3">
                      <p className="text-muted-foreground">Usual</p>
                      <p className="font-display mt-0.5 text-lg tabular-nums">
                        {formatClock(form.departure_time)}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-secondary/50 p-3">
                      <p className="text-muted-foreground">Savings</p>
                      <p className="font-display mt-0.5 text-lg tabular-nums">
                        {bestTimeData.savings_minutes} min
                      </p>
                    </div>
                  </div>
                </div>
              </GlassCard>

              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
                {bestTimeData.slots.slice(0, 12).map((slot) => (
                  <GlassCard
                    key={slot.time}
                    highlighted={slot.is_best}
                    className="flex items-center justify-between p-4"
                  >
                    <div>
                      <p className="font-display text-base tabular-nums">
                        {formatClock(slot.time)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {slot.hourly_multiplier}× traffic
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-display text-lg tabular-nums">
                        {slot.predicted_minutes}m
                      </p>
                      {slot.is_best && (
                        <Badge className="rounded-full bg-[var(--lime)] text-[10px] font-bold text-[var(--lime-ink)]">
                          Best
                        </Badge>
                      )}
                    </div>
                  </GlassCard>
                ))}
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Create / Offer Ride Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Create or Offer a Ride</DialogTitle>
          </DialogHeader>
          <form onSubmit={saveRide} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>I want to</Label>
                <Select
                  value={rideForm.role}
                  onValueChange={(v) =>
                    setRideForm((f) => ({ ...f, role: v as "driver" | "rider" }))
                  }
                >
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="driver">Offer a Ride (Host)</SelectItem>
                    <SelectItem value="rider">Join a Ride (Rider)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>How many people (seats)</Label>
                <Select
                  value={rideForm.seats_available}
                  onValueChange={(v) =>
                    setRideForm((f) => ({ ...f, seats_available: v }))
                  }
                >
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from(
                      { length: VEHICLE_MAX_SEATS[rideForm.vehicle_type] ?? 4 },
                      (_, i) => String(i + 1)
                    ).map((n) => (
                      <SelectItem key={n} value={n}>
                        {n} {n === "1" ? "person" : "people"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>From (Origin)</Label>
              <AreaAutocomplete
                areas={areas}
                value={rideForm.pickup_area}
                onChange={(v) => setRideForm((f) => ({ ...f, pickup_area: v }))}
                placeholder="City, bus stop, or pin code..."
              />
            </div>

            <div className="space-y-1.5">
              <Label>To (Destination)</Label>
              <AreaAutocomplete
                areas={areas}
                value={rideForm.drop_area}
                onChange={(v) => setRideForm((f) => ({ ...f, drop_area: v }))}
                extraOption={
                  user
                    ? {
                        value: user.college,
                        label: user.college_short_name
                          ? `${user.college_short_name} (Campus)`
                          : user.college,
                        sublabel: "Campus",
                        searchTerms: [user.college, user.college_short_name || ""],
                      }
                    : null
                }
                placeholder="Campus, area, or pin code..."
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="ride-time">Time</Label>
                <Input
                  id="ride-time"
                  type="time"
                  className="rounded-xl"
                  value={rideForm.departure_time}
                  onChange={(e) =>
                    setRideForm((f) => ({ ...f, departure_time: e.target.value }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label>Vehicle</Label>
                <Select
                  value={rideForm.vehicle_type}
                  onValueChange={(v) => {
                    const nextType = v as "car" | "cab" | "auto" | "bike";
                    const maxSeats = VEHICLE_MAX_SEATS[nextType] ?? 4;
                    setRideForm((f) => ({
                      ...f,
                      vehicle_type: nextType,
                      seats_available: String(
                        Math.min(Number(f.seats_available) || 1, maxSeats)
                      ),
                    }));
                  }}
                >
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="car">Own Car</SelectItem>
                    <SelectItem value="cab">Cab Pool</SelectItem>
                    <SelectItem value="auto">Auto Share</SelectItem>
                    <SelectItem value="bike">Bike</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ride-cost">Total / Fuel (₹)</Label>
                <Input
                  id="ride-cost"
                  type="number"
                  min={0}
                  max={5000}
                  className="rounded-xl"
                  value={rideForm.fuel_cost}
                  onChange={(e) =>
                    setRideForm((f) => ({ ...f, fuel_cost: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-border bg-secondary/30 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>Schedule</Label>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["single", "Single day"],
                      ["daily", "Every day"],
                      ["weekdays", "Pick weekdays"],
                    ] as const
                  ).map(([modeKey, modeLabel]) => {
                    const active = rideForm.repeat_mode === modeKey;
                    return (
                      <button
                        key={modeKey}
                        type="button"
                        onClick={() =>
                          setRideForm((f) => ({ ...f, repeat_mode: modeKey }))
                        }
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                          active
                            ? "border-[var(--lime)] bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
                            : "border-border text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {modeLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              {rideForm.repeat_mode === "single" ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="ride-date-single">Ride date</Label>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setRideForm((f) => ({ ...f, ride_date: todayIsoLocal() }))
                        }
                        className="rounded-full border border-border px-2.5 py-0.5 text-[11px] hover:border-foreground/40"
                      >
                        Today
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setRideForm((f) => ({
                            ...f,
                            ride_date: addDaysIso(todayIsoLocal(), 1),
                          }))
                        }
                        className="rounded-full border border-border px-2.5 py-0.5 text-[11px] hover:border-foreground/40"
                      >
                        Tomorrow
                      </button>
                    </div>
                  </div>
                  <Input
                    id="ride-date-single"
                    type="date"
                    min={todayIsoLocal()}
                    className="rounded-xl"
                    value={rideForm.ride_date}
                    onChange={(e) =>
                      setRideForm((f) => ({ ...f, ride_date: e.target.value }))
                    }
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="ride-start-date">Start date</Label>
                      <Input
                        id="ride-start-date"
                        type="date"
                        min={todayIsoLocal()}
                        className="rounded-xl"
                        value={rideForm.start_date}
                        onChange={(e) =>
                          setRideForm((f) => ({
                            ...f,
                            start_date: e.target.value,
                            end_date:
                              f.end_date < e.target.value ? e.target.value : f.end_date,
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ride-end-date">End date</Label>
                      <Input
                        id="ride-end-date"
                        type="date"
                        min={rideForm.start_date || todayIsoLocal()}
                        className="rounded-xl"
                        value={rideForm.end_date}
                        onChange={(e) =>
                          setRideForm((f) => ({ ...f, end_date: e.target.value }))
                        }
                      />
                    </div>
                  </div>

                  {rideForm.repeat_mode === "weekdays" && (
                    <div className="space-y-1.5">
                      <Label>Weekdays</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {WEEKDAYS.map((day) => {
                          const active = rideForm.days_of_week.includes(day);
                          return (
                            <button
                              key={day}
                              type="button"
                              onClick={() =>
                                setRideForm((f) => ({
                                  ...f,
                                  days_of_week: active
                                    ? f.days_of_week.filter((d) => d !== day)
                                    : [...f.days_of_week, day],
                                }))
                              }
                              className={cn(
                                "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                                active
                                  ? "border-[var(--lime)] bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
                                  : "border-border text-muted-foreground hover:text-foreground"
                              )}
                            >
                              {day}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {rideForm.role === "driver" && !user?.can_publish_rides && (
              <div
                role="alert"
                className="flex flex-col gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    Driver verification required to publish rides.
                  </p>
                  <p className="opacity-90">
                    {user?.dl_verification_status === "pending_review"
                      ? "Your Driving Licence image is pending admin approval. Joining rides remains open."
                      : user?.dl_verification_status === "expired"
                      ? "Your driving licence has expired. Please reverify before publishing rides."
                      : "Upload your Driving Licence image for admin verification to publish rides. Joining rides remains open."}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setDlModalOpen(true)}
                  className="shrink-0 rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
                >
                  <ShieldCheck className="size-3.5" aria-hidden="true" />
                  Verify Driving Licence
                </Button>
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                className="rounded-full"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  creatingRide ||
                  (rideForm.role === "driver" && !user?.can_publish_rides)
                }
                className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
              >
                {creatingRide ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Plus className="size-4" />
                )}
                Publish Ride
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Send Carpool Request Dialog */}
      <Dialog
        open={Boolean(selectedMatch || selectedRide)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedMatch(null);
            setSelectedRide(null);
            setAckFareTerms(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Join ride with{" "}
              {selectedMatch?.display_name ?? selectedRide?.publisher_name}
            </DialogTitle>
          </DialogHeader>
          {(selectedMatch?.fare_breakdown || selectedRide?.fare_breakdown) && (
            <FareBreakdownBox
              breakdown={selectedMatch?.fare_breakdown ?? selectedRide?.fare_breakdown}
              fareBadge={
                selectedMatch?.fare_badge ?? selectedRide?.fare_badge ?? "Estimate"
              }
              compact
            />
          )}
          <div className="space-y-1.5">
            <Label htmlFor="request-ride-date">Date for this request</Label>
            <Input
              id="request-ride-date"
              type="date"
              min={
                selectedMatch?.start_date || selectedRide?.start_date || todayIsoLocal()
              }
              max={
                selectedMatch?.is_recurring || selectedRide?.is_recurring
                  ? selectedMatch?.end_date || selectedRide?.end_date || undefined
                  : selectedMatch?.ride_date || selectedRide?.ride_date || undefined
              }
              readOnly={
                !(selectedMatch?.is_recurring || selectedRide?.is_recurring) &&
                Boolean(selectedMatch?.ride_date || selectedRide?.ride_date)
              }
              className="rounded-xl"
              value={reqDate}
              onChange={(e) => setReqDate(e.target.value)}
            />
            {(selectedMatch?.is_recurring || selectedRide?.is_recurring) && (
              <p className="text-[11px] text-muted-foreground">
                This is a repeating ride — pick the specific date you want to join.
              </p>
            )}
          </div>
          <Textarea
            rows={3}
            value={reqMessage}
            onChange={(e) => setReqMessage(e.target.value)}
            placeholder="Add a short note..."
          />
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-secondary/35 p-3 text-xs">
            <input
              type="checkbox"
              checked={ackFareTerms}
              onChange={(e) => setAckFareTerms(e.target.checked)}
              className="mt-0.5 size-4 accent-[var(--lime)]"
            />
            <span className="leading-snug text-foreground">
              I understand my share may change if fewer people join
            </span>
          </label>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setSelectedMatch(null);
                setSelectedRide(null);
                setAckFareTerms(false);
              }}
              className="rounded-full"
            >
              Cancel
            </Button>
            <Button
              onClick={sendCarpoolRequest}
              disabled={sendingReq || !ackFareTerms}
              className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
            >
              {sendingReq ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              Send Request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <DlVerificationModal
        open={dlModalOpen}
        onOpenChange={setDlModalOpen}
        onVerified={async () => {
          await refresh();
        }}
        onSubmitted={async () => {
          await refresh();
        }}
      />

      {reportRideTarget && (
        <ReportDialog
          open={reportRideTarget !== null}
          onOpenChange={(open) => {
            if (!open) setReportRideTarget(null);
          }}
          targetUserId={reportRideTarget.user_id}
          targetName={reportRideTarget.publisher_name}
          sourceType="ride"
          tripId={reportRideTarget.trip_id}
        />
      )}

      <Dialog
        open={editPriceRide !== null}
        onOpenChange={(open) => {
          if (!open) setEditPriceRide(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Update Ride Price</DialogTitle>
          </DialogHeader>
          <form onSubmit={saveRidePrice} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-ride-price">Total / Fuel Cost (₹)</Label>
              <Input
                id="edit-ride-price"
                type="number"
                min={0}
                max={5000}
                required
                className="rounded-xl"
                value={editPriceValue}
                onChange={(e) => setEditPriceValue(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Per-person split recalculates automatically across active rides and search results.
              </p>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditPriceRide(null)}
                className="rounded-full"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={savingPrice}
                className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
              >
                {savingPrice ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <IndianRupee className="size-4" />
                )}
                Save Price
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function PlannerPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-[24px]" />}>
      <CommuteHubInner />
    </Suspense>
  );
}

"use client";

import {
  CheckCircle2,
  ClipboardPlus,
  Clock,
  Database,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { DataBadge } from "@/components/data-badge";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import { formatClock, inr } from "@/lib/format";
import type { Area, CommuteLogsResponse } from "@/lib/types";

export default function LogCommutePage() {
  const { user } = useAuth();
  const [areas, setAreas] = useState<Area[]>([]);
  const [data, setData] = useState<CommuteLogsResponse | null>(null);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [saving, setSaving] = useState(false);
  const [retraining, setRetraining] = useState(false);

  const [form, setForm] = useState({
    origin_area: "",
    destination_area: "",
    departure_time: "08:15",
    arrival_time: "08:50",
    mode: "bus",
    cost: "25",
  });

  const loadLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      setData(await api.get<CommuteLogsResponse>("/api/ml/logs"));
    } catch {
      // ignore initial
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  useEffect(() => {
    api.get<Area[]>("/api/areas").then(setAreas).catch(() => undefined);
    loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    if (user && !form.origin_area) {
      setForm((f) => ({
        ...f,
        origin_area: user.home_area,
        destination_area: f.destination_area || user.college,
        departure_time: user.usual_departure,
      }));
    }
  }, [user, form.origin_area]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!form.origin_area) {
      toast.error("Choose an origin area");
      return;
    }
    setSaving(true);
    try {
      const res = await api.post<{
        total_logs: number;
        hourly_profile_source: string;
        hourly_profile_label: string;
      }>("/api/ml/log-commute", {
        origin_area: form.origin_area,
        destination_area: form.destination_area,
        departure_time: form.departure_time,
        arrival_time: form.arrival_time,
        mode: form.mode,
        cost: Number(form.cost || 0),
      });
      toast.success(
        `Commute logged! Total logs: ${res.total_logs} (hourly curve: ${res.hourly_profile_label}).`
      );
      await loadLogs();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not log commute");
    } finally {
      setSaving(false);
    }
  }

  async function triggerRetrain() {
    setRetraining(true);
    try {
      const res = await api.post<{
        hourly_profile_source: string;
        logs_count: number;
      }>("/api/ml/retrain");
      toast.success(
        `Retrained model & rebuilt hourly profile (${res.hourly_profile_source}, ${res.logs_count} logs).`
      );
      await loadLogs();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Retrain failed");
    } finally {
      setRetraining(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Crowdsourced telemetry"
        title="Log My Commute"
        description="Save real departure, arrival, mode and fare. Once 5+ commutes are logged (without traffic_real.csv overriding), the hourly curve upgrades to real student trips."
      >
        <Button
          variant="outline"
          size="sm"
          onClick={triggerRetrain}
          disabled={retraining}
          className="rounded-full"
        >
          {retraining ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="size-4" aria-hidden="true" />
          )}
          Retrain &amp; Rebuild Profile
        </Button>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          title="Total commutes logged"
          value={String(data?.total_logs ?? 0)}
          numericValue={data?.total_logs ?? 0}
          subtitle="college-scoped entries"
          icon={Database}
        />
        <StatCard
          title="Your logs toward goal"
          value={`${data?.my_logs_count ?? 0} / ${data?.min_logs_for_profile ?? 5}`}
          subtitle="minimum to activate user-logged curve"
          icon={CheckCircle2}
          highlighted={(data?.my_logs_count ?? 0) >= (data?.min_logs_for_profile ?? 5)}
        />
        <GlassCard className="flex items-center justify-between gap-3 p-5">
          <div>
            <p className="eyebrow">Active hourly curve</p>
            <p className="font-display mt-2 text-base uppercase tracking-tight">
              {data?.hourly_profile_label ?? "Assumed curve"}
            </p>
          </div>
          <DataBadge kind={data?.hourly_profile_source ?? "assumed"} />
        </GlassCard>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <RevealOnScroll>
          <GlassCard className="h-fit">
            <div className="mb-4">
              <p className="eyebrow">New entry</p>
              <h2 className="font-display mt-1 text-lg uppercase tracking-tight">
                Log a trip
              </h2>
              <p className="text-xs text-muted-foreground">
                Actual travel duration is computed from departure &amp; arrival.
              </p>
            </div>

            <form onSubmit={onSubmit} className="space-y-3.5">
              <div className="space-y-1.5">
                <Label>Origin</Label>
                <Select
                  value={form.origin_area}
                  onValueChange={(v) =>
                    setForm((f) => ({ ...f, origin_area: v }))
                  }
                >
                  <SelectTrigger className="rounded-xl">
                    <SelectValue placeholder="Choose origin" />
                  </SelectTrigger>
                  <SelectContent>
                    {user && (
                      <SelectItem value={user.college}>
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
                <Label>Destination</Label>
                <Select
                  value={form.destination_area}
                  onValueChange={(v) =>
                    setForm((f) => ({ ...f, destination_area: v }))
                  }
                >
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {user && (
                      <SelectItem value={user.college}>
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
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <Label htmlFor="dep">Departure</Label>
                  <Input
                    id="dep"
                    type="time"
                    className="rounded-xl"
                    value={form.departure_time}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, departure_time: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="arr">Arrival</Label>
                  <Input
                    id="arr"
                    type="time"
                    className="rounded-xl"
                    value={form.arrival_time}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, arrival_time: e.target.value }))
                    }
                    required
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <Label>Mode</Label>
                  <Select
                    value={form.mode}
                    onValueChange={(v) => setForm((f) => ({ ...f, mode: v }))}
                  >
                    <SelectTrigger className="rounded-xl">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bus">BMTC Bus</SelectItem>
                      <SelectItem value="auto">Auto</SelectItem>
                      <SelectItem value="cab">Cab / Carpool</SelectItem>
                      <SelectItem value="bike">Bike</SelectItem>
                      <SelectItem value="metro">Metro</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cost">Actual fare (₹)</Label>
                  <Input
                    id="cost"
                    type="number"
                    min={0}
                    max={5000}
                    className="rounded-xl"
                    value={form.cost}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, cost: e.target.value }))
                    }
                  />
                </div>
              </div>

              <Button
                type="submit"
                className="h-10 w-full rounded-full bg-[var(--lime)] font-bold text-[#0e1311] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]"
                disabled={saving}
              >
                {saving ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ClipboardPlus className="size-4" aria-hidden="true" />
                )}
                Save commute log
              </Button>
            </form>
          </GlassCard>
        </RevealOnScroll>

        <RevealOnScroll delayMs={90} className="lg:col-span-2">
          <GlassCard className="h-full">
            <div className="mb-4">
              <p className="eyebrow">History</p>
              <h2 className="font-display mt-1 text-lg uppercase tracking-tight">
                Your logged commutes
              </h2>
              <p className="text-xs text-muted-foreground">
                Used automatically in hourly profile retraining.
              </p>
            </div>

            {loadingLogs ? (
              <div className="space-y-2.5">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 rounded-xl" />
                ))}
              </div>
            ) : !data || data.logs.length === 0 ? (
              <EmptyState
                icon={Clock}
                title="No commutes logged yet"
                description="Log your actual morning or evening commute using the form to start personalizing the hourly curve."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Route</TableHead>
                    <TableHead>Time</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>Mode</TableHead>
                    <TableHead className="text-right">Fare</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.logs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="text-xs font-medium">
                        {log.origin_area} → {log.destination_area}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground tabular-nums">
                        {formatClock(log.departure_time)}
                        {log.arrival_time
                          ? ` → ${formatClock(log.arrival_time)}`
                          : ""}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="secondary"
                          className="rounded-full text-[10px] tabular-nums"
                        >
                          {log.travel_minutes} min
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs capitalize">
                        {log.mode}
                      </TableCell>
                      <TableCell className="text-right text-xs font-semibold tabular-nums">
                        {inr(log.cost)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </GlassCard>
        </RevealOnScroll>
      </div>
    </div>
  );
}

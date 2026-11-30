"use client";

import {
  CheckCircle2,
  ClipboardPlus,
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
    try {
      setData(await api.get<CommuteLogsResponse>("/api/ml/logs"));
    } catch {
      // ignore initial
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
      const res = await api.post<{ hourly_profile_source: string; logs_count: number }>(
        "/api/ml/retrain"
      );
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
    <>
      <PageHeader
        title="Log My Commute"
        description="Save your real departure, arrival, mode and fare. Once 5+ commutes are logged (and no traffic_real.csv overrides them), the hourly curve uses real student trips."
      >
        <Button variant="outline" size="sm" onClick={triggerRetrain} disabled={retraining}>
          {retraining ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <RefreshCw className="size-4" />
          )}
          Retrain &amp; Rebuild Profile
        </Button>
      </PageHeader>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <Database className="size-5 text-teal-600" />
            <div>
              <p className="text-2xl font-bold">{data?.total_logs ?? 0}</p>
              <p className="text-xs text-muted-foreground">
                Data collected so far (commutes logged)
              </p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <CheckCircle2 className="size-5 text-blue-600" />
            <div>
              <p className="text-2xl font-bold">
                {data?.my_logs_count ?? 0} / {data?.min_logs_for_profile ?? 5}
              </p>
              <p className="text-xs text-muted-foreground">
                Your logs · threshold to activate user-logged curve
              </p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between gap-3 p-4">
            <div>
              <p className="text-xs text-muted-foreground">Active hourly curve</p>
              <p className="mt-1 text-sm font-semibold">
                {data?.hourly_profile_label ?? "Assumed curve"}
              </p>
            </div>
            <DataBadge kind={data?.hourly_profile_source ?? "assumed"} />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-base">Log a trip</CardTitle>
            <CardDescription>
              Actual travel duration is computed from departure &amp; arrival.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={onSubmit} className="space-y-3">
              <div className="space-y-1.5">
                <Label>Origin</Label>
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
                  <SelectTrigger>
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
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor="dep">Departure</Label>
                  <Input
                    id="dep"
                    type="time"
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
                    value={form.arrival_time}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, arrival_time: e.target.value }))
                    }
                    required
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label>Mode</Label>
                  <Select
                    value={form.mode}
                    onValueChange={(v) => setForm((f) => ({ ...f, mode: v }))}
                  >
                    <SelectTrigger>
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
                    value={form.cost}
                    onChange={(e) => setForm((f) => ({ ...f, cost: e.target.value }))}
                  />
                </div>
              </div>

              <Button type="submit" className="w-full" disabled={saving}>
                {saving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <ClipboardPlus className="size-4" />
                )}
                Save commute log
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Your logged commutes</CardTitle>
            <CardDescription>
              Used automatically in hourly profile retraining.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!data || data.logs.length === 0 ? (
              <EmptyState
                icon={ClipboardPlus}
                title="No commutes logged yet"
                description="Log your actual morning or evening commute using the form on the left."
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
                      <TableCell className="text-xs text-muted-foreground">
                        {formatClock(log.departure_time)}
                        {log.arrival_time ? ` → ${formatClock(log.arrival_time)}` : ""}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="text-[10px]">
                          {log.travel_minutes} min
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs capitalize">{log.mode}</TableCell>
                      <TableCell className="text-right text-xs font-semibold">
                        {inr(log.cost)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

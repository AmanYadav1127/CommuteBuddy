"use client";

import {
  AlertTriangle,
  BadgeCheck,
  CalendarDays,
  Car,
  Check,
  Clock,
  Flag,
  Loader2,
  MapPin,
  MessageSquare,
  Phone,
  RefreshCw,
  Send,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { EmptyState } from "@/components/empty-state";
import { FareBreakdownBox } from "@/components/fare-breakdown";
import { ReportDialog } from "@/components/report-dialog";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { formatClock, formatDateLabel, inr, todayIsoLocal } from "@/lib/format";
import type { PublishedRide, PublishedRidesResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

export function TodayActiveRides({
  origin,
  destination,
  crossCollege = false,
  includeUnverified = false,
  refreshToken = 0,
  onRequested,
}: {
  origin?: string;
  destination?: string;
  crossCollege?: boolean;
  includeUnverified?: boolean;
  refreshToken?: number;
  onRequested?: () => void;
}) {
  const { user } = useAuth();
  const [data, setData] = useState<PublishedRidesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [myRouteOnly, setMyRouteOnly] = useState(false);
  const [selected, setSelected] = useState<PublishedRide | null>(null);
  const [reportTarget, setReportTarget] = useState<PublishedRide | null>(null);
  const [message, setMessage] = useState("");
  const [ackFareTerms, setAckFareTerms] = useState(false);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        today_only: "true",
        cross_college: String(crossCollege),
        include_unverified: String(includeUnverified),
      });
      if (origin) params.set("origin", origin);
      if (myRouteOnly && destination) params.set("destination", destination);
      const res = await api.get<PublishedRidesResponse>(
        `/api/trips/published?${params.toString()}`
      );
      setData(res);
    } catch {
      // keep existing state cleanly
    } finally {
      setLoading(false);
    }
  }, [user, origin, destination, crossCollege, includeUnverified, myRouteOnly]);

  useEffect(() => {
    load();
  }, [load, refreshToken]);

  async function sendRequest() {
    if (!selected || !ackFareTerms) return;
    setSending(true);
    try {
      await api.post("/api/requests", {
        to_user_id: selected.user_id,
        trip_id: selected.trip_id,
        ride_date: selected.ride_date || todayIsoLocal(),
        allow_cross_college: selected.is_other_college,
        allow_unverified: includeUnverified || !selected.verified,
        message:
          message.trim() ||
          `Hi ${selected.publisher_name.split(" ")[0]}, can I join your ${selected.route_key} ride at ${formatClock(selected.departure_time)} today?`,
      });
      toast.success(`Ride request sent to ${selected.publisher_name}`);
      setSelected(null);
      setAckFareTerms(false);
      setMessage("");
      await load();
      onRequested?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send request");
    } finally {
      setSending(false);
    }
  }

  const groups = (data?.grouped_routes ?? []).filter((g) =>
    myRouteOnly ? g.rides.some((r) => r.matches_user_origin) : true
  );

  return (
    <section aria-labelledby="today-rides-heading" className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <p className="eyebrow flex items-center gap-1.5">
            <CalendarDays className="size-3.5 lime-accent-text" aria-hidden="true" />
            Today ({data?.today_day || "Active"}) · Grouped by route
          </p>
          <h2
            id="today-rides-heading"
            className="font-display mt-1 text-lg uppercase tracking-tight sm:text-xl"
          >
            Today&apos;s Active Rides ({groups.reduce((s, g) => s + g.count, 0)})
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-full border border-border bg-background/70 px-3.5 py-1.5 text-xs">
            <span>My route only</span>
            <Switch
              aria-label="Filter today's active rides to my route only"
              checked={myRouteOnly}
              onCheckedChange={setMyRouteOnly}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={load}
            className="rounded-full"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-44 rounded-[24px]" />
          <Skeleton className="h-44 rounded-[24px]" />
        </div>
      ) : groups.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No active rides for today on this filter"
          description="Try turning off 'My route only' or publish a ride above."
        />
      ) : (
        <div className="space-y-4">
          {groups.map((group) => {
            const isUsersRoute = group.rides.some((r) => r.matches_user_origin);
            return (
              <GlassCard
                key={group.route_key}
                highlighted={isUsersRoute}
                className="space-y-3 p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <MapPin
                      className="size-4 shrink-0 lime-accent-text"
                      aria-hidden="true"
                    />
                    <h3 className="font-display truncate text-sm uppercase tracking-tight sm:text-base">
                      {group.route_key}
                    </h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isUsersRoute && (
                      <Badge className="rounded-full bg-[var(--lime)] text-[10px] font-bold text-[var(--lime-ink)]">
                        Your route today
                      </Badge>
                    )}
                    <Badge variant="secondary" className="rounded-full text-[10px]">
                      {group.count} ride{group.count > 1 ? "s" : ""}
                    </Badge>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  {group.rides.map((ride) => (
                    <div
                      key={ride.trip_id}
                      className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-background/60 p-3.5 transition-colors hover:border-foreground/25"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-foreground">
                              {ride.publisher_name}
                            </span>
                            {ride.verified ? (
                              <BadgeCheck
                                className="size-3.5 shrink-0 text-emerald-500"
                                aria-label="Verified"
                              />
                            ) : (
                              <Badge
                                variant="secondary"
                                className="gap-0.5 rounded-full text-[10px]"
                              >
                                <AlertTriangle className="size-2.5" aria-hidden="true" />
                                Unverified
                              </Badge>
                            )}
                          </div>
                          <Badge
                            variant={ride.role === "driver" ? "default" : "secondary"}
                            className={cn(
                              "rounded-full text-[10px]",
                              ride.role === "driver" &&
                                "bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
                            )}
                          >
                            <Car className="mr-1 size-3" aria-hidden="true" />
                            {ride.role === "driver"
                              ? `${ride.seats_available} seat${ride.seats_available > 1 ? "s" : ""}`
                              : "Rider"}
                          </Badge>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1 tabular-nums text-foreground">
                            <Clock className="size-3" aria-hidden="true" />
                            {formatDateLabel(ride.ride_date || todayIsoLocal())} ·{" "}
                            {formatClock(ride.departure_time)}
                          </span>
                          {ride.is_recurring && (
                            <Badge variant="outline" className="rounded-full text-[10px]">
                              Repeating
                            </Badge>
                          )}
                          <span>
                            {ride.branch} · Sem {ride.semester}
                          </span>
                        </div>

                        {ride.fare_breakdown && (
                          <FareBreakdownBox
                            breakdown={ride.fare_breakdown}
                            fareBadge={ride.fare_badge || "Estimate"}
                            compact
                          />
                        )}

                        {ride.partner_phone && ride.request_status === "accepted" && (
                          <p className="flex items-center gap-1 text-xs font-semibold lime-accent-text">
                            <Phone className="size-3" aria-hidden="true" />
                            {ride.partner_phone}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Report ${ride.publisher_name}`}
                          title="Report user"
                          onClick={() => setReportTarget(ride)}
                          className="rounded-full"
                        >
                          <Flag className="size-3.5" aria-hidden="true" />
                        </Button>
                        {ride.request_status === "accepted" ? (
                          <div className="flex items-center gap-2">
                            <Badge className="gap-1 rounded-full bg-emerald-600 text-[10px] text-white">
                              <Check className="size-3" aria-hidden="true" />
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
                            Request pending
                          </Badge>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              setSelected(ride);
                              setAckFareTerms(false);
                              setMessage(
                                `Hi ${ride.publisher_name.split(" ")[0]}, I'm heading on ${ride.route_key} at ${formatClock(ride.departure_time)} today. Can I join?`
                              );
                            }}
                            className="h-8 rounded-full bg-[var(--lime)] px-3.5 text-xs font-bold text-[var(--lime-ink)] hover:opacity-90"
                          >
                            <Send className="size-3" aria-hidden="true" />
                            Request ride
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      <Dialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelected(null);
            setAckFareTerms(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Request today&apos;s ride with {selected?.publisher_name}
            </DialogTitle>
            <DialogDescription>
              {selected?.route_key} ·{" "}
              {selected ? formatDateLabel(selected.ride_date || todayIsoLocal()) : ""} at{" "}
              {selected ? formatClock(selected.departure_time) : ""}
            </DialogDescription>
          </DialogHeader>
          {selected?.fare_breakdown && (
            <FareBreakdownBox
              breakdown={selected.fare_breakdown}
              fareBadge={selected.fare_badge || "Estimate"}
              compact
            />
          )}
          <Textarea
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Add pickup landmark or note..."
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
                setSelected(null);
                setAckFareTerms(false);
              }}
              className="rounded-full"
            >
              Cancel
            </Button>
            <Button
              onClick={sendRequest}
              disabled={sending || !ackFareTerms}
              className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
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

      {reportTarget && (
        <ReportDialog
          open={reportTarget !== null}
          onOpenChange={(open) => {
            if (!open) setReportTarget(null);
          }}
          targetUserId={reportTarget.user_id}
          targetName={reportTarget.publisher_name}
          sourceType="ride"
          tripId={reportTarget.trip_id}
        />
      )}
    </section>
  );
}

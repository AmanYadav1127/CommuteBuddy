"use client";

import {
  Check,
  Flag,
  Inbox,
  Loader2,
  MessageSquare,
  Phone,
  RefreshCw,
  Send,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { ReportDialog } from "@/components/report-dialog";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { RevealOnScroll } from "@/components/ui/reveal-on-scroll";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import {
  formatClock,
  formatDateLabel,
  statusBadge,
  todayIsoLocal,
} from "@/lib/format";
import { Input } from "@/components/ui/input";
import type {
  PublishedTripInSent,
  RequestItem,
  RequestsList,
} from "@/lib/types";

export default function RequestsPage() {
  const [data, setData] = useState<RequestsList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      setData(await api.get<RequestsList>("/api/requests"));
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : "Could not load requests");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
    const interval = window.setInterval(() => load(true), 10000);
    const onFocus = () => load(true);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  async function respond(request: RequestItem, status: "accepted" | "declined") {
    setBusyId(request.id);
    try {
      await api.post(`/api/requests/${request.id}/respond`, { status });
      toast.success(
        status === "accepted"
          ? `Ride confirmed with ${request.from_name}`
          : `Request from ${request.from_name} declined`
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not respond");
    } finally {
      setBusyId(null);
    }
  }

  async function cancelPublishedRide(tripId: number, occurrenceDate?: string) {
    setBusyId(-tripId);
    try {
      const qs = occurrenceDate ? `?ride_date=${encodeURIComponent(occurrenceDate)}` : "";
      await api.delete(`/api/trips/${tripId}${qs}`);
      toast.success(
        occurrenceDate
          ? `Cancelled ${formatDateLabel(occurrenceDate)} occurrence (series kept active)`
          : "Published ride cancelled"
      );
      await load(true);
      window.dispatchEvent(new Event("cb-refresh-notifications"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel ride");
    } finally {
      setBusyId(null);
    }
  }

  async function cancelSentRequest(requestId: number) {
    setBusyId(requestId);
    try {
      await api.delete(`/api/requests/${requestId}`);
      toast.success("Request cancelled");
      await load(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel request");
    } finally {
      setBusyId(null);
    }
  }

  const publishedRides = data?.published_rides ?? [];
  const pending = data?.incoming.filter((r) => r.status === "pending").length ?? 0;
  const acceptedCount = data
    ? data.incoming.filter((r) => r.status === "accepted").length +
      data.outgoing.filter((r) => r.status === "accepted").length
    : 0;
  const sentTotal = (data?.outgoing.length ?? 0) + publishedRides.length;

  type SentFeedItem =
    | { kind: "published"; created_at: string; ride: PublishedTripInSent }
    | { kind: "requested"; created_at: string; request: RequestItem };

  const sentFeed: SentFeedItem[] = data
    ? [
        ...publishedRides.map((ride) => ({
          kind: "published" as const,
          created_at: ride.created_at,
          ride,
        })),
        ...data.outgoing.map((request) => ({
          kind: "requested" as const,
          created_at: request.created_at,
          request,
        })),
      ].sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      )
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Ride coordination"
        title="My Requests"
        description="Accept or decline carpool join requests. Phone numbers stay hidden until a request is accepted."
      >
        <Button variant="outline" size="sm" onClick={() => load(false)} className="rounded-full">
          <RefreshCw className="size-4" aria-hidden="true" /> Refresh
        </Button>
      </PageHeader>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-[24px]" />
          ))}
        </div>
      ) : error || !data ? (
        <EmptyState
          icon={RefreshCw}
          title="Could not load requests"
          description={error ?? "Something went wrong."}
          action={
            <Button onClick={() => load(false)} className="rounded-full">
              Retry
            </Button>
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              title="Pending for you"
              value={String(pending)}
              numericValue={pending}
              subtitle="awaiting response"
              icon={Inbox}
              highlighted={pending > 0}
            />
            <StatCard
              title="Sent by you"
              value={String(sentTotal)}
              numericValue={sentTotal}
              subtitle="published rides & requests"
              icon={Send}
            />
            <StatCard
              title="Confirmed carpools"
              value={String(acceptedCount)}
              numericValue={acceptedCount}
              subtitle="contact shared securely"
              icon={ShieldCheck}
              highlighted={pending === 0 && acceptedCount > 0}
            />
          </div>

          <Tabs defaultValue="incoming">
            <TabsList className="rounded-full">
              <TabsTrigger value="incoming" className="rounded-full">
                Received ({data.incoming.length})
              </TabsTrigger>
              <TabsTrigger value="outgoing" className="rounded-full">
                Sent ({sentTotal})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="incoming" className="mt-4 space-y-3">
              {data.incoming.length === 0 ? (
                <EmptyState
                  icon={Inbox}
                  title="No received requests"
                  description="Publish your trip or offer a seat on Carpool Matches so classmates can request to join."
                  action={
                    <Button asChild size="sm" className="rounded-full">
                      <Link href="/planner?tab=matches">
                        <Users className="size-4" aria-hidden="true" /> Browse
                        Matches
                      </Link>
                    </Button>
                  }
                />
              ) : (
                data.incoming.map((req, idx) => (
                  <RevealOnScroll key={req.id} delayMs={idx * 40}>
                    <RequestRow
                      request={req}
                      incoming
                      busy={busyId === req.id}
                      onRespond={respond}
                    />
                  </RevealOnScroll>
                ))
              )}
            </TabsContent>

            <TabsContent value="outgoing" className="mt-4 space-y-3">
              {sentFeed.length === 0 ? (
                <EmptyState
                  icon={Send}
                  title="No published rides or sent requests"
                  description="Publish a ride or request to join a classmate along your corridor."
                  action={
                    <Button asChild size="sm" className="rounded-full">
                      <Link href="/planner?tab=matches">
                        <Users className="size-4" aria-hidden="true" /> Open
                        Commute Hub
                      </Link>
                    </Button>
                  }
                />
              ) : (
                sentFeed.map((item, idx) => (
                  <RevealOnScroll
                    key={
                      item.kind === "published"
                        ? `pub-${item.ride.trip_id}`
                        : `req-${item.request.id}`
                    }
                    delayMs={idx * 40}
                  >
                    {item.kind === "published" ? (
                      <PublishedRideSentRow
                        ride={item.ride}
                        busy={busyId === -item.ride.trip_id}
                        onCancel={(occDate) => cancelPublishedRide(item.ride.trip_id, occDate)}
                      />
                    ) : (
                      <RequestRow
                        request={item.request}
                        busy={busyId === item.request.id}
                        onCancel={() => cancelSentRequest(item.request.id)}
                      />
                    )}
                  </RevealOnScroll>
                ))
              )}
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}

function PublishedRideSentRow({
  ride,
  busy,
  onCancel,
}: {
  ride: PublishedTripInSent;
  busy: boolean;
  onCancel: (occurrenceDate?: string) => void;
}) {
  const [occDate, setOccDate] = useState(
    ride.ride_date || ride.date || todayIsoLocal()
  );

  return (
    <GlassCard
      highlighted={ride.status === "accepted"}
      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="rounded-full bg-[var(--lime)]/20 text-[10px] font-bold lime-accent-text">
            Published by me
          </Badge>
          {ride.is_recurring && (
            <Badge variant="outline" className="rounded-full text-[10px]">
              Repeating
            </Badge>
          )}
          <p className="font-display text-sm uppercase tracking-tight">
            {ride.route_key}
          </p>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold capitalize ${statusBadge(ride.status)}`}
          >
            {ride.status}
          </span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {ride.is_recurring && ride.start_date && ride.end_date
            ? `${formatDateLabel(ride.start_date)} – ${formatDateLabel(ride.end_date)} (${ride.days_of_week.join(", ")})`
            : formatDateLabel(ride.ride_date || ride.date)}{" "}
          · {formatClock(ride.departure_time)} · {ride.seats_available} seat
          {ride.seats_available === 1 ? "" : "s"}
          {ride.role === "driver" ? " offered" : " needed"}
          {ride.incoming_count > 0
            ? ` · ${ride.incoming_count} incoming request${ride.incoming_count === 1 ? "" : "s"}`
            : ""}
        </p>
        {ride.excluded_dates && ride.excluded_dates.length > 0 && (
          <p className="mt-1 text-[11px] text-muted-foreground">
            Skipped dates: {ride.excluded_dates.map((d) => formatDateLabel(d)).join(", ")}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(ride.status === "open" || ride.status === "accepted") && ride.is_recurring && (
          <div className="flex items-center gap-1.5">
            <Input
              type="date"
              aria-label="Date to skip in repeating series"
              min={ride.start_date || todayIsoLocal()}
              max={ride.end_date || undefined}
              value={occDate}
              onChange={(e) => setOccDate(e.target.value)}
              className="h-8 w-36 rounded-full text-xs"
            />
            <Button
              size="sm"
              variant="outline"
              className="h-8 rounded-full text-xs"
              disabled={busy || !occDate}
              onClick={() => onCancel(occDate)}
            >
              Skip date
            </Button>
          </div>
        )}
        {(ride.status === "open" || ride.status === "accepted") && (
          <Button
            size="sm"
            variant="outline"
            className="h-8 rounded-full text-xs"
            disabled={busy}
            onClick={() => onCancel(undefined)}
          >
            {busy ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <X className="size-3.5" aria-hidden="true" />
            )}
            {ride.is_recurring ? "Cancel series" : "Cancel ride"}
          </Button>
        )}
      </div>
    </GlassCard>
  );
}

function RequestRow({
  request,
  incoming = false,
  busy,
  onRespond,
  onCancel,
}: {
  request: RequestItem;
  incoming?: boolean;
  busy: boolean;
  onRespond?: (req: RequestItem, status: "accepted" | "declined") => void;
  onCancel?: () => void;
}) {
  const verified = incoming ? request.from_verified : request.to_verified;
  const [reportOpen, setReportOpen] = useState(false);
  const otherUserId = incoming ? request.from_user_id : request.to_user_id;
  const otherName = incoming ? request.from_name : request.to_name;

  return (
    <GlassCard
      highlighted={request.status === "accepted"}
      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          {!incoming && (
            <Badge variant="secondary" className="rounded-full text-[10px] font-semibold">
              Requested by me
            </Badge>
          )}
          <p className="font-display text-sm uppercase tracking-tight">
            {incoming ? request.from_name : `To ${request.to_name}`}
          </p>
          {!verified && (
            <Badge variant="secondary" className="rounded-full text-[10px]">
              Unverified
            </Badge>
          )}
          {request.is_other_college && (
            <Badge
              variant="secondary"
              className="rounded-full bg-sky-500/15 text-[10px] text-sky-700 dark:text-sky-300"
            >
              Other college
            </Badge>
          )}
          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold capitalize ${statusBadge(request.status)}`}
          >
            {request.status}
          </span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {request.from_area} → {request.to_area}
          {request.ride_date ? ` · ${formatDateLabel(request.ride_date)}` : ""}
          {request.departure_time ? ` · ${formatClock(request.departure_time)}` : ""} ·{" "}
          {new Date(request.created_at).toLocaleString()}
        </p>
        {request.partner_phone && (
          <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold lime-accent-text">
            <Phone className="size-3.5" aria-hidden="true" /> Contact:{" "}
            {request.partner_phone}
          </p>
        )}
        {request.message && (
          <p className="mt-1 text-xs italic text-muted-foreground">
            “{request.message}”
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={`Report ${otherName}`}
          title={`Report ${otherName}`}
          onClick={() => setReportOpen(true)}
          className="rounded-full"
        >
          <Flag className="size-3.5" aria-hidden="true" />
        </Button>

        {incoming && request.status === "pending" && onRespond && (
          <div className="flex gap-2">
            <Button
              size="sm"
              className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
              disabled={busy}
              onClick={() => onRespond(request, "accepted")}
            >
              {busy ? (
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
              disabled={busy}
              onClick={() => onRespond(request, "declined")}
            >
              <X className="size-3.5" aria-hidden="true" /> Decline
            </Button>
          </div>
        )}
        {incoming && request.status === "accepted" && (
          <div className="flex items-center gap-2">
            <Button
              asChild
              size="sm"
              className="h-8 rounded-full bg-[var(--lime)] text-xs font-bold text-[var(--lime-ink)]"
            >
              <Link href={request.chat_id ? `/messages?chatId=${request.chat_id}` : "/messages"}>
                <MessageSquare className="size-3.5" aria-hidden="true" />
                Chat
              </Link>
            </Button>
          </div>
        )}
        {!incoming && (request.status === "pending" || request.status === "accepted") && (
          <div className="flex items-center gap-2">
            {request.status === "accepted" && (
              <>
                <Badge
                  variant="secondary"
                  className="rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                >
                  Carpool confirmed
                </Badge>
                <Button
                  asChild
                  size="sm"
                  className="h-8 rounded-full bg-[var(--lime)] text-xs font-bold text-[var(--lime-ink)]"
                >
                  <Link href={request.chat_id ? `/messages?chatId=${request.chat_id}` : "/messages"}>
                    <MessageSquare className="size-3.5" aria-hidden="true" />
                    Chat
                  </Link>
                </Button>
              </>
            )}
            {onCancel && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 rounded-full text-xs"
                disabled={busy}
                onClick={onCancel}
              >
                <X className="size-3.5" aria-hidden="true" />
                Cancel
              </Button>
            )}
          </div>
        )}
      </div>

      <ReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        targetUserId={otherUserId}
        targetName={otherName}
        sourceType="profile"
        tripId={request.trip_id}
      />
    </GlassCard>
  );
}

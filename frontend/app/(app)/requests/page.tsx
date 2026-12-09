"use client";

import {
  Check,
  Inbox,
  Loader2,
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
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { RevealOnScroll } from "@/components/ui/reveal-on-scroll";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { formatClock, statusBadge } from "@/lib/format";
import type { RequestItem, RequestsList } from "@/lib/types";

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

  const pending = data?.incoming.filter((r) => r.status === "pending").length ?? 0;
  const acceptedCount = data
    ? data.incoming.filter((r) => r.status === "accepted").length +
      data.outgoing.filter((r) => r.status === "accepted").length
    : 0;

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
              value={String(data.outgoing.length)}
              numericValue={data.outgoing.length}
              subtitle="outgoing join requests"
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
                Incoming ({data.incoming.length})
              </TabsTrigger>
              <TabsTrigger value="outgoing" className="rounded-full">
                Sent ({data.outgoing.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="incoming" className="mt-4 space-y-3">
              {data.incoming.length === 0 ? (
                <EmptyState
                  icon={Inbox}
                  title="No incoming requests"
                  description="Publish your trip or offer a seat on Carpool Matches so classmates can request to join."
                  action={
                    <Button asChild size="sm" className="rounded-full">
                      <Link href="/matches">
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
              {data.outgoing.length === 0 ? (
                <EmptyState
                  icon={Send}
                  title="No sent requests"
                  description="Find a classmate along your corridor on Carpool Matches and request to join."
                  action={
                    <Button asChild size="sm" className="rounded-full">
                      <Link href="/matches">
                        <Users className="size-4" aria-hidden="true" /> Find
                        classmates
                      </Link>
                    </Button>
                  }
                />
              ) : (
                data.outgoing.map((req, idx) => (
                  <RevealOnScroll key={req.id} delayMs={idx * 40}>
                    <RequestRow request={req} busy={false} />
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

function RequestRow({
  request,
  incoming = false,
  busy,
  onRespond,
}: {
  request: RequestItem;
  incoming?: boolean;
  busy: boolean;
  onRespond?: (req: RequestItem, status: "accepted" | "declined") => void;
}) {
  const verified = incoming ? request.from_verified : request.to_verified;

  return (
    <GlassCard
      highlighted={request.status === "accepted"}
      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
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
      {!incoming && request.status === "accepted" && (
        <Badge
          variant="secondary"
          className="rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
        >
          Carpool confirmed
        </Badge>
      )}
    </GlassCard>
  );
}

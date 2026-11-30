"use client";

import {
  Check,
  Inbox,
  Loader2,
  Phone,
  RefreshCw,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { statusBadge } from "@/lib/format";
import type { RequestItem, RequestsList } from "@/lib/types";

export default function RequestsPage() {
  const [data, setData] = useState<RequestsList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.get<RequestsList>("/api/requests"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load requests");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function respond(request: RequestItem, status: "accepted" | "declined") {
    setBusyId(request.id);
    try {
      await api.post(`/api/requests/${request.id}/respond`, { status });
      toast.success(
        status === "accepted"
          ? `Carpool accepted with ${request.from_name}`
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

  return (
    <>
      <PageHeader
        title="My Requests"
        description="Accept or decline carpool requests. Phone numbers are revealed only after a request is accepted."
      >
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="size-4" /> Refresh
        </Button>
      </PageHeader>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : error || !data ? (
        <EmptyState
          icon={RefreshCw}
          title="Could not load requests"
          description={error ?? "Something went wrong."}
          action={<Button onClick={load}>Retry</Button>}
        />
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Card>
              <CardContent className="flex items-center gap-3 p-4">
                <Inbox className="size-5 text-amber-600" />
                <div>
                  <p className="text-xl font-bold">{pending}</p>
                  <p className="text-xs text-muted-foreground">
                    pending for you
                  </p>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-3 p-4">
                <Send className="size-5 text-blue-600" />
                <div>
                  <p className="text-xl font-bold">{data.outgoing.length}</p>
                  <p className="text-xs text-muted-foreground">sent by you</p>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-3 p-4">
                <ShieldCheck className="size-5 text-teal-600" />
                <div>
                  <p className="text-xl font-bold">
                    {data.incoming.filter((r) => r.status === "accepted").length +
                      data.outgoing.filter((r) => r.status === "accepted").length}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    accepted carpools
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <Tabs defaultValue="incoming">
            <TabsList>
              <TabsTrigger value="incoming">
                Incoming ({data.incoming.length})
              </TabsTrigger>
              <TabsTrigger value="outgoing">
                Sent ({data.outgoing.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="incoming" className="mt-3 space-y-2">
              {data.incoming.length === 0 ? (
                <EmptyState
                  icon={Inbox}
                  title="No incoming requests"
                  description="When a classmate asks to join your carpool it will appear here."
                />
              ) : (
                data.incoming.map((req) => (
                  <RequestRow
                    key={req.id}
                    request={req}
                    incoming
                    busy={busyId === req.id}
                    onRespond={respond}
                  />
                ))
              )}
            </TabsContent>

            <TabsContent value="outgoing" className="mt-3 space-y-2">
              {data.outgoing.length === 0 ? (
                <EmptyState
                  icon={Send}
                  title="No sent requests"
                  description="Find a classmate on the Carpool Matches page and request to join."
                />
              ) : (
                data.outgoing.map((req) => (
                  <RequestRow key={req.id} request={req} busy={false} />
                ))
              )}
            </TabsContent>
          </Tabs>
        </>
      )}
    </>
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
    <Card>
      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">
              {incoming ? request.from_name : `To ${request.to_name}`}
            </p>
            {!verified && (
              <Badge variant="secondary" className="text-[10px]">
                Unverified
              </Badge>
            )}
            {request.is_other_college && (
              <Badge
                variant="secondary"
                className="bg-blue-500/15 text-[10px] text-blue-700 dark:text-blue-300"
              >
                Other college
              </Badge>
            )}
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${statusBadge(request.status)}`}
            >
              {request.status}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {request.from_area} → {request.to_area} ·{" "}
            {new Date(request.created_at).toLocaleString()}
          </p>
          {request.partner_phone && (
            <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-300">
              <Phone className="size-3.5" /> Contact: {request.partner_phone}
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
              disabled={busy}
              onClick={() => onRespond(request, "accepted")}
            >
              {busy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Check className="size-3.5" />
              )}
              Accept
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => onRespond(request, "declined")}
            >
              <X className="size-3.5" /> Decline
            </Button>
          </div>
        )}
        {!incoming && request.status === "accepted" && (
          <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
            Carpool confirmed
          </Badge>
        )}
      </CardContent>
    </Card>
  );
}

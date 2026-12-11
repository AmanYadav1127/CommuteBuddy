"use client";

import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  BadgeCheck,
  Ban,
  CalendarDays,
  Clock,
  Flag,
  Loader2,
  Lock,
  MapPin,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { EmptyState } from "@/components/empty-state";
import { FareBreakdownBox } from "@/components/fare-breakdown";
import { PageHeader } from "@/components/page-header";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { formatClock, formatDateLabel } from "@/lib/format";
import type {
  ChatDetailResponse,
  ChatListResponse,
  ChatMessageItem,
  ChatSummary,
} from "@/lib/types";
import { cn } from "@/lib/utils";

function MessagesInner() {
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialChatIdParam = searchParams.get("chatId");
  const initialChatId = initialChatIdParam ? Number(initialChatIdParam) : null;

  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(initialChatId);
  const [detail, setDetail] = useState<ChatDetailResponse | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);

  const [text, setText] = useState("");
  const [tagDate, setTagDate] = useState("");
  const [sending, setSending] = useState(false);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("No show / late");
  const [reportDetails, setReportDetails] = useState("");
  const [safetyBusy, setSafetyBusy] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const cidParam = searchParams.get("chatId");
    if (cidParam) {
      const parsed = Number(cidParam);
      if (Number.isFinite(parsed) && parsed > 0) {
        setSelectedId(parsed);
      }
    }
  }, [searchParams]);

  const loadList = useCallback(
    async (silent = false) => {
      if (!user) return;
      if (!silent) setLoadingList(true);
      try {
        const res = await api.get<ChatListResponse>(
          `/api/chats?include_archived=${includeArchived}`
        );
        setChats(res.chats);
        setSelectedId((prev) => {
          if (prev && res.chats.some((c) => c.id === prev)) return prev;
          return prev ?? (res.chats[0]?.id ?? null);
        });
      } catch {
        // leave current list if background poll misses
      } finally {
        if (!silent) setLoadingList(false);
      }
    },
    [user, includeArchived]
  );

  const loadDetail = useCallback(
    async (chatId: number, silent = false) => {
      if (!chatId) return;
      if (!silent) setLoadingDetail(true);
      try {
        const res = await api.get<ChatDetailResponse>(`/api/chats/${chatId}`);
        setDetail(res);
        setTagDate((prev) => {
          if (prev && res.chat.accepted_dates.includes(prev)) return prev;
          return res.chat.ride_date || res.chat.accepted_dates[0] || "";
        });
        window.dispatchEvent(new Event("cb-refresh-notifications"));
      } catch (err) {
        if (!silent) {
          toast.error(err instanceof Error ? err.message : "Could not open chat");
          setDetail(null);
        }
      } finally {
        if (!silent) setLoadingDetail(false);
      }
    },
    []
  );

  useEffect(() => {
    loadList(false);
    const interval = window.setInterval(() => loadList(true), 4000);
    return () => window.clearInterval(interval);
  }, [loadList]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    loadDetail(selectedId, false);
    const interval = window.setInterval(() => loadDetail(selectedId, true), 2500);
    return () => window.clearInterval(interval);
  }, [selectedId, loadDetail]);

  const activeMsgCount = detail?.messages.length ?? 0;
  useEffect(() => {
    if (activeMsgCount > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [activeMsgCount, selectedId]);

  const activeChat = useMemo(
    () => detail?.chat ?? chats.find((c) => c.id === selectedId) ?? null,
    [detail, chats, selectedId]
  );

  const maxLen = detail?.max_message_length ?? 500;

  function openChat(id: number) {
    setSelectedId(id);
    router.replace(`/messages?chatId=${id}`, { scroll: false });
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!activeChat || !activeChat.is_writable) return;
    const body = text.trim();
    if (!body) return;
    if (body.length > maxLen) {
      toast.error(`Messages are limited to ${maxLen} characters`);
      return;
    }
    setSending(true);
    try {
      const created = await api.post<ChatMessageItem>(
        `/api/chats/${activeChat.id}/messages`,
        {
          body,
          ride_date: tagDate || activeChat.ride_date || undefined,
        }
      );
      setText("");
      setDetail((prev) =>
        prev
          ? { ...prev, messages: [...prev.messages, created] }
          : prev
      );
      await loadList(true);
      window.dispatchEvent(new Event("cb-refresh-notifications"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send message");
      await loadDetail(activeChat.id, true);
    } finally {
      setSending(false);
    }
  }

  async function handleBlock() {
    if (!activeChat) return;
    setSafetyBusy(true);
    try {
      await api.post(`/api/chats/${activeChat.id}/block`, {});
      toast.success(`Blocked ${activeChat.other_name}. Chat is now closed.`);
      setBlockOpen(false);
      await loadDetail(activeChat.id, true);
      await loadList(true);
      window.dispatchEvent(new Event("cb-refresh-notifications"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not block user");
    } finally {
      setSafetyBusy(false);
    }
  }

  async function handleReport(e: React.FormEvent) {
    e.preventDefault();
    if (!activeChat) return;
    setSafetyBusy(true);
    try {
      await api.post(`/api/chats/${activeChat.id}/report`, {
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      });
      toast.success("Report submitted safely.");
      setReportOpen(false);
      setReportDetails("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit report");
    } finally {
      setSafetyBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Accepted carpools"
        title="Messages"
        description="Coordinate pickup spots securely with accepted ride partners. Chats stay read-only once cancelled, blocked, or expired."
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-full border border-border bg-secondary/40 px-3 py-1.5 text-xs">
            <Archive className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <span>Archived</span>
            <Switch
              aria-label="Show archived chats"
              checked={includeArchived}
              onCheckedChange={setIncludeArchived}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              loadList(false);
              if (selectedId) loadDetail(selectedId, false);
            }}
            className="rounded-full"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </PageHeader>

      {loadingList ? (
        <div className="grid gap-4 md:grid-cols-12">
          <Skeleton className="h-[460px] rounded-[24px] md:col-span-4" />
          <Skeleton className="h-[460px] rounded-[24px] md:col-span-8" />
        </div>
      ) : chats.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No ride chats yet"
          description="A chat opens automatically once a ride publisher accepts a rider's request."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild size="sm" className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]">
                <Link href="/planner?tab=matches">Browse Rides</Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="rounded-full">
                <Link href="/requests">Open My Requests</Link>
              </Button>
            </div>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-12">
          {/* Chat list pane */}
          <GlassCard
            className={cn(
              "flex flex-col p-3 md:col-span-5 lg:col-span-4",
              selectedId ? "hidden md:flex" : "flex"
            )}
          >
            <p className="px-2 pb-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Your ride chats ({chats.length})
            </p>
            <div className="max-h-[540px] space-y-2 overflow-y-auto pr-1">
              {chats.map((chat) => {
                const isSelected = chat.id === selectedId;
                return (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => openChat(chat.id)}
                    className={cn(
                      "w-full rounded-2xl border p-3 text-left transition-all",
                      isSelected
                        ? "border-[var(--lime)] bg-[var(--lime)]/12"
                        : "border-border/70 bg-secondary/30 hover:border-foreground/25 hover:bg-secondary/50"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-foreground">
                          {chat.other_name}
                        </span>
                        {chat.other_verified ? (
                          <BadgeCheck
                            className="size-3.5 shrink-0 text-emerald-500"
                            aria-label="Verified student"
                          />
                        ) : (
                          <AlertTriangle
                            className="size-3.5 shrink-0 text-amber-500"
                            aria-label="Unverified student"
                          />
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {chat.unread_count > 0 && (
                          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-[var(--lime)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--lime-ink)]">
                            {chat.unread_count}
                          </span>
                        )}
                        {chat.status !== "active" && (
                          <Badge variant="secondary" className="rounded-full text-[9px] capitalize">
                            {chat.status.replace("_", " ")}
                          </Badge>
                        )}
                      </div>
                    </div>

                    <p className="mt-1 truncate text-xs font-medium text-foreground/85">
                      {chat.route_key}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                      {chat.ride_date ? `${formatDateLabel(chat.ride_date)} · ` : ""}
                      {formatClock(chat.departure_time)}
                      {chat.is_recurring ? " · Repeating" : ""}
                    </p>
                    <p className="mt-1.5 truncate text-xs text-muted-foreground">
                      {chat.last_message || "Chat opened — say hi to coordinate pickup."}
                    </p>
                  </button>
                );
              })}
            </div>
          </GlassCard>

          {/* Active thread pane */}
          <GlassCard
            className={cn(
              "flex min-h-[480px] flex-col justify-between p-0 md:col-span-7 lg:col-span-8",
              selectedId ? "flex" : "hidden md:flex"
            )}
          >
            {!activeChat ? (
              <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-muted-foreground">
                Select a ride conversation on the left to view messages.
              </div>
            ) : (
              <>
                {/* Ride details + Safety controls header */}
                <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setSelectedId(null)}
                        aria-label="Back to chats list"
                        className="md:hidden"
                      >
                        <ArrowLeft className="size-4" aria-hidden="true" />
                      </Button>
                      <h2 className="font-display truncate text-base uppercase tracking-tight">
                        {activeChat.other_name}
                      </h2>
                      {activeChat.is_other_college && (
                        <Badge
                          variant="secondary"
                          className="rounded-full bg-sky-500/15 text-[10px] text-sky-700 dark:text-sky-300"
                        >
                          Other college ({activeChat.college_short_name || "Partner"})
                        </Badge>
                      )}
                      {activeChat.status !== "active" && (
                        <Badge variant="secondary" className="gap-1 rounded-full text-[10px] capitalize">
                          <Lock className="size-2.5" aria-hidden="true" />
                          {activeChat.status.replace("_", " ")}
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1 text-foreground">
                        <MapPin className="size-3.5 lime-accent-text" aria-hidden="true" />
                        {activeChat.pickup_area} → {activeChat.drop_area}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <CalendarDays className="size-3" aria-hidden="true" />
                        {activeChat.ride_date ? formatDateLabel(activeChat.ride_date) : "Scheduled"}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="size-3" aria-hidden="true" />
                        {formatClock(activeChat.departure_time)}
                      </span>
                    </div>

                    {activeChat.is_recurring && activeChat.accepted_dates.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        <span className="text-[10px] text-muted-foreground">
                          Accepted dates:
                        </span>
                        {activeChat.accepted_dates.map((d) => (
                          <Badge
                            key={d}
                            variant="outline"
                            className="rounded-full px-2 py-0 text-[10px]"
                          >
                            {formatDateLabel(d)}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setReportOpen(true)}
                      className="rounded-full text-xs"
                    >
                      <Flag className="size-3.5" aria-hidden="true" />
                      Report
                    </Button>
                    {activeChat.status !== "blocked" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setBlockOpen(true)}
                        className="rounded-full border-red-500/40 text-xs text-red-600 hover:bg-red-500/10 dark:text-red-400"
                      >
                        <Ban className="size-3.5" aria-hidden="true" />
                        Block
                      </Button>
                    )}
                  </div>
                </div>

                {/* Read-only notice banner */}
                {!activeChat.is_writable && (
                  <div className="flex items-center gap-2 border-b border-border bg-amber-500/10 px-4 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-200">
                    <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
                    <span>
                      {activeChat.readonly_reason ||
                        "This chat is currently read-only."}
                    </span>
                  </div>
                )}

                {/* Fare breakdown summary for the ride */}
                {activeChat.fare_breakdown && (
                  <div className="border-b border-border px-4 py-3">
                    <FareBreakdownBox
                      breakdown={activeChat.fare_breakdown}
                      fareBadge={activeChat.fare_badge || "Estimate"}
                      compact
                    />
                  </div>
                )}

                {/* Messages feed */}
                <div className="flex-1 space-y-3 overflow-y-auto p-4 max-h-[380px]">
                  {loadingDetail && !detail ? (
                    <div className="space-y-3">
                      <Skeleton className="h-12 w-2/3 rounded-2xl" />
                      <Skeleton className="ml-auto h-12 w-1/2 rounded-2xl" />
                    </div>
                  ) : (detail?.messages.length ?? 0) === 0 ? (
                    <div className="flex h-full min-h-[200px] flex-col items-center justify-center text-center text-xs text-muted-foreground">
                      <MessageSquare className="mb-2 size-7 opacity-40" aria-hidden="true" />
                      <p>No messages yet.</p>
                      <p className="mt-0.5">
                        Coordinate pickup landmark and timing here (phone numbers stay hidden unless already shared).
                      </p>
                    </div>
                  ) : (
                    detail?.messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={cn(
                          "flex flex-col max-w-[82%] sm:max-w-[72%]",
                          msg.is_mine ? "ml-auto items-end" : "mr-auto items-start"
                        )}
                      >
                        <div
                          className={cn(
                            "rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-sm",
                            msg.is_mine
                              ? "rounded-br-sm bg-[var(--lime)] text-[var(--lime-ink)]"
                              : "rounded-bl-sm border border-border bg-secondary/75 text-foreground"
                          )}
                        >
                          {activeChat.is_recurring && msg.ride_date && (
                            <span
                              className={cn(
                                "mb-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                msg.is_mine
                                  ? "bg-black/15 text-[var(--lime-ink)]"
                                  : "bg-background/70 text-muted-foreground"
                              )}
                            >
                              For {formatDateLabel(msg.ride_date)}
                            </span>
                          )}
                          <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                        </div>
                        <span className="mt-1 px-1 text-[10px] text-muted-foreground tabular-nums">
                          {new Date(
                            msg.created_at.endsWith("Z")
                              ? msg.created_at
                              : `${msg.created_at}Z`
                          ).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                    ))
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Message composer */}
                <form
                  onSubmit={sendMessage}
                  className="space-y-2 border-t border-border p-3.5"
                >
                  {activeChat.is_writable &&
                    activeChat.is_recurring &&
                    activeChat.accepted_dates.length > 1 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="text-muted-foreground">Date context:</span>
                        {activeChat.accepted_dates.map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setTagDate(d)}
                            className={cn(
                              "rounded-full border px-2.5 py-0.5 text-[10px] font-medium transition-colors",
                              tagDate === d
                                ? "border-[var(--lime)] bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
                                : "border-border text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {formatDateLabel(d)}
                          </button>
                        ))}
                      </div>
                    )}

                  <div className="flex items-center gap-2">
                    <Input
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      maxLength={maxLen}
                      disabled={!activeChat.is_writable || sending}
                      placeholder={
                        activeChat.is_writable
                          ? "Write a message (text only)..."
                          : "Messaging is disabled for this chat"
                      }
                      className="h-10 rounded-full"
                    />
                    <Button
                      type="submit"
                      disabled={!activeChat.is_writable || sending || !text.trim()}
                      className="h-10 rounded-full bg-[var(--lime)] px-5 font-bold text-[var(--lime-ink)] hover:opacity-90"
                    >
                      {sending ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="size-4" aria-hidden="true" />
                      )}
                      <span className="hidden sm:inline">Send</span>
                    </Button>
                  </div>
                  <div className="flex justify-between px-2 text-[10px] text-muted-foreground">
                    <span>Keep coordination polite and text-only.</span>
                    <span className="tabular-nums">
                      {text.length}/{maxLen}
                    </span>
                  </div>
                </form>
              </>
            )}
          </GlassCard>
        </div>
      )}

      {/* Report Dialog */}
      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report {activeChat?.other_name}</DialogTitle>
            <DialogDescription>
              Reports help keep campus carpools safe. Message contents are not emailed.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleReport} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="report-reason">Reason</Label>
              <Input
                id="report-reason"
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                required
                minLength={3}
                maxLength={120}
                className="rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="report-details">Details (optional)</Label>
              <Textarea
                id="report-details"
                rows={3}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                maxLength={500}
                placeholder="Share any context for admins..."
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setReportOpen(false)}
                className="rounded-full"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={safetyBusy}
                className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
              >
                {safetyBusy ? <Loader2 className="size-4 animate-spin" /> : "Submit report"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Block Confirmation Dialog */}
      <Dialog open={blockOpen} onOpenChange={setBlockOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Block {activeChat?.other_name}?</DialogTitle>
            <DialogDescription>
              Blocking closes this chat immediately for both users (read-only), stops new messages and notifications, and prevents future matching.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setBlockOpen(false)}
              className="rounded-full"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={safetyBusy}
              onClick={handleBlock}
              className="rounded-full"
            >
              {safetyBusy ? <Loader2 className="size-4 animate-spin" /> : "Confirm block"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function MessagesPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-[24px]" />}>
      <MessagesInner />
    </Suspense>
  );
}

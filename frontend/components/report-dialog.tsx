"use client";

import { Flag, Loader2, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";

export const REPORT_REASONS = [
  { value: "harassment", label: "Harassment" },
  { value: "unsafe behaviour", label: "Unsafe behaviour" },
  { value: "fake profile", label: "Fake profile" },
  { value: "no-show", label: "No-show" },
  { value: "spam", label: "Spam" },
  { value: "other", label: "Other" },
] as const;

const MAX_NOTE_LEN = 500;

export function ReportDialog({
  open,
  onOpenChange,
  targetUserId,
  targetName,
  sourceType,
  tripId,
  chatId,
  onReported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetUserId: number;
  targetName: string;
  sourceType: "ride" | "chat" | "profile";
  tripId?: number | null;
  chatId?: number | null;
  onReported?: () => void;
}) {
  const [reason, setReason] = useState<string>("no-show");
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.post("/api/safety/report", {
        user_id: targetUserId,
        reason,
        details: details.trim() || undefined,
        source_type: sourceType,
        trip_id: tripId ?? undefined,
        chat_id: chatId ?? undefined,
      });
      toast.success("Report submitted confidentially for admin review.");
      setDetails("");
      onOpenChange(false);
      onReported?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not submit report";
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Flag className="size-4 text-destructive" aria-hidden="true" />
            Report {targetName}
          </DialogTitle>
          <DialogDescription>
            Your identity is never shown to the reported user. You can report someone once per{" "}
            {sourceType === "chat" ? "chat" : sourceType === "ride" ? "ride" : "interaction"}.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="cb-report-reason">Reason</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger id="cb-report-reason" className="rounded-xl">
                <SelectValue placeholder="Choose a reason" />
              </SelectTrigger>
              <SelectContent>
                {REPORT_REASONS.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="cb-report-note">Optional note</Label>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {details.length}/{MAX_NOTE_LEN}
              </span>
            </div>
            <Textarea
              id="cb-report-note"
              rows={3}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              maxLength={MAX_NOTE_LEN}
              placeholder="Share helpful context for admins..."
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="rounded-full"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
            >
              {submitting ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                "Submit report"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

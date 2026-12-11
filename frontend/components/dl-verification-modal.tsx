"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ImagePlus,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Upload,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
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
import { api } from "@/lib/api";
import type { DlVerifyResponse } from "@/lib/types";

interface DlVerificationModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onVerified: (result: DlVerifyResponse) => void;
  onSubmitted?: (result: DlVerifyResponse) => void;
  onFailed?: (result: DlVerifyResponse) => void;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export function DlVerificationModal({
  open,
  onOpenChange,
  onVerified,
  onSubmitted,
  onFailed,
}: DlVerificationModalProps) {
  const [dlNumber, setDlNumber] = useState("");
  const [dob, setDob] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [dlImage, setDlImage] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DlVerifyResponse | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);

  useEffect(() => {
    if (!dlImage) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(dlImage);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [dlImage]);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setClientError(null);
    const file = e.target.files?.[0] || null;
    if (!file) {
      setDlImage(null);
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setClientError("Please upload a JPG, PNG, or WEBP image of your Driving Licence.");
      e.target.value = "";
      setDlImage(null);
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setClientError("Driving Licence image must be 5 MB or smaller.");
      e.target.value = "";
      setDlImage(null);
      return;
    }
    setDlImage(file);
  }

  async function submitForAdminReview() {
    setClientError(null);
    const cleanedDl = dlNumber.toUpperCase();
    if (!cleanedDl) {
      setClientError("Please enter your Driving Licence Number.");
      return;
    }
    if (/[^A-Z0-9]/.test(cleanedDl)) {
      setClientError(
        "Driving Licence number must not contain spaces, hyphens, or special characters."
      );
      return;
    }
    if (!/^[A-Z]{2}[0-9]{13}$/.test(cleanedDl)) {
      setClientError(
        "Enter a valid 15-character Indian Driving Licence (e.g. KA0120200012345)."
      );
      return;
    }
    if (!dob) {
      setClientError("Please select your Date of Birth.");
      return;
    }
    if (!expiryDate) {
      setClientError("Please select your Driving Licence Expiry Date.");
      return;
    }
    if (!dlImage) {
      setClientError("Uploading a photo of your Driving Licence is required.");
      return;
    }
    if (!consent) {
      setClientError("Please provide consent to verify your Driving Licence.");
      return;
    }

    setLoading(true);
    setResult(null);
    try {
      const fd = new FormData();
      fd.append("dl_number", cleanedDl);
      fd.append("dob", dob);
      fd.append("expiry_date", expiryDate);
      fd.append("consent", "true");
      fd.append("dl_image", dlImage);

      const res = await api.postForm<DlVerifyResponse>("/api/dl/submit-review", fd);
      setResult(res);
      if (res.verified) {
        onVerified(res);
      } else if (res.status === "pending_review") {
        onSubmitted?.(res);
      } else {
        onFailed?.(res);
      }
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "Submission failed. Please check your inputs and retry.";
      setClientError(msg);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitForAdminReview();
  }

  const isComplete = Boolean(result && (result.verified || result.status === "pending_review"));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-[var(--lime)]" aria-hidden="true" />
            Verify Driving Licence
          </DialogTitle>
          <DialogDescription>
            Enter your Driving Licence details and upload a clear photo of your licence. An admin will verify it to unlock ride publishing.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="dl-number">Driving Licence Number</Label>
            <Input
              id="dl-number"
              placeholder="e.g. KA0120200012345"
              value={dlNumber}
              onChange={(e) => setDlNumber(e.target.value.toUpperCase())}
              autoComplete="off"
              disabled={loading}
              required
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="dl-dob">Date of Birth</Label>
              <Input
                id="dl-dob"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                disabled={loading}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dl-expiry">Licence Expiry Date</Label>
              <Input
                id="dl-expiry"
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                disabled={loading}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="dl-image" className="flex items-center gap-1.5">
              <ImagePlus className="size-3.5 text-[var(--lime)]" aria-hidden="true" />
              Driving Licence Image <span className="text-destructive">*</span>
            </Label>
            <label
              htmlFor="dl-image"
              className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-4 text-center transition-colors hover:border-[var(--lime)]/70 hover:bg-muted/30"
            >
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Driving Licence preview"
                  className="max-h-36 w-auto rounded-lg border border-border object-contain"
                />
              ) : (
                <Upload className="size-6 text-muted-foreground" aria-hidden="true" />
              )}
              <div className="text-xs">
                <span className="font-semibold text-foreground">
                  {dlImage ? dlImage.name : "Click to upload DL photo (JPG, PNG, WEBP)"}
                </span>
                <p className="text-[11px] text-muted-foreground">
                  Required · Max 5 MB · Visible only to CommuteBuddy admins
                </p>
              </div>
              <input
                id="dl-image"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                disabled={loading}
                className="sr-only"
              />
            </label>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl border border-border/70 bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              disabled={loading}
              className="mt-0.5 size-4 rounded border-border accent-[var(--lime)]"
            />
            <span>
              I consent to CommuteBuddy reviewing my Driving Licence details and uploaded image for driver authorization.
            </span>
          </label>

          {clientError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
            >
              <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{clientError}</span>
            </div>
          )}

          {result && result.verified && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300"
            >
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">
                  Driving Licence Verified Successfully! You can now publish rides on CommuteBuddy.
                </p>
                {result.dl_masked && (
                  <p className="mt-0.5 text-[11px] opacity-85">
                    Licence: {result.dl_masked}
                    {result.expiry_date ? ` · Valid until ${result.expiry_date}` : ""}
                  </p>
                )}
              </div>
            </div>
          )}

          {result && result.status === "pending_review" && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2.5 text-xs text-sky-800 dark:text-sky-200"
            >
              <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Submitted for Admin Verification</p>
                <p className="mt-0.5">{result.message}</p>
                {result.dl_masked && (
                  <p className="mt-0.5 text-[11px] opacity-85">
                    Licence: {result.dl_masked}
                    {result.expiry_date ? ` · Valid until ${result.expiry_date}` : ""}
                  </p>
                )}
              </div>
            </div>
          )}

          {result && !result.verified && result.status === "expired" && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Driving Licence Expired</p>
                <p className="mt-0.5">{result.message}</p>
              </div>
            </div>
          )}

          {result && !result.verified && result.status === "invalid" && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
            >
              <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">
                  Your driving licence could not be verified. You can still join rides, but publishing rides is disabled.
                </p>
                {result.message &&
                  result.message !==
                    "Your driving licence could not be verified. You can still join rides, but publishing rides is disabled." && (
                    <p className="mt-0.5 opacity-90">{result.message}</p>
                  )}
              </div>
            </div>
          )}

          {result && !result.verified && result.status === "unavailable" && (
            <div
              role="alert"
              className="space-y-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Verification Unavailable</p>
                  <p className="mt-0.5">{result.message}</p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void submitForAdminReview()}
                disabled={loading}
                className="h-7 rounded-full border-destructive/40 text-xs"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Retry Verification
              </Button>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="rounded-full"
            >
              {isComplete ? "Done" : "Close"}
            </Button>
            {!isComplete && (
              <Button
                type="submit"
                disabled={loading}
                className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
              >
                {loading ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Submitting...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="size-4" aria-hidden="true" />
                    Verify Driving Licence
                  </>
                )}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

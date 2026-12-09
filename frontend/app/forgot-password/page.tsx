"use client";

import { ArrowLeft, KeyRound, Loader2, MailCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const trimmed = email.trim();
    if (!trimmed.includes("@")) {
      setError("Enter a valid email address.");
      return;
    }
    setLoading(true);
    try {
      const res = await api.post<{ message: string }>(
        "/api/auth/forgot-password",
        { email: trimmed }
      );
      setSent(true);
      toast.success(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not request reset OTP";
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -top-40 left-1/2 h-[420px] w-[620px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--lime)_14%,transparent),transparent)] blur-3xl" />
      </div>

      <div className="absolute left-4 top-4">
        <Button variant="ghost" size="sm" asChild className="rounded-full">
          <Link href="/login">
            <ArrowLeft className="size-4" aria-hidden="true" /> Back to login
          </Link>
        </Button>
      </div>
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>

      <GlassCard highlighted className="w-full max-w-md p-6 sm:p-8">
        <div className="text-center">
          <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-[var(--lime)] text-[var(--lime-ink)]">
            <KeyRound className="size-6" aria-hidden="true" />
          </span>
          <p className="eyebrow">Account recovery</p>
          <h1 className="font-display mt-1 text-2xl uppercase tracking-tight">
            Forgot Password
          </h1>
          <p className="mt-1.5 text-xs text-muted-foreground">
            Request a hashed 6-digit OTP (expires in 10 minutes; printed to the
            backend console in dev).
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-2xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
          >
            {error}
          </div>
        )}

        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="forgot-email">Account email</Label>
            <Input
              id="forgot-email"
              type="email"
              placeholder="you@sirmvit.edu.in"
              className="rounded-xl"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="h-10 w-full rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]"
          >
            {loading ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <MailCheck className="size-4" aria-hidden="true" />
            )}
            Send reset OTP
          </Button>
        </form>

        {sent && (
          <div className="mt-4 space-y-3 rounded-2xl border border-[var(--lime)]/35 bg-[var(--lime)]/8 p-3.5 text-xs">
            <p className="text-foreground">
              If an account exists for <strong>{email}</strong>, check the
              backend terminal console for your 6-digit OTP.
            </p>
            <Button asChild size="sm" className="w-full rounded-full">
              <Link
                href={`/reset-password?email=${encodeURIComponent(email.trim())}`}
              >
                Continue to Reset Password →
              </Link>
            </Button>
          </div>
        )}
      </GlassCard>
    </div>
  );
}

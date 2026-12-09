"use client";

import { ArrowLeft, CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  evaluatePassword,
  PasswordInput,
  PasswordStrength,
} from "@/components/ui/password-input";
import { api } from "@/lib/api";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const q = new URLSearchParams(window.location.search).get("email");
      if (q) setEmail(q);
    }
  }, []);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const check = evaluatePassword(newPassword, email);
    if (!check.valid) {
      setError(
        "New password must be at least 10 characters, not equal to your email, and not a common password."
      );
      return;
    }

    setLoading(true);
    try {
      const res = await api.post<{ message: string }>(
        "/api/auth/reset-password",
        {
          email: email.trim(),
          otp_code: otp.trim(),
          new_password: newPassword,
        }
      );
      toast.success(res.message);
      router.push("/login");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Password reset failed";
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
          <Link href="/forgot-password">
            <ArrowLeft className="size-4" aria-hidden="true" /> Request new OTP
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
          <p className="eyebrow">Single-use OTP reset</p>
          <h1 className="font-display mt-1 text-2xl uppercase tracking-tight">
            Reset Password
          </h1>
          <p className="mt-1.5 text-xs text-muted-foreground">
            Enter the 6-digit OTP from the backend console and choose a new
            password. Max 5 attempts per code.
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
            <Label htmlFor="reset-email">Account email</Label>
            <Input
              id="reset-email"
              type="email"
              placeholder="you@sirmvit.edu.in"
              className="rounded-xl"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="reset-otp">6-digit OTP</Label>
            <Input
              id="reset-otp"
              placeholder="123456"
              className="rounded-xl tabular-nums"
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="reset-pass">New password</Label>
            <PasswordInput
              id="reset-pass"
              placeholder="At least 10 characters"
              className="rounded-xl"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <PasswordStrength password={newPassword} email={email} />
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="h-10 w-full rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]"
          >
            {loading ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="size-4" aria-hidden="true" />
            )}
            Update password
          </Button>
        </form>
      </GlassCard>
    </div>
  );
}

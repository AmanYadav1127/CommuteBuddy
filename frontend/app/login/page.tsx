"use client";

import { ArrowLeft, Bus, Loader2, LogIn, Shield } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";

const DEMO_PRESETS = [
  { label: "MVIT Student", email: "1mv23cs001@sirmvit.edu.in", pass: "demo123" },
  { label: "RVCE Student", email: "1rv23cs001@rvce.edu.in", pass: "demo123" },
  { label: "BMSCE Student", email: "1bm23cs001@bmsce.ac.in", pass: "demo123" },
];

export default function LoginPage() {
  const { login, user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && user) {
      router.replace(user.is_admin ? "/admin" : "/dashboard");
    }
  }, [authLoading, user, router]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!email.trim().includes("@")) {
      setError("Enter a valid email address.");
      return;
    }
    if (!password) {
      setError("Enter your password.");
      return;
    }

    setLoading(true);
    try {
      const loggedIn = await login(email.trim(), password);
      toast.success(`Welcome back, ${loggedIn.name.split(" ")[0]}!`);
      router.push(loggedIn.is_admin ? "/admin" : "/dashboard");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Login failed";
      setError(msg);
      toast.error(msg);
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
          <Link href="/">
            <ArrowLeft className="size-4" aria-hidden="true" /> Home
          </Link>
        </Button>
      </div>
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>

      <GlassCard highlighted className="w-full max-w-md p-6 sm:p-8">
        <div className="text-center">
          <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-[var(--lime)] text-[var(--lime-ink)]">
            <Bus className="size-6" aria-hidden="true" />
          </span>
          <p className="eyebrow">Welcome back</p>
          <h1 className="font-display mt-1 text-2xl uppercase tracking-tight">
            Log in
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Secured with httpOnly cookies, Argon2id &amp; CSRF protection.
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
            <Label htmlFor="email">College or personal email</Label>
            <Input
              id="email"
              type="email"
              placeholder="1mv23cs001@sirmvit.edu.in"
              className="rounded-xl"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              <Link
                href="/forgot-password"
                className="text-xs font-medium lime-accent-text hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <PasswordInput
              id="password"
              placeholder="••••••••••"
              className="rounded-xl"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <Button
            type="submit"
            className="h-10 w-full rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]"
            disabled={loading}
          >
            {loading ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <LogIn className="size-4" aria-hidden="true" />
            )}
            Log in
          </Button>
        </form>

        <div className="mt-5 space-y-2 rounded-2xl border border-dashed border-border bg-background/50 p-3.5 text-xs">
          <p className="font-semibold">Quick-fill demo accounts (when DEMO_MODE=true)</p>
          <div className="flex flex-wrap gap-1.5">
            {DEMO_PRESETS.map((p) => (
              <Button
                key={p.email}
                type="button"
                variant="outline"
                size="sm"
                className="h-7 rounded-full text-xs"
                onClick={() => {
                  setEmail(p.email);
                  setPassword(p.pass);
                  setError(null);
                }}
              >
                {p.label}
              </Button>
            ))}
          </div>
        </div>

        <p className="mt-5 text-center text-sm text-muted-foreground">
          New here?{" "}
          <Link
            href="/signup"
            className="font-semibold lime-accent-text hover:underline"
          >
            Create an account
          </Link>
        </p>

        <div className="mt-4 flex items-center justify-center border-t border-border pt-4">
          <Link
            href="/admin/login"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <Shield className="size-3.5" aria-hidden="true" />
            Admin Portal Login
          </Link>
        </div>
      </GlassCard>
    </div>
  );
}

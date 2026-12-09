"use client";

import { ArrowLeft, Loader2, Shield, ShieldCheck } from "lucide-react";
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

export default function AdminLoginPage() {
  const { adminLogin, user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && user?.is_admin) {
      router.replace("/admin");
    }
  }, [authLoading, user, router]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!email.trim().includes("@")) {
      setError("Enter a valid admin email address.");
      return;
    }
    if (!password) {
      setError("Enter your admin password.");
      return;
    }

    setLoading(true);
    try {
      const loggedIn = await adminLogin(email.trim(), password);
      toast.success(`Admin session active (${loggedIn.email})`);
      router.push("/admin");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Admin login failed";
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

      <div className="absolute left-4 top-4 flex items-center gap-2">
        <Button variant="ghost" size="sm" asChild className="rounded-full">
          <Link href="/">
            <ArrowLeft className="size-4" aria-hidden="true" /> Home
          </Link>
        </Button>
        <Button variant="outline" size="sm" asChild className="rounded-full">
          <Link href="/login">Student Login</Link>
        </Button>
      </div>
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>

      <GlassCard highlighted className="w-full max-w-md p-6 sm:p-8">
        <div className="text-center">
          <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-[var(--lime)] text-[var(--lime-ink)]">
            <Shield className="size-6" aria-hidden="true" />
          </span>
          <p className="eyebrow">Single-Admin Control</p>
          <h1 className="font-display mt-1 text-2xl uppercase tracking-tight">
            Admin Portal
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Dedicated administrator access for colleges, students &amp; audit logs.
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
            <Label htmlFor="admin-email">Admin email</Label>
            <Input
              id="admin-email"
              type="email"
              placeholder="admin@commutebuddy.in"
              className="rounded-xl"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="admin-password">Admin password</Label>
            <PasswordInput
              id="admin-password"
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
              <ShieldCheck className="size-4" aria-hidden="true" />
            )}
            Sign in as Admin
          </Button>
        </form>

        <div className="mt-5 rounded-2xl border border-dashed border-border bg-background/50 p-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="font-semibold">Primary Administrator</p>
              <p className="text-[11px] text-muted-foreground">
                <code>admin@commutebuddy.in</code> / <code>admin123</code>
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 rounded-full text-xs"
              onClick={() => {
                setEmail("admin@commutebuddy.in");
                setPassword("admin123");
                setError(null);
              }}
            >
              Fill
            </Button>
          </div>
        </div>
      </GlassCard>
    </div>
  );
}

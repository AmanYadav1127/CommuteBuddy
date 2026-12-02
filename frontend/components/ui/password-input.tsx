"use client";

import { Eye, EyeOff, ShieldAlert, ShieldCheck } from "lucide-react";
import { useState, type InputHTMLAttributes } from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const COMMON_PASSWORDS = new Set([
  "password123",
  "password1234",
  "1234567890",
  "123456789012",
  "qwerty1234",
  "qwertyuiop",
  "admin12345",
  "welcome123",
  "letmein123",
  "commutebuddy",
  "commutebuddy123",
  "bangalore123",
  "bengaluru123",
  "sirmvit123",
  "iloveyou123",
]);

export function PasswordInput({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <Input
        {...props}
        type={visible ? "text" : "password"}
        className={cn("pr-10", className)}
      />
      <button
        type="button"
        aria-label={visible ? "Hide password" : "Show password"}
        onClick={() => setVisible((v) => !v)}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground"
      >
        {visible ? (
          <EyeOff className="size-4" aria-hidden="true" />
        ) : (
          <Eye className="size-4" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}

export function evaluatePassword(password: string, email?: string) {
  const lower = password.trim().toLowerCase();
  const cleanEmail = (email || "").trim().toLowerCase();
  const local = cleanEmail.split("@")[0] || "";
  const hasMinLen = password.length >= 10;
  const notEmail =
    !lower ||
    (lower !== cleanEmail && (local.length < 4 || lower !== local));
  const notCommon = !lower || !COMMON_PASSWORDS.has(lower);
  const hasMix =
    /[A-Z]/.test(password) && /[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password);

  let score = 0;
  if (hasMinLen) score += 2;
  else if (password.length >= 6) score += 1;
  if (notEmail && password.length > 0) score += 1;
  if (notCommon && password.length > 0) score += 1;
  if (hasMix) score += 1;

  const valid = hasMinLen && notEmail && notCommon;
  const label = !password
    ? "Enter password"
    : !valid
    ? "Does not meet policy"
    : score >= 5
    ? "Strong"
    : "Good";

  return { valid, hasMinLen, notEmail, notCommon, score, label };
}

export function PasswordStrength({
  password,
  email,
}: {
  password: string;
  email?: string;
}) {
  if (!password) return null;
  const check = evaluatePassword(password, email);
  const pct = Math.min(100, Math.round((check.score / 5) * 100));

  return (
    <div className="space-y-1.5 rounded-xl border border-border bg-background/60 p-2.5 text-[11px]">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-medium">
          {check.valid ? (
            <ShieldCheck className="size-3.5 text-emerald-500" aria-hidden="true" />
          ) : (
            <ShieldAlert className="size-3.5 text-amber-500" aria-hidden="true" />
          )}
          Strength: {check.label}
        </span>
        <span className="tabular-nums text-muted-foreground">{password.length} chars</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
        <div
          className={cn(
            "h-full rounded-full transition-all duration-300",
            check.valid ? "bg-[var(--lime)]" : "bg-amber-500"
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="text-muted-foreground">
        Min 10 characters · not your email · avoid common passwords
      </p>
    </div>
  );
}

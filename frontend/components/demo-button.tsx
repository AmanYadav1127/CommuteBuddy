"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function DemoButton({
  size = "lg",
  label = "Try demo",
  className,
}: {
  size?: "default" | "sm" | "lg";
  label?: string;
  className?: string;
}) {
  const { login } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function tryDemo() {
    setLoading(true);
    try {
      await login("1mv23cs001@sirmvit.edu.in", "demo123");
      toast.success("Welcome! Logged in as a Sir MVIT demo student.");
      router.push("/dashboard");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not start the demo"
      );
      setLoading(false);
    }
  }

  return (
    <Button
      size={size}
      className={cn(
        "rounded-full bg-[var(--lime)] px-6 font-bold text-[var(--lime-ink)] shadow-[0_12px_32px_-12px_rgba(232,255,89,0.55)] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]",
        className
      )}
      onClick={tryDemo}
      disabled={loading}
    >
      {loading ? (
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      ) : (
        <ArrowRight className="size-4" aria-hidden="true" />
      )}
      {label}
    </Button>
  );
}

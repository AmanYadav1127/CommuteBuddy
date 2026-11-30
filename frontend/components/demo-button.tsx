"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";

export function DemoButton({
  size = "lg",
  className,
}: {
  size?: "default" | "sm" | "lg";
  className?: string;
}) {
  const { login } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function tryDemo() {
    setLoading(true);
    try {
      await login("1mv23cs001@sirmvit.edu.in", "demo123");
      toast.success("Welcome, Aarav! Logged in as a Sir MVIT demo student.");
      router.push("/dashboard");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not start the demo"
      );
      setLoading(false);
    }
  }

  return (
    <Button size={size} className={className} onClick={tryDemo} disabled={loading}>
      {loading ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <ArrowRight className="size-4" />
      )}
      Try demo (Sir MVIT)
    </Button>
  );
}

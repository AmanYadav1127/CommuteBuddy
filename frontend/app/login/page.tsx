"use client";

import { ArrowLeft, Bus, Loader2, LogIn } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function LoginPage() {
  const { login, user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!authLoading && user) router.replace("/dashboard");
  }, [authLoading, user, router]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    try {
      const loggedIn = await login(email, password);
      toast.success(`Welcome back, ${loggedIn.name.split(" ")[0]}!`);
      router.push("/dashboard");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Login failed");
      setLoading(false);
    }
  }

  function fillDemo() {
    setEmail("1mv23cs001@sirmvit.edu.in");
    setPassword("demo123");
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-gradient-to-br from-teal-500/10 via-background to-blue-500/10 px-4 py-10">
      <div className="absolute left-4 top-4">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/">
            <ArrowLeft className="size-4" /> Home
          </Link>
        </Button>
      </div>
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>

      <Card className="w-full max-w-md shadow-xl">
        <CardHeader className="text-center">
          <span className="mx-auto mb-2 flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500 to-blue-600 text-white shadow-md">
            <Bus className="size-6" />
          </span>
          <CardTitle className="text-xl">Log in to CommuteBuddy</CardTitle>
          <CardDescription>
            Sir MVIT student commute planner &amp; carpool matcher.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">College or personal email</Label>
              <Input
                id="email"
                type="email"
                placeholder="1mv24is013@mvit.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <LogIn className="size-4" />
              )}
              Log in
            </Button>
          </form>

          <div className="mt-4 rounded-lg border border-dashed bg-muted/40 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="font-medium">Sir MVIT Demo account</p>
                <p className="text-muted-foreground">
                  1mv23cs001@sirmvit.edu.in · demo123
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={fillDemo}>
                Use demo
              </Button>
            </div>
          </div>

          <p className="mt-4 text-center text-sm text-muted-foreground">
            New here?{" "}
            <Link href="/signup" className="font-medium text-primary hover:underline">
              Create an account
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

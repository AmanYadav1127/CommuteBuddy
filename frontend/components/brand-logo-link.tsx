"use client";

import { GraduationCap } from "lucide-react";
import Link from "next/link";

import { useAuth } from "@/components/auth-provider";

export function BrandLogoLink() {
  const { user } = useAuth();
  const href = !user ? "/" : user.is_admin ? "/admin" : "/dashboard";

  return (
    <Link href={href} className="flex items-center gap-2.5">
      <span className="flex size-10 items-center justify-center rounded-xl bg-[var(--lime)] text-[var(--lime-ink)] shadow-sm">
        <GraduationCap className="size-6" aria-hidden="true" />
      </span>
      <span className="font-display text-sm uppercase tracking-tight sm:text-base">
        CommuteBuddy
      </span>
    </Link>
  );
}

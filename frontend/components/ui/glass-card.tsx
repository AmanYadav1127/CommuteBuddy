import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  highlighted?: boolean;
  interactive?: boolean;
}

/**
 * 24px frosted-glass surface (backdrop-blur) inspired by the Slab template's
 * translucent spec card, adapted to CommuteBuddy's graphite/lime theme tokens.
 */
export function GlassCard({
  children,
  highlighted = false,
  interactive = false,
  className,
  ...props
}: GlassCardProps) {
  return (
    <div
      className={cn(
        "glass-card relative p-5 sm:p-6",
        highlighted && "glass-card--highlight",
        interactive &&
          "hover:-translate-y-1 hover:scale-[1.012]",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

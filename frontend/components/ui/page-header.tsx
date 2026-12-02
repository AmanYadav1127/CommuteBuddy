import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  subtitle: string;
  actions?: ReactNode;
  badges?: ReactNode;
  className?: string;
}

/**
 * Editorial page header with Archivo Black display title, crisp eyebrow,
 * one-line subtitle, and optional status badges / action slot.
 */
export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  badges,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-col justify-between gap-4 border-b border-border pb-5 sm:flex-row sm:items-end",
        className
      )}
    >
      <div className="min-w-0 space-y-1.5">
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h1 className="font-display text-2xl uppercase tracking-tight text-foreground sm:text-4xl">
          {title}
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">{subtitle}</p>
        {badges ? <div className="flex flex-wrap gap-1.5 pt-1">{badges}</div> : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}

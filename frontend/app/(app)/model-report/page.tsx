"use client";

import {
  AlertTriangle,
  BarChart3,
  Brain,
  CheckCircle2,
  Database,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { DataBadge } from "@/components/data-badge";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { RevealOnScroll } from "@/components/ui/reveal-on-scroll";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { API_URL, api } from "@/lib/api";
import type { ModelReportResponse } from "@/lib/types";

export default function ModelReportPage() {
  const [report, setReport] = useState<ModelReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setReport(await api.get<ModelReportResponse>("/api/ml/model-report"));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load model report"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Evaluation & diagnostics"
        title="Model Report"
        description="Leakage-free pre-trip speed model evaluation on time-based Kaggle splits, charts, and honest limitations."
      >
        <Button
          variant="outline"
          size="sm"
          onClick={load}
          className="rounded-full"
        >
          <RefreshCw className="size-4" aria-hidden="true" /> Refresh
        </Button>
      </PageHeader>

      {loading ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-32 rounded-[24px]" />
            ))}
          </div>
          <Skeleton className="h-64 rounded-[24px]" />
        </div>
      ) : error || !report ? (
        <EmptyState
          icon={BarChart3}
          title="Could not load model report"
          description={error ?? "Missing report metadata."}
          action={
            <Button onClick={load} className="rounded-full">
              Retry
            </Button>
          }
        />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              title="Selected model"
              value={report.best_model.name}
              subtitle="Kaggle real daily data"
              icon={Brain}
              highlighted
            />
            <StatCard
              title="Holdout Test MAE"
              value={`${report.best_model.test_mae} km/h`}
              numericValue={report.best_model.test_mae}
              decimals={3}
              suffix=" km/h"
              subtitle={`RMSE ${report.best_model.rmse} km/h`}
              icon={TrendingUp}
            />
            <StatCard
              title="Holdout Test R²"
              value={String(report.best_model.r2)}
              numericValue={report.best_model.r2}
              decimals={4}
              subtitle="Pre-trip features only"
              icon={BarChart3}
            />
            <StatCard
              title="Dataset & split"
              value={`${report.dataset.rows.toLocaleString()} rows`}
              numericValue={report.dataset.rows}
              subtitle={`${report.dataset.train_rows} train / ${report.dataset.test_rows} test`}
              icon={Database}
            />
          </div>

          <RevealOnScroll>
            <GlassCard>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="eyebrow">
                    Time-based split @ {report.dataset.cutoff_date}
                  </p>
                  <h2 className="font-display mt-1 text-lg uppercase tracking-tight">
                    Model Comparison
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Target: {report.dataset.target} ({report.dataset.target_unit}).
                    Ranked by TimeSeriesSplit CV MAE.
                  </p>
                </div>
                <DataBadge kind="Real data" label="Kaggle" />
              </div>

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Model</TableHead>
                    <TableHead className="text-right">CV MAE (km/h)</TableHead>
                    <TableHead className="text-right">Test MAE (km/h)</TableHead>
                    <TableHead className="text-right">RMSE (km/h)</TableHead>
                    <TableHead className="text-right">R²</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.models.map((m) => (
                    <TableRow key={m.name}>
                      <TableCell className="font-medium">
                        {m.name}
                        {m.name === report.best_model.name && (
                          <Badge className="ml-2 rounded-full bg-[var(--lime)] text-[10px] font-bold text-[#0e1311]">
                            Selected
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {m.cv_mae}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {m.test_mae}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {m.rmse}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {m.r2}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </GlassCard>
          </RevealOnScroll>

          <div className="grid gap-5 lg:grid-cols-2">
            <RevealOnScroll delayMs={60}>
              <GlassCard className="h-full">
                <p className="eyebrow">Feature discipline</p>
                <h3 className="font-display mt-1 text-base uppercase tracking-tight">
                  Leakage prevention
                </h3>

                <div className="mt-4 space-y-4 text-xs">
                  <div>
                    <p className="mb-1.5 flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="size-4" aria-hidden="true" /> Pre-trip
                      features used
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {report.features.all.map((f) => (
                        <Badge key={f} variant="secondary" className="rounded-full">
                          {f}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-1.5 flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="size-4" aria-hidden="true" />{" "}
                      Excluded to avoid leakage
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {report.features.excluded_to_avoid_leakage.map((f) => (
                        <Badge key={f} variant="outline" className="rounded-full">
                          {f}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </div>
              </GlassCard>
            </RevealOnScroll>

            <RevealOnScroll delayMs={120}>
              <GlassCard className="h-full">
                <p className="eyebrow">Transparency</p>
                <h3 className="font-display mt-1 text-base uppercase tracking-tight">
                  Honest limitations
                </h3>
                <div className="mt-3 space-y-2 text-xs leading-relaxed text-muted-foreground">
                  {report.limitations.map((item) => (
                    <p key={item}>• {item}</p>
                  ))}
                </div>
              </GlassCard>
            </RevealOnScroll>
          </div>

          <RevealOnScroll delayMs={140}>
            <GlassCard>
              <div className="mb-4">
                <p className="eyebrow">Holdout plots</p>
                <h3 className="font-display mt-1 text-base uppercase tracking-tight">
                  Diagnostic charts
                </h3>
                <p className="text-xs text-muted-foreground">
                  Generated by <code>backend/ml/train.py</code> on the holdout test split.
                </p>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {Object.entries(report.chart_urls).map(([name, url]) => (
                  <div
                    key={name}
                    className="overflow-hidden rounded-2xl border border-border bg-white p-2"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`${API_URL}${url}`}
                      alt={name}
                      loading="lazy"
                      className="h-auto w-full object-contain"
                    />
                  </div>
                ))}
              </div>
            </GlassCard>
          </RevealOnScroll>
        </div>
      )}
    </div>
  );
}

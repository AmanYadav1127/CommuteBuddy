"use client";

import { AlertTriangle, BarChart3, CheckCircle2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { DataBadge } from "@/components/data-badge";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
      setError(err instanceof Error ? err.message : "Could not load model report");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <PageHeader
        title="Model Report"
        description="Full evaluation of the leakage-free pre-trip traffic speed model, time-based split, charts, and honest limitations."
      >
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="size-4" /> Refresh
        </Button>
      </PageHeader>

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
      ) : error || !report ? (
        <EmptyState
          icon={BarChart3}
          title="Could not load model report"
          description={error ?? "Missing report metadata."}
          action={<Button onClick={load}>Retry</Button>}
        />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Selected model</p>
                <p className="mt-1 text-lg font-bold">{report.best_model.name}</p>
                <DataBadge kind="Real data" label="Kaggle" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Holdout Test MAE</p>
                <p className="mt-1 text-2xl font-bold">
                  {report.best_model.test_mae} km/h
                </p>
                <p className="text-[11px] text-muted-foreground">
                  RMSE {report.best_model.rmse} km/h
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Holdout Test R²</p>
                <p className="mt-1 text-2xl font-bold">{report.best_model.r2}</p>
                <p className="text-[11px] text-muted-foreground">
                  Pre-trip features only (no leakage)
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Dataset &amp; Split</p>
                <p className="mt-1 text-lg font-bold">
                  {report.dataset.rows.toLocaleString()} rows
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {report.dataset.train_rows} train / {report.dataset.test_rows} test
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Model Comparison (Time-based split @ {report.dataset.cutoff_date})
              </CardTitle>
              <CardDescription>
                Target: {report.dataset.target} ({report.dataset.target_unit}). Ranked by TimeSeriesSplit CV MAE.
              </CardDescription>
            </CardHeader>
            <CardContent>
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
                          <Badge className="ml-2 bg-teal-600 text-[10px] text-white">
                            Selected
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">{m.cv_mae}</TableCell>
                      <TableCell className="text-right">{m.test_mae}</TableCell>
                      <TableCell className="text-right">{m.rmse}</TableCell>
                      <TableCell className="text-right">{m.r2}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Leakage prevention</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div>
                  <p className="mb-1 flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="size-4" /> Pre-trip features used
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {report.features.all.map((f) => (
                      <Badge key={f} variant="secondary">
                        {f}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="mb-1 flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="size-4" /> Excluded to avoid leakage
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {report.features.excluded_to_avoid_leakage.map((f) => (
                      <Badge key={f} variant="outline">
                        {f}
                      </Badge>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Honest limitations</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs text-muted-foreground">
                {report.limitations.map((item) => (
                  <p key={item}>• {item}</p>
                ))}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Diagnostic charts</CardTitle>
              <CardDescription>
                Generated by <code>backend/ml/train.py</code> on the holdout test split.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              {Object.entries(report.chart_urls).map(([name, url]) => (
                <div key={name} className="overflow-hidden rounded-xl border bg-white p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${API_URL}${url}`}
                    alt={name}
                    className="h-auto w-full object-contain"
                  />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}

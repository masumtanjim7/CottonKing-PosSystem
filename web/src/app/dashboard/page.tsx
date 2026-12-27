"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AxiosError } from "axios";
import {
  AlertTriangle,
  AreaChart as AreaChartIcon,
  BarChart3,
  Clock,
  PackageCheck,
  Receipt,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import AppShell from "@/components/layout/AppShell";
import api from "@/lib/api";
import { formatBDT, formatCompactBDT, formatShortDate } from "@/lib/format";
import { useAuthStore } from "@/store/authStore";
import type { DashboardSummary } from "@/types/pos";

type ChartMode = "bar" | "area";

interface ChartDatum {
  date: string;
  label: string;
  sales: number;
  purchases: number;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    color?: string;
  }>;
  label?: string;
}

function SalesChartTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-xl border border-slate-700/80 bg-slate-950/95 px-3.5 py-2.5 shadow-2xl backdrop-blur-xl">
      <p className="text-xs font-semibold text-slate-200 mb-1.5">{label}</p>
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div
            key={`${entry.name}-${idx}`}
            className="flex items-center justify-between gap-4 text-xs"
          >
            <span className="flex items-center gap-1.5 text-slate-400">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}
            </span>
            <span className="font-mono font-semibold text-white">
              {formatBDT(entry.value ?? 0)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {Array.from({ length: 5 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 h-32"
          >
            <div className="h-3 w-24 rounded bg-slate-800 mb-4" />
            <div className="h-7 w-32 rounded bg-slate-800 mb-3" />
            <div className="h-3 w-20 rounded bg-slate-800/70" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 h-[400px]" />
        <div className="xl:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 h-[400px]" />
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const selectedBranch = useAuthStore((s) => s.selectedBranch);
  const branchId = selectedBranch?.id ?? null;
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chartMode, setChartMode] = useState<ChartMode>("bar");

  async function loadSummary(isManualRefresh: boolean) {
    if (!accessToken) return;
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const params: Record<string, string> = {};
      if (branchId) {
        params.branch = branchId;
      }
      const { data } = await api.get<DashboardSummary>(
        "/reports/dashboard-summary/",
        { params }
      );
      setSummary(data);
    } catch (err) {
      const axiosErr = err as AxiosError<{ detail?: string }>;
      setError(
        axiosErr.response?.data?.detail ||
          "Failed to load live dashboard metrics. Verify the backend server is running."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (!hasHydrated || !isAuthenticated || !accessToken) return;
    let active = true;

    const params: Record<string, string> = {};
    if (branchId) {
      params.branch = branchId;
    }

    api
      .get<DashboardSummary>("/reports/dashboard-summary/", { params })
      .then(({ data }) => {
        if (!active) return;
        setSummary(data);
        setError(null);
      })
      .catch((err: AxiosError<{ detail?: string }>) => {
        if (!active) return;
        setError(
          err.response?.data?.detail ||
            "Failed to load live dashboard metrics. Verify the backend server is running."
        );
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
        setRefreshing(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, isAuthenticated, accessToken, branchId]);

  const chartData: ChartDatum[] = useMemo(() => {
    if (!summary?.sales_vs_purchases_7d) return [];
    return summary.sales_vs_purchases_7d.map((item) => ({
      date: item.date,
      label: formatShortDate(item.date),
      sales: Number(item.sales) || 0,
      purchases: Number(item.purchases) || 0,
    }));
  }, [summary]);

  const branchLabel = selectedBranch
    ? `${selectedBranch.name} (${selectedBranch.code})`
    : "CottonKing Main Warehouse";

  return (
    <AppShell
      title="Executive Dashboard"
      subtitle={`Live POS & financial overview • ${branchLabel}`}
    >
      {/* Action Header Bar */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-widest text-emerald-400">
            Real-Time Operations
          </p>
          <p className="text-sm text-slate-400 mt-0.5">
            Scope: <span className="text-slate-200 font-medium">{branchLabel}</span>
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadSummary(true)}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:border-slate-700 transition disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-emerald-400 ${
                refreshing ? "animate-spin" : ""
              }`}
            />
            <span>Refresh</span>
          </button>

          <Link
            href="/pos"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-semibold text-slate-950 shadow-lg shadow-emerald-950/40 transition"
          >
            <ShoppingCart className="h-3.5 w-3.5" />
            <span>Open POS Terminal</span>
          </Link>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 text-sm text-rose-200">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadSummary(false)}
            className="self-start sm:self-auto rounded-lg bg-rose-500/20 border border-rose-400/30 px-3 py-1.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/30 transition cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !summary ? (
        <DashboardSkeleton />
      ) : (
        <div className="space-y-6">
          {/* KPI Cards */}
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
            {/* Today's Sales */}
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-5 hover:border-emerald-500/30 transition">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">
                  Today&apos;s Sales
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                  <Receipt className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-2xl font-bold tracking-tight text-white font-mono">
                {formatBDT(summary?.today_sales_total)}
              </p>
              <p className="mt-2 text-xs text-slate-400">
                <span className="font-semibold text-emerald-300">
                  {summary?.today_invoice_count ?? 0}
                </span>{" "}
                completed invoices today
              </p>
            </div>

            {/* Monthly Sales */}
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-5 hover:border-sky-500/30 transition">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">
                  Monthly Sales
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
                  <TrendingUp className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-2xl font-bold tracking-tight text-white font-mono">
                {formatBDT(summary?.monthly_sales)}
              </p>
              <p className="mt-2 text-xs text-slate-400">
                <span className="font-semibold text-sky-300">
                  {summary?.monthly_invoice_count ?? 0}
                </span>{" "}
                invoices this month
              </p>
            </div>

            {/* Total Purchases */}
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-5 hover:border-indigo-500/30 transition">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">
                  Total Purchases
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
                  <ShoppingBag className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-2xl font-bold tracking-tight text-white font-mono">
                {formatBDT(summary?.total_purchases)}
              </p>
              <p className="mt-2 text-xs text-slate-400">
                Received purchase orders
              </p>
            </div>

            {/* Low Stock Alerts */}
            <div
              className={`rounded-2xl border p-5 transition ${
                (summary?.low_stock_variant_count ?? 0) > 0
                  ? "border-amber-500/30 bg-amber-500/[0.06] hover:border-amber-400/50"
                  : "border-slate-800/90 bg-slate-900/70 hover:border-emerald-500/30"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">
                  Low Stock Alerts
                </span>
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                    (summary?.low_stock_variant_count ?? 0) > 0
                      ? "bg-amber-500/15 text-amber-400"
                      : "bg-emerald-500/15 text-emerald-400"
                  }`}
                >
                  {(summary?.low_stock_variant_count ?? 0) > 0 ? (
                    <AlertTriangle className="h-4 w-4" />
                  ) : (
                    <PackageCheck className="h-4 w-4" />
                  )}
                </div>
              </div>
              <p className="mt-3 text-2xl font-bold tracking-tight text-white font-mono">
                {summary?.low_stock_variant_count ?? 0}
              </p>
              <p className="mt-2 text-xs text-slate-400">
                {(summary?.low_stock_variant_count ?? 0) > 0 ? (
                  <Link
                    href="/inventory"
                    className="text-amber-300 hover:underline font-medium"
                  >
                    Variants at/below threshold &rarr;
                  </Link>
                ) : (
                  "All variants healthy"
                )}
              </p>
            </div>

            {/* Active Open Shifts */}
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-5 hover:border-teal-500/30 transition">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">
                  Active Open Shifts
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-500/15 text-teal-400">
                  <Clock className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-2xl font-bold tracking-tight text-white font-mono">
                {summary?.active_open_shifts ?? 0}
              </p>
              <p className="mt-2 text-xs text-slate-400">
                Live cash register terminals
              </p>
            </div>
          </section>

          {/* Chart & Top Selling Variants Grid */}
          <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Last 7 Days Sales vs Purchases Chart */}
            <div className="xl:col-span-7 rounded-2xl border border-slate-800/90 bg-slate-900/70 p-5 sm:p-6 flex flex-col">
              <div className="mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Sales vs Purchases (Last 7 Days)
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Daily revenue compared against received vendor stock (BDT &#2547;)
                  </p>
                </div>

                <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950/80 p-1 self-start">
                  <button
                    type="button"
                    onClick={() => setChartMode("bar")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                      chartMode === "bar"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                    <span>Bar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode("area")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                      chartMode === "area"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <AreaChartIcon className="h-3.5 w-3.5" />
                    <span>Area</span>
                  </button>
                </div>
              </div>

              <div className="w-full h-[320px]">
                {chartData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-sm text-slate-500">
                    No chart data available for this period.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    {chartMode === "bar" ? (
                      <BarChart
                        data={chartData}
                        margin={{ top: 8, right: 12, left: 4, bottom: 0 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="#1e293b"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          stroke="#64748b"
                          fontSize={12}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          stroke="#64748b"
                          fontSize={12}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(val) => formatCompactBDT(val)}
                        />
                        <Tooltip
                          content={<SalesChartTooltip />}
                          cursor={{ fill: "rgba(148, 163, 184, 0.08)" }}
                        />
                        <Legend
                          wrapperStyle={{ fontSize: "12px", paddingTop: "12px" }}
                        />
                        <Bar
                          dataKey="sales"
                          name="Sales"
                          fill="#10b981"
                          radius={[6, 6, 0, 0]}
                          maxBarSize={32}
                        />
                        <Bar
                          dataKey="purchases"
                          name="Purchases"
                          fill="#38bdf8"
                          radius={[6, 6, 0, 0]}
                          maxBarSize={32}
                        />
                      </BarChart>
                    ) : (
                      <AreaChart
                        data={chartData}
                        margin={{ top: 8, right: 12, left: 4, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient
                            id="salesGradient"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="5%"
                              stopColor="#10b981"
                              stopOpacity={0.35}
                            />
                            <stop
                              offset="95%"
                              stopColor="#10b981"
                              stopOpacity={0}
                            />
                          </linearGradient>
                          <linearGradient
                            id="purchasesGradient"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="5%"
                              stopColor="#38bdf8"
                              stopOpacity={0.3}
                            />
                            <stop
                              offset="95%"
                              stopColor="#38bdf8"
                              stopOpacity={0}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="#1e293b"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          stroke="#64748b"
                          fontSize={12}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          stroke="#64748b"
                          fontSize={12}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(val) => formatCompactBDT(val)}
                        />
                        <Tooltip content={<SalesChartTooltip />} />
                        <Legend
                          wrapperStyle={{ fontSize: "12px", paddingTop: "12px" }}
                        />
                        <Area
                          type="monotone"
                          dataKey="sales"
                          name="Sales"
                          stroke="#10b981"
                          strokeWidth={2}
                          fill="url(#salesGradient)"
                        />
                        <Area
                          type="monotone"
                          dataKey="purchases"
                          name="Purchases"
                          stroke="#38bdf8"
                          strokeWidth={2}
                          fill="url(#purchasesGradient)"
                        />
                      </AreaChart>
                    )}
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Top 5 Selling Variants Table */}
            <div className="xl:col-span-5 rounded-2xl border border-slate-800/90 bg-slate-900/70 p-5 sm:p-6 flex flex-col">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Top 5 Selling Variants
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Ranked by units sold across completed invoices
                  </p>
                </div>
                <Link
                  href="/products"
                  className="text-xs font-medium text-emerald-400 hover:text-emerald-300 transition"
                >
                  Catalog &rarr;
                </Link>
              </div>

              {!summary || summary.top_selling_variants.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-950/40 p-8 text-center">
                  <Receipt className="h-8 w-8 text-slate-600 mb-2.5" />
                  <p className="text-sm font-medium text-slate-300">
                    No sales recorded yet
                  </p>
                  <p className="mt-1 text-xs text-slate-500 max-w-xs">
                    Complete your first sale in the POS Terminal to see top-performing
                    CottonKing SKUs ranked here.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto -mx-2 px-2">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        <th className="py-2.5 pr-2">#</th>
                        <th className="py-2.5 px-2">SKU &amp; Variant</th>
                        <th className="py-2.5 px-2 text-right">Units</th>
                        <th className="py-2.5 pl-2 text-right">Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 text-sm">
                      {summary.top_selling_variants.map((item, idx) => (
                        <tr
                          key={item.variant_id}
                          className="hover:bg-slate-800/40 transition"
                        >
                          <td className="py-3 pr-2">
                            <span
                              className={`inline-flex h-6 w-6 items-center justify-center rounded-lg text-xs font-bold ${
                                idx === 0
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-slate-800 text-slate-300"
                              }`}
                            >
                              {idx + 1}
                            </span>
                          </td>
                          <td className="py-3 px-2">
                            <p className="font-medium text-slate-100 leading-snug">
                              {item.product_name}
                            </p>
                            <span className="mt-0.5 inline-block rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[11px] text-emerald-300">
                              {item.sku}
                            </span>
                          </td>
                          <td className="py-3 px-2 text-right font-mono font-semibold text-slate-200">
                            {item.quantity_sold}
                          </td>
                          <td className="py-3 pl-2 text-right font-mono font-semibold text-emerald-300">
                            {formatBDT(item.revenue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}

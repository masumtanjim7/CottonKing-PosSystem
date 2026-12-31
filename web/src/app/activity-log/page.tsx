"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  History,
  Loader2,
  RefreshCw,
  Search,
  User,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import api from "@/lib/api";
import type {
  ActivityLogAPI,
  ActivityLogCategory,
  PaginatedResponse,
} from "@/types/pos";

type CategoryFilter = "ALL" | ActivityLogCategory;

const CATEGORY_OPTIONS: Array<{ id: CategoryFilter; label: string }> = [
  { id: "ALL", label: "All Events" },
  { id: "AUTH", label: "Auth & Security" },
  { id: "ORDER", label: "Orders" },
  { id: "SALE_CHALAN", label: "Sales / Chalans" },
  { id: "DELIVERY", label: "Delivery" },
  { id: "STOCK_ISSUE", label: "Stock Issues" },
  { id: "RETURN", label: "Returns" },
  { id: "GRN", label: "GRN" },
  { id: "PAYMENT", label: "Payments" },
  { id: "EXPENSE", label: "Expenses" },
  { id: "SYSTEM", label: "System" },
];

const CATEGORY_BADGE: Record<ActivityLogCategory, string> = {
  AUTH: "bg-purple-500/15 text-purple-300 border-purple-500/30",
  ORDER: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  SALE_CHALAN: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  DELIVERY: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  STOCK_ISSUE: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  RETURN: "bg-orange-500/15 text-orange-300 border-orange-500/30",
  GRN: "bg-teal-500/15 text-teal-300 border-teal-500/30",
  PAYMENT: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
  EXPENSE: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  SYSTEM: "bg-slate-700/60 text-slate-300 border-slate-600/60",
};

const CATEGORY_LABEL: Record<ActivityLogCategory, string> = {
  AUTH: "Auth & Security",
  ORDER: "Order",
  SALE_CHALAN: "Sale / Chalan",
  DELIVERY: "Delivery",
  STOCK_ISSUE: "Stock Issue",
  RETURN: "Return",
  GRN: "GRN",
  PAYMENT: "Payment",
  EXPENSE: "Expense",
  SYSTEM: "System",
};

function formatDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function ActivityLogPage() {
  const [category, setCategory] = useState<CategoryFilter>("ALL");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(1);

  const [logs, setLogs] = useState<ActivityLogAPI[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [hasPrev, setHasPrev] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number> = { page };
      if (category !== "ALL") params.category = category;
      if (startDate) params.start_date = startDate;
      if (endDate) params.end_date = endDate;
      if (appliedSearch.trim()) params.q = appliedSearch.trim();

      const { data } = await api.get<PaginatedResponse<ActivityLogAPI>>(
        "/core/activity-logs/",
        { params }
      );
      setLogs(Array.isArray(data.results) ? data.results : []);
      setTotalCount(typeof data.count === "number" ? data.count : 0);
      setHasNext(Boolean(data.next));
      setHasPrev(Boolean(data.previous));
    } catch {
      setError("Failed to load activity log entries.");
    } finally {
      setLoading(false);
    }
  }, [category, startDate, endDate, appliedSearch, page]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void fetchLogs();
    }, 0);
    return () => window.clearTimeout(t);
  }, [fetchLogs]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput);
  }

  function handleResetFilters() {
    setCategory("ALL");
    setStartDate("");
    setEndDate("");
    setSearchInput("");
    setAppliedSearch("");
    setPage(1);
  }

  return (
    <AppShell
      title="Activity Log"
      subtitle="Chronological audit trail of orders, chalans, deliveries, stock adjustments, returns, GRNs & finances"
    >
      <div className="space-y-5">
        {/* Filter Panel */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-4">
          {/* Category Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORY_OPTIONS.map((opt) => {
              const active = category === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setCategory(opt.id);
                    setPage(1);
                  }}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    active
                      ? "bg-emerald-500 text-slate-950 shadow-sm"
                      : "border border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700 hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Search & Date Range */}
          <div className="flex flex-col lg:flex-row lg:items-center gap-3">
            <form
              onSubmit={handleSearchSubmit}
              className="flex-1 flex items-center gap-2"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search by Order #, Chalan #, Return #, staff name, or action..."
                  className="w-full rounded-xl border border-slate-800 bg-slate-950/80 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-500/60"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-emerald-500/15 border border-emerald-500/35 px-3.5 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 transition cursor-pointer"
              >
                Search
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/80 px-2.5 py-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Start date"
                  className="bg-transparent text-xs text-slate-200 outline-none"
                />
                <span className="text-slate-600">to</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setPage(1);
                  }}
                  aria-label="End date"
                  className="bg-transparent text-xs text-slate-200 outline-none"
                />
              </div>

              {(category !== "ALL" ||
                startDate ||
                endDate ||
                appliedSearch) && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs text-slate-400 hover:text-white transition cursor-pointer"
                >
                  Clear
                </button>
              )}

              <button
                type="button"
                onClick={() => void fetchLogs()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white transition cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
                <span>Refresh</span>
              </button>
            </div>
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Activity Table */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-emerald-400" />
              <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                Audit Timeline
              </span>
            </div>
            <span className="font-mono text-xs text-slate-400">
              {totalCount} event{totalCount === 1 ? "" : "s"}
            </span>
          </div>

          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-400 gap-2">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
              <span className="text-xs">Loading activity log...</span>
            </div>
          ) : logs.length === 0 ? (
            <div className="py-16 text-center px-4">
              <p className="text-sm font-semibold text-white">
                No activity recorded yet
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Try adjusting your date range, category, or search term.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Staff / User</th>
                    <th className="px-4 py-3">Reference #</th>
                    <th className="px-4 py-3">Action &amp; Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs">
                  {logs.map((entry) => (
                    <tr
                      key={entry.id}
                      className="hover:bg-slate-800/35 transition"
                    >
                      <td className="px-4 py-3.5 whitespace-nowrap font-mono text-[11px] text-slate-400">
                        {formatDateTime(entry.created_at)}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                            CATEGORY_BADGE[entry.category] ??
                            CATEGORY_BADGE.SYSTEM
                          }`}
                        >
                          {CATEGORY_LABEL[entry.category] ?? entry.category}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 text-slate-200 font-medium">
                          <User className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                          <span>{entry.actor_name}</span>
                        </div>
                        {entry.actor_username && (
                          <p className="text-[10px] text-slate-500 pl-5">
                            @{entry.actor_username}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {entry.reference_number ? (
                          <span className="rounded-lg border border-slate-700/80 bg-slate-950 px-2 py-1 font-mono text-[11px] font-semibold text-emerald-300">
                            {entry.reference_number}
                          </span>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 min-w-[260px]">
                        <p className="font-semibold text-white">
                          {entry.action}
                        </p>
                        {entry.description && (
                          <p className="mt-0.5 text-[11px] text-slate-400 leading-relaxed">
                            {entry.description}
                          </p>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination Footer */}
          {(hasPrev || hasNext) && (
            <div className="flex items-center justify-between border-t border-slate-800 px-5 py-3">
              <span className="text-xs text-slate-400">Page {page}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!hasPrev || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  disabled={!hasNext || loading}
                  onClick={() => setPage((p) => p + 1)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}

"use client";

import { FormEvent, useEffect, useState } from "react";
import { AxiosError } from "axios";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CloudOff,
  Lock,
  Loader2,
  RefreshCw,
  Unlock,
  X,
} from "lucide-react";

import api from "@/lib/api";
import { formatBDT } from "@/lib/format";
import { useAuthStore } from "@/store/authStore";
import type {
  BranchSummary,
  CashRegisterShift,
  PaginatedResponse,
  SaleResponse,
} from "@/types/pos";

interface ShiftBarProps {
  branch: BranchSummary | null;
  activeShift: CashRegisterShift | null;
  onShiftChange: (shift: CashRegisterShift | null) => void;
  pendingSyncCount: number;
  isSyncing: boolean;
  onSyncNow: () => void;
  isOfflineCache: boolean;
  isOnline: boolean;
  onToast: (message: string, tone: "success" | "warning" | "error") => void;
}

export default function ShiftBar({
  branch,
  activeShift,
  onShiftChange,
  pendingSyncCount,
  isSyncing,
  onSyncNow,
  isOfflineCache,
  isOnline,
  onToast,
}: ShiftBarProps) {
  const staffProfile = useAuthStore((s) => s.staffProfile);
  const branchId = branch?.id ?? null;
  const cashierId = staffProfile?.id ?? null;

  const [checkingShift, setCheckingShift] = useState(false);

  // Open Shift Modal state
  const [openModalVisible, setOpenModalVisible] = useState(false);
  const [openingCash, setOpeningCash] = useState("0");
  const [openingNotes, setOpeningNotes] = useState("");
  const [openSubmitting, setOpenSubmitting] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);

  // Close Shift Modal state
  const [closeModalVisible, setCloseModalVisible] = useState(false);
  const [expectedCashPreview, setExpectedCashPreview] = useState<number>(0);
  const [loadingExpected, setLoadingExpected] = useState(false);
  const [actualClosingCash, setActualClosingCash] = useState("");
  const [closingNotes, setClosingNotes] = useState("");
  const [closeSubmitting, setCloseSubmitting] = useState(false);
  const [closeError, setCloseError] = useState<string | null>(null);

  useEffect(() => {
    if (!branchId || !cashierId || !isOnline) return;
    let active = true;

    api
      .get<PaginatedResponse<CashRegisterShift>>("/transactions/shifts/", {
        params: {
          status: "OPEN",
          branch: branchId,
          cashier: cashierId,
        },
      })
      .then(({ data }) => {
        if (!active) return;
        const found = data.results?.[0] ?? null;
        onShiftChange(found);
      })
      .catch(() => {
        // Offline or network error — preserve current local shift state
      })
      .finally(() => {
        if (active) setCheckingShift(false);
      });

    return () => {
      active = false;
    };
  }, [branchId, cashierId, isOnline, onShiftChange]);

  async function handleOpenShift(e: FormEvent) {
    e.preventDefault();
    if (!branch) {
      setOpenError("Please select a branch before opening a register shift.");
      return;
    }

    const numericCash = Number(openingCash);
    if (!Number.isFinite(numericCash) || numericCash < 0) {
      setOpenError("Enter a valid non-negative opening cash amount.");
      return;
    }

    setOpenSubmitting(true);
    setOpenError(null);
    try {
      const { data } = await api.post<CashRegisterShift>(
        "/transactions/shifts/open/",
        {
          branch: branch.id,
          opening_cash: numericCash.toFixed(2),
          notes: openingNotes.trim(),
        }
      );
      onShiftChange(data);
      setOpenModalVisible(false);
      setOpeningCash("0");
      setOpeningNotes("");
      onToast(
        `Register shift opened at ${branch.code} with ${formatBDT(data.opening_cash)}`,
        "success"
      );
    } catch (err) {
      const axiosErr = err as AxiosError<{ detail?: string }>;
      setOpenError(
        axiosErr.response?.data?.detail || "Could not open cash register shift."
      );
    } finally {
      setOpenSubmitting(false);
    }
  }

  async function openCloseShiftModal() {
    if (!activeShift) return;
    setCloseError(null);
    setClosingNotes("");
    setCloseModalVisible(true);
    setLoadingExpected(true);

    const baseOpening = Number(activeShift.opening_cash) || 0;
    try {
      const { data } = await api.get<PaginatedResponse<SaleResponse>>(
        "/transactions/sales/",
        {
          params: {
            shift: activeShift.id,
            status: "COMPLETED",
          },
        }
      );

      let cashReceived = 0;
      let cashChange = 0;
      for (const sale of data.results || []) {
        const hasCash = sale.payments.some((p) => p.method === "CASH");
        if (hasCash) {
          for (const p of sale.payments) {
            if (p.method === "CASH") {
              cashReceived += Number(p.amount) || 0;
            }
          }
          cashChange += Number(sale.change_amount) || 0;
        }
      }
      const computedExpected =
        baseOpening + Math.max(0, cashReceived - cashChange);
      setExpectedCashPreview(computedExpected);
      setActualClosingCash(computedExpected.toFixed(2));
    } catch {
      const fallback = Number(activeShift.expected_cash) || baseOpening;
      setExpectedCashPreview(fallback);
      setActualClosingCash(fallback.toFixed(2));
    } finally {
      setLoadingExpected(false);
    }
  }

  async function handleCloseShift(e: FormEvent) {
    e.preventDefault();
    if (!activeShift) return;

    const actualNum = Number(actualClosingCash);
    if (!Number.isFinite(actualNum) || actualNum < 0) {
      setCloseError("Enter a valid non-negative closing cash amount.");
      return;
    }

    setCloseSubmitting(true);
    setCloseError(null);
    try {
      const { data } = await api.post<CashRegisterShift>(
        `/transactions/shifts/${activeShift.id}/close/`,
        {
          actual_closing_cash: actualNum.toFixed(2),
          notes: closingNotes.trim(),
        }
      );
      onShiftChange(null);
      setCloseModalVisible(false);
      onToast(
        `Shift closed. Expected ${formatBDT(data.expected_cash)}, Discrepancy ${formatBDT(data.discrepancy)}`,
        Number(data.discrepancy) === 0 ? "success" : "warning"
      );
    } catch (err) {
      const axiosErr = err as AxiosError<{ detail?: string }>;
      setCloseError(
        axiosErr.response?.data?.detail || "Could not close cash register shift."
      );
    } finally {
      setCloseSubmitting(false);
    }
  }

  const parsedActual = Number(actualClosingCash);
  const discrepancyPreview = Number.isFinite(parsedActual)
    ? parsedActual - expectedCashPreview
    : 0;

  return (
    <>
      {/* POS Top Operations Strip */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/80 px-4 py-3">
        {/* Left: Shift Status */}
        <div className="flex flex-wrap items-center gap-3">
          {!branch ? (
            <div className="flex items-center gap-2 text-xs text-amber-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                Select a specific branch in the top bar to open a register shift
                and process sales.
              </span>
            </div>
          ) : activeShift ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                SHIFT OPEN
              </span>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1 text-slate-400">
                  <Clock className="h-3.5 w-3.5 text-slate-500" />
                  Opened{" "}
                  {new Date(activeShift.opened_at).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <span>
                  Opening Float:{" "}
                  <strong className="font-mono text-white">
                    {formatBDT(activeShift.opening_cash)}
                  </strong>
                </span>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-300">
                <Lock className="h-3.5 w-3.5" />
                NO OPEN SHIFT
              </span>
              <span className="text-xs text-slate-400">
                {checkingShift
                  ? "Checking register status..."
                  : `Open a register shift at ${branch.code} to track cash drawer totals.`}
              </span>
              <button
                type="button"
                onClick={() => {
                  setOpenError(null);
                  setOpenModalVisible(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-xs font-semibold text-slate-950 transition cursor-pointer"
              >
                <Unlock className="h-3.5 w-3.5" />
                <span>Open Register Shift</span>
              </button>
            </div>
          )}
        </div>

        {/* Right: Offline Cache Indicator, Sync Now & Close Shift */}
        <div className="flex flex-wrap items-center gap-2">
          {isOfflineCache && (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-300">
              <CloudOff className="h-3.5 w-3.5" />
              <span>IndexedDB Cache</span>
            </span>
          )}

          <button
            type="button"
            onClick={onSyncNow}
            disabled={isSyncing}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition cursor-pointer disabled:opacity-60 ${
              pendingSyncCount > 0
                ? "border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                : "border-slate-700/80 bg-slate-950/70 text-slate-300 hover:bg-slate-800"
            }`}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                isSyncing
                  ? "animate-spin text-emerald-400"
                  : pendingSyncCount > 0
                  ? "text-amber-300"
                  : "text-emerald-400"
              }`}
            />
            <span>{isSyncing ? "Syncing..." : "Sync Now"}</span>
            {pendingSyncCount > 0 && (
              <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1.5 font-mono text-[11px] font-bold text-slate-950">
                {pendingSyncCount}
              </span>
            )}
          </button>

          {activeShift && (
            <button
              type="button"
              onClick={() => void openCloseShiftModal()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Close Shift</span>
            </button>
          )}
        </div>
      </div>

      {/* Open Shift Modal */}
      {openModalVisible && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700/80 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-white">
                  Open Register Shift
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {branch?.code} — {branch?.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpenModalVisible(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {openError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{openError}</span>
              </div>
            )}

            <form onSubmit={handleOpenShift} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Opening Cash Float (BDT &#2547;)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  autoFocus
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-base font-semibold text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Notes (optional)
                </label>
                <input
                  type="text"
                  value={openingNotes}
                  onChange={(e) => setOpeningNotes(e.target.value)}
                  placeholder="e.g. Morning counter opening"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setOpenModalVisible(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={openSubmitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-semibold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {openSubmitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  <span>Start Shift</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Close Shift Modal */}
      {closeModalVisible && activeShift && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700/80 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-white">
                  Close Register Shift
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Reconcile physical cash drawer against expected sales
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCloseModalVisible(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {closeError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{closeError}</span>
              </div>
            )}

            <div className="mb-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-2 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>Opening Cash</span>
                <span className="font-mono text-slate-200">
                  {formatBDT(activeShift.opening_cash)}
                </span>
              </div>
              <div className="flex justify-between text-slate-300 font-medium">
                <span>Expected Cash in Drawer</span>
                <span className="font-mono text-emerald-300 font-semibold">
                  {loadingExpected ? "Calculating..." : formatBDT(expectedCashPreview)}
                </span>
              </div>
              <div className="border-t border-slate-800 pt-2 flex justify-between items-center">
                <span className="text-slate-400">Discrepancy Preview</span>
                <span
                  className={`font-mono font-bold ${
                    Math.abs(discrepancyPreview) < 0.01
                      ? "text-emerald-400"
                      : discrepancyPreview > 0
                      ? "text-sky-400"
                      : "text-rose-400"
                  }`}
                >
                  {discrepancyPreview > 0 ? "+" : ""}
                  {formatBDT(discrepancyPreview)}
                </span>
              </div>
            </div>

            <form onSubmit={handleCloseShift} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Actual Counted Cash (BDT &#2547;)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  autoFocus
                  value={actualClosingCash}
                  onChange={(e) => setActualClosingCash(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-base font-semibold text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Closing Notes (optional)
                </label>
                <input
                  type="text"
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  placeholder="e.g. Verified and handed over to manager"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCloseModalVisible(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={closeSubmitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-500 hover:bg-rose-400 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 cursor-pointer"
                >
                  {closeSubmitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  <span>Confirm Close Shift</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

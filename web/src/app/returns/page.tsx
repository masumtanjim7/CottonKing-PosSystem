"use client";

import { useCallback, useEffect, useState } from "react";
import { AxiosError } from "axios";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  X,
  XCircle,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import api from "@/lib/api";
import type {
  PaginatedResponse,
  ReturnInspectionStatus,
  SaleReturnAPI,
} from "@/types/pos";

const STATUS_TABS: Array<{
  id: ReturnInspectionStatus;
  label: string;
  accent: string;
}> = [
  {
    id: "PENDING_INSPECTION",
    label: "Pending Check",
    accent: "text-amber-300",
  },
  {
    id: "CONFIRMED_RESTOCKED",
    label: "Confirmed & Restocked",
    accent: "text-emerald-300",
  },
  {
    id: "REJECTED_DAMAGED",
    label: "Damaged / Rejected",
    accent: "text-rose-300",
  },
];

const STATUS_BADGE: Record<ReturnInspectionStatus, string> = {
  PENDING_INSPECTION:
    "bg-amber-500/15 text-amber-300 border-amber-500/35",
  CONFIRMED_RESTOCKED:
    "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
  REJECTED_DAMAGED: "bg-rose-500/15 text-rose-300 border-rose-500/35",
};

const STATUS_LABEL: Record<ReturnInspectionStatus, string> = {
  PENDING_INSPECTION: "Pending Check",
  CONFIRMED_RESTOCKED: "Confirmed & Restocked",
  REJECTED_DAMAGED: "Damaged / Rejected",
};

function formatCurrency(val: string | number): string {
  const num = typeof val === "string" ? parseFloat(val) : val;
  if (Number.isNaN(num)) return "৳0.00";
  return `৳${num.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface InspectQtyDraft {
  approved_restock_qty: number;
  damaged_qty: number;
}

export default function ReturnProductsPage() {
  const [activeTab, setActiveTab] =
    useState<ReturnInspectionStatus>("PENDING_INSPECTION");
  const [returns, setReturns] = useState<SaleReturnAPI[]>([]);
  const [counts, setCounts] = useState<Record<ReturnInspectionStatus, number>>({
    PENDING_INSPECTION: 0,
    CONFIRMED_RESTOCKED: 0,
    REJECTED_DAMAGED: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Inspect & Confirm Modal state
  const [inspectTarget, setInspectTarget] = useState<SaleReturnAPI | null>(
    null
  );
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, InspectQtyDraft>>(
    {}
  );
  const [inspectionNotes, setInspectionNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadTabCounts = useCallback(async () => {
    try {
      const [pendingRes, confirmedRes, rejectedRes] = await Promise.all([
        api.get<PaginatedResponse<SaleReturnAPI>>("/transactions/returns/", {
          params: { inspection_status: "PENDING_INSPECTION", page_size: 1 },
        }),
        api.get<PaginatedResponse<SaleReturnAPI>>("/transactions/returns/", {
          params: { inspection_status: "CONFIRMED_RESTOCKED", page_size: 1 },
        }),
        api.get<PaginatedResponse<SaleReturnAPI>>("/transactions/returns/", {
          params: { inspection_status: "REJECTED_DAMAGED", page_size: 1 },
        }),
      ]);
      setCounts({
        PENDING_INSPECTION: pendingRes.data.count ?? 0,
        CONFIRMED_RESTOCKED: confirmedRes.data.count ?? 0,
        REJECTED_DAMAGED: rejectedRes.data.count ?? 0,
      });
    } catch {
      // ignore count refresh failure
    }
  }, []);

  const loadReturns = useCallback(
    async (statusFilter: ReturnInspectionStatus) => {
      setLoading(true);
      setError(null);
      try {
        const { data } = await api.get<PaginatedResponse<SaleReturnAPI>>(
          "/transactions/returns/",
          { params: { inspection_status: statusFilter, page_size: 50 } }
        );
        setReturns(Array.isArray(data.results) ? data.results : []);
        void loadTabCounts();
      } catch {
        setError("Failed to load returned products from the server.");
      } finally {
        setLoading(false);
      }
    },
    [loadTabCounts]
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadReturns(activeTab);
    }, 0);
    return () => window.clearTimeout(t);
  }, [activeTab, loadReturns]);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3800);
  }

  function openInspectModal(ret: SaleReturnAPI) {
    const initial: Record<string, InspectQtyDraft> = {};
    for (const item of ret.items) {
      initial[item.id] = {
        approved_restock_qty: item.quantity,
        damaged_qty: 0,
      };
    }
    setQtyDrafts(initial);
    setInspectionNotes("");
    setModalError(null);
    setInspectTarget(ret);
  }

  function updateItemRestockQty(
    itemId: string,
    maxQty: number,
    rawRestock: number
  ) {
    const restock = Math.max(0, Math.min(maxQty, Math.floor(rawRestock || 0)));
    setQtyDrafts((prev) => ({
      ...prev,
      [itemId]: {
        approved_restock_qty: restock,
        damaged_qty: maxQty - restock,
      },
    }));
  }

  function updateItemDamagedQty(
    itemId: string,
    maxQty: number,
    rawDamaged: number
  ) {
    const damaged = Math.max(0, Math.min(maxQty, Math.floor(rawDamaged || 0)));
    setQtyDrafts((prev) => ({
      ...prev,
      [itemId]: {
        approved_restock_qty: maxQty - damaged,
        damaged_qty: damaged,
      },
    }));
  }

  async function handleConfirmRestock() {
    if (!inspectTarget) return;
    setSubmitting(true);
    setModalError(null);

    try {
      const itemsPayload = inspectTarget.items.map((item) => {
        const draft = qtyDrafts[item.id] ?? {
          approved_restock_qty: item.quantity,
          damaged_qty: 0,
        };
        return {
          item_id: item.id,
          approved_restock_qty: draft.approved_restock_qty,
          damaged_qty: draft.damaged_qty,
        };
      });

      const totalGood = itemsPayload.reduce(
        (sum, i) => sum + i.approved_restock_qty,
        0
      );

      await api.post(
        `/transactions/returns/${inspectTarget.id}/confirm-restock/`,
        {
          items: itemsPayload,
          inspection_notes: inspectionNotes.trim(),
        }
      );

      setInspectTarget(null);
      window.dispatchEvent(new Event("cottonking:returns-changed"));
      window.dispatchEvent(new Event("cottonking:notifications-changed"));
      showToast(
        `${inspectTarget.return_number} inspected: ${totalGood} good unit${
          totalGood === 1 ? "" : "s"
        } added back to CottonKing Main Warehouse stock.`
      );
      await loadReturns(activeTab);
    } catch (err) {
      const axiosErr = err as AxiosError<{ detail?: string }>;
      setModalError(
        axiosErr.response?.data?.detail ||
          "Failed to confirm inspection and update warehouse stock."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRejectAllDamaged() {
    if (!inspectTarget) return;
    setSubmitting(true);
    setModalError(null);

    try {
      await api.post(`/transactions/returns/${inspectTarget.id}/reject/`, {
        inspection_notes:
          inspectionNotes.trim() || "Marked all returned items as damaged.",
      });

      setInspectTarget(null);
      window.dispatchEvent(new Event("cottonking:returns-changed"));
      window.dispatchEvent(new Event("cottonking:notifications-changed"));
      showToast(
        `${inspectTarget.return_number} marked Damaged / Rejected. 0 units added to sellable stock.`
      );
      await loadReturns(activeTab);
    } catch (err) {
      const axiosErr = err as AxiosError<{ detail?: string }>;
      setModalError(
        axiosErr.response?.data?.detail ||
          "Failed to mark return as damaged/rejected."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell
      title="Return Products"
      subtitle="Warehouse inspection quarantine — returned goods only enter sellable stock after verification"
    >
      <div className="space-y-5">
        {/* Tabs & Refresh */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex flex-wrap items-center gap-2">
            {STATUS_TABS.map((tab) => {
              const active = activeTab === tab.id;
              const badgeCount = counts[tab.id];
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                    active
                      ? "bg-emerald-500 text-slate-950 shadow-sm"
                      : "border border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700 hover:text-white"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                      active
                        ? "bg-slate-950/20 text-slate-950"
                        : tab.id === "PENDING_INSPECTION" && badgeCount > 0
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {badgeCount}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void loadReturns(activeTab)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white transition cursor-pointer disabled:opacity-50 self-start sm:self-auto"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            <span>Refresh</span>
          </button>
        </div>

        {/* Quarantine Warning Banner for Pending Inspection */}
        {activeTab === "PENDING_INSPECTION" && (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3.5 text-amber-100">
            <ShieldAlert className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Stock Quarantine Active
              </p>
              <p className="mt-0.5 text-xs text-amber-100/90 leading-relaxed">
                Returned items are held in quarantine and will{" "}
                <strong className="font-semibold text-white">NOT</strong> enter
                warehouse stock until checked and confirmed. Inspect each return
                below to separate sellable units from damaged items.
              </p>
            </div>
          </div>
        )}

        {toast && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-200">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-200">
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Returns List */}
        {loading ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/50 py-16 text-slate-400 gap-2">
            <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
            <span className="text-xs">Loading return records...</span>
          </div>
        ) : returns.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 py-16 text-center px-4">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-800 bg-slate-950 text-slate-500">
              <RotateCcw className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-white">
              No returns in {STATUS_LABEL[activeTab]}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {activeTab === "PENDING_INSPECTION"
                ? "All returned products have been inspected."
                : "Inspected return records will appear here."}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {returns.map((ret) => {
              const totalQty = ret.items.reduce((s, i) => s + i.quantity, 0);
              const totalApproved = ret.items.reduce(
                (s, i) => s + (i.approved_restock_qty || 0),
                0
              );
              const totalDamaged = ret.items.reduce(
                (s, i) => s + (i.damaged_qty || 0),
                0
              );

              return (
                <div
                  key={ret.id}
                  className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden"
                >
                  {/* Card Header */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-800/80 bg-slate-950/50 px-5 py-3.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-sm font-bold text-white">
                        {ret.return_number}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                          STATUS_BADGE[ret.inspection_status]
                        }`}
                      >
                        {STATUS_LABEL[ret.inspection_status]}
                      </span>
                      <span className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-300">
                        {ret.return_type}
                      </span>
                      {ret.original_chalan_number && (
                        <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                          Chalan: {ret.original_chalan_number}
                        </span>
                      )}
                      <span className="font-mono text-[11px] text-slate-400">
                        Inv: {ret.original_invoice_number}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="text-right">
                        <p className="text-[10px] uppercase tracking-wider text-slate-500">
                          Refund Value
                        </p>
                        <p className="font-mono text-sm font-bold text-emerald-300">
                          {formatCurrency(ret.total_refund_amount)}
                        </p>
                      </div>

                      {ret.inspection_status === "PENDING_INSPECTION" && (
                        <button
                          type="button"
                          onClick={() => openInspectModal(ret)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 shadow-md transition cursor-pointer"
                        >
                          <ClipboardCheck className="h-4 w-4" />
                          <span>Inspect &amp; Confirm</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Metadata Strip */}
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-slate-800/60 px-5 py-2.5 text-xs text-slate-400">
                    <span>
                      Client:{" "}
                      <strong className="text-slate-200">
                        {ret.customer_name || "Walk-in Customer"}
                      </strong>
                      {ret.outlet_name ? ` (${ret.outlet_name})` : ""}
                    </span>
                    <span>
                      Logged:{" "}
                      <strong className="text-slate-200">
                        {formatDateTime(ret.created_at)}
                      </strong>
                      {ret.processed_by_username
                        ? ` by @${ret.processed_by_username}`
                        : ""}
                    </span>
                    <span>
                      Total Returned:{" "}
                      <strong className="font-mono text-white">
                        {totalQty} pcs
                      </strong>
                    </span>
                    {ret.inspection_status !== "PENDING_INSPECTION" && (
                      <span>
                        Inspected:{" "}
                        <strong className="text-slate-200">
                          {formatDateTime(ret.inspected_at)}
                        </strong>
                        {ret.inspected_by_username
                          ? ` by @${ret.inspected_by_username}`
                          : ""}
                      </span>
                    )}
                    {ret.inspection_status !== "PENDING_INSPECTION" && (
                      <span>
                        Result:{" "}
                        <strong className="font-mono text-emerald-300">
                          {totalApproved} restocked
                        </strong>
                        {" / "}
                        <strong className="font-mono text-rose-300">
                          {totalDamaged} damaged
                        </strong>
                      </span>
                    )}
                  </div>

                  {/* Items Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-800/70 bg-slate-950/30 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          <th className="px-5 py-2.5">Product &amp; Variant</th>
                          <th className="px-4 py-2.5">SKU</th>
                          <th className="px-4 py-2.5 text-right">
                            Returned Qty
                          </th>
                          {ret.inspection_status !== "PENDING_INSPECTION" && (
                            <>
                              <th className="px-4 py-2.5 text-right">
                                Restocked (Good)
                              </th>
                              <th className="px-4 py-2.5 text-right">
                                Damaged
                              </th>
                            </>
                          )}
                          <th className="px-5 py-2.5 text-right">
                            Refund Amount
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {ret.items.map((item) => {
                          const variantTags = [
                            item.size,
                            item.color,
                            item.pack_size,
                          ]
                            .filter(Boolean)
                            .join(" / ");
                          return (
                            <tr key={item.id}>
                              <td className="px-5 py-2.5">
                                <span className="font-medium text-white">
                                  {item.product_name}
                                </span>
                                {variantTags && (
                                  <span className="ml-2 text-[11px] text-slate-400">
                                    ({variantTags})
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400">
                                {item.sku}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono font-semibold text-white">
                                {item.quantity}
                              </td>
                              {ret.inspection_status !==
                                "PENDING_INSPECTION" && (
                                <>
                                  <td className="px-4 py-2.5 text-right font-mono font-semibold text-emerald-300">
                                    {item.approved_restock_qty}
                                  </td>
                                  <td className="px-4 py-2.5 text-right font-mono font-semibold text-rose-300">
                                    {item.damaged_qty}
                                  </td>
                                </>
                              )}
                              <td className="px-5 py-2.5 text-right font-mono text-slate-200">
                                {formatCurrency(item.refund_amount)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Reason / Notes Footer */}
                  {(ret.reason || ret.inspection_notes) && (
                    <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-slate-800/70 bg-slate-950/30 px-5 py-2.5 text-[11px] text-slate-400">
                      {ret.reason && (
                        <span>
                          Return Reason:{" "}
                          <span className="text-slate-200">{ret.reason}</span>
                        </span>
                      )}
                      {ret.inspection_notes && (
                        <span>
                          Inspection Notes:{" "}
                          <span className="text-emerald-200">
                            {ret.inspection_notes}
                          </span>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Inspect & Confirm Modal */}
      {inspectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-[#0f172a] shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <PackageCheck className="h-5 w-5 text-emerald-400" />
                  <span>Inspect Return: {inspectTarget.return_number}</span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Verify each item&apos;s physical condition. Only Good Restock
                  Qty will be added to warehouse stock.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !submitting && setInspectTarget(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
              <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                <span>
                  Restock Qty (Good) + Damaged Qty automatically balances to
                  each item&apos;s Returned Qty.
                </span>
              </div>

              {modalError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                  <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="rounded-xl border border-slate-800 overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/70 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="px-4 py-2.5">Item</th>
                      <th className="px-3 py-2.5 text-center">Returned</th>
                      <th className="px-3 py-2.5 text-center">
                        Restock (Good)
                      </th>
                      <th className="px-3 py-2.5 text-center">Damaged</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {inspectTarget.items.map((item) => {
                      const draft = qtyDrafts[item.id] ?? {
                        approved_restock_qty: item.quantity,
                        damaged_qty: 0,
                      };
                      const tags = [item.size, item.color, item.pack_size]
                        .filter(Boolean)
                        .join(" / ");
                      return (
                        <tr key={item.id}>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-white">
                              {item.product_name}
                            </p>
                            <p className="text-[11px] text-slate-400 font-mono">
                              {item.sku}
                              {tags ? ` • ${tags}` : ""}
                            </p>
                          </td>
                          <td className="px-3 py-3 text-center font-mono font-bold text-slate-200">
                            {item.quantity}
                          </td>
                          <td className="px-3 py-3 text-center">
                            <input
                              type="number"
                              min={0}
                              max={item.quantity}
                              value={draft.approved_restock_qty}
                              onChange={(e) =>
                                updateItemRestockQty(
                                  item.id,
                                  item.quantity,
                                  Number(e.target.value)
                                )
                              }
                              className="w-20 rounded-lg border border-emerald-500/40 bg-slate-950 px-2.5 py-1.5 text-center font-mono text-xs font-bold text-emerald-300 outline-none focus:border-emerald-400"
                            />
                          </td>
                          <td className="px-3 py-3 text-center">
                            <input
                              type="number"
                              min={0}
                              max={item.quantity}
                              value={draft.damaged_qty}
                              onChange={(e) =>
                                updateItemDamagedQty(
                                  item.id,
                                  item.quantity,
                                  Number(e.target.value)
                                )
                              }
                              className="w-20 rounded-lg border border-rose-500/40 bg-slate-950 px-2.5 py-1.5 text-center font-mono text-xs font-bold text-rose-300 outline-none focus:border-rose-400"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div>
                <label
                  htmlFor="inspection-notes"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  Inspection Notes
                </label>
                <textarea
                  id="inspection-notes"
                  rows={3}
                  value={inspectionNotes}
                  onChange={(e) => setInspectionNotes(e.target.value)}
                  placeholder="e.g. Verified seal & packaging; 2 pcs torn box marked damaged."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-500/60"
                />
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 border-t border-slate-800 bg-slate-950/60 px-6 py-4">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleRejectAllDamaged()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs font-bold text-rose-300 hover:bg-rose-500/25 transition cursor-pointer disabled:opacity-50"
              >
                <XCircle className="h-4 w-4" />
                <span>Mark All Damaged</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setInspectTarget(null)}
                  className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:text-white transition cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmRestock()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-lg transition cursor-pointer disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  <span>Confirm &amp; Add to Stock</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

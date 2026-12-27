"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  Loader2,
  PackageCheck,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import api, { extractApiError, fetchAllPages } from "@/lib/api";
import { formatBDT } from "@/lib/format";
import { useAuthStore } from "@/store/authStore";
import type {
  ProductVariantAPI,
  PurchaseAPI,
  PurchasePaymentStatus,
  PurchaseStatus,
  VendorAPI,
} from "@/types/pos";

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "error";
}

interface PurchaseLineDraft {
  id: string;
  variant: string;
  quantity: string;
  unit_cost: string;
}

const PO_STATUS_STYLES: Record<PurchaseStatus, string> = {
  DRAFT: "border-amber-500/35 bg-amber-500/15 text-amber-300",
  RECEIVED: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
  CANCELLED: "border-rose-500/35 bg-rose-500/15 text-rose-300",
};

const PAY_STATUS_STYLES: Record<PurchasePaymentStatus, string> = {
  PAID: "bg-emerald-500/15 text-emerald-300",
  PARTIAL: "bg-sky-500/15 text-sky-300",
  UNPAID: "bg-rose-500/15 text-rose-300",
};

export default function PurchasesPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const branches = useAuthStore((s) => s.branches);
  const selectedBranch = useAuthStore((s) => s.selectedBranch);
  const globalBranchId = selectedBranch?.id ?? "";

  const [purchases, setPurchases] = useState<PurchaseAPI[]>([]);
  const [vendors, setVendors] = useState<VendorAPI[]>([]);
  const [variants, setVariants] = useState<ProductVariantAPI[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [branchFilter, setBranchFilter] = useState("");
  const [vendorFilter, setVendorFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [receivingId, setReceivingId] = useState<string | null>(null);

  // Detail modal
  const [viewingPurchase, setViewingPurchase] = useState<PurchaseAPI | null>(
    null
  );

  // New PO modal
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [poBranch, setPoBranch] = useState("");
  const [poVendor, setPoVendor] = useState("");
  const [poDiscount, setPoDiscount] = useState("0");
  const [poTax, setPoTax] = useState("0");
  const [poPaid, setPoPaid] = useState("0");
  const [poNotes, setPoNotes] = useState("");
  const [poLines, setPoLines] = useState<PurchaseLineDraft[]>([
    { id: "line-1", variant: "", quantity: "10", unit_cost: "" },
  ]);
  const [poSaving, setPoSaving] = useState(false);
  const [poError, setPoError] = useState<string | null>(null);

  // Toast
  const [toast, setToast] = useState<ToastState | null>(null);
  const showToast = useCallback(
    (message: string, tone: "success" | "error" = "success") => {
      const id = Date.now();
      setToast({ id, message, tone });
      window.setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, 4500);
    },
    []
  );

  const effectiveBranchId = branchFilter || globalBranchId;

  const loadPurchases = useCallback(async () => {
    const params: Record<string, string> = {};
    if (effectiveBranchId) params.branch = effectiveBranchId;
    if (vendorFilter) params.vendor = vendorFilter;
    if (statusFilter) params.status = statusFilter;
    const list = await fetchAllPages<PurchaseAPI>(
      "/transactions/purchases/",
      params
    );
    setPurchases(list);
  }, [effectiveBranchId, vendorFilter, statusFilter]);

  // Load vendors & variants once for filters and PO form
  useEffect(() => {
    if (!hasHydrated || !accessToken) return;
    let active = true;
    Promise.all([
      fetchAllPages<VendorAPI>("/parties/vendors/", { is_active: true }),
      fetchAllPages<ProductVariantAPI>("/catalog/variants/", {
        is_active: true,
      }),
    ])
      .then(([vendorList, variantList]) => {
        if (!active) return;
        setVendors(vendorList);
        setVariants(variantList);
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken]);

  // Load purchases when filters change
  useEffect(() => {
    if (!hasHydrated || !accessToken) return;
    let active = true;
    const params: Record<string, string> = {};
    if (effectiveBranchId) params.branch = effectiveBranchId;
    if (vendorFilter) params.vendor = vendorFilter;
    if (statusFilter) params.status = statusFilter;

    fetchAllPages<PurchaseAPI>("/transactions/purchases/", params)
      .then((list) => {
        if (active) setPurchases(list);
      })
      .catch((err) => {
        if (active) {
          showToast(
            extractApiError(err, "Failed to load purchase orders."),
            "error"
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    hasHydrated,
    accessToken,
    effectiveBranchId,
    vendorFilter,
    statusFilter,
    showToast,
  ]);

  async function handleManualRefresh() {
    setRefreshing(true);
    try {
      await loadPurchases();
    } catch (err) {
      showToast(extractApiError(err, "Refresh failed."), "error");
    } finally {
      setRefreshing(false);
    }
  }

  function openNewPoModal() {
    const defaultBranch =
      selectedBranch?.id ||
      branches.find((b) => b.branch_type === "WAREHOUSE")?.id ||
      branches[0]?.id ||
      "";
    const firstVar = variants[0];
    setPoBranch(defaultBranch);
    setPoVendor(vendors[0]?.id || "");
    setPoDiscount("0");
    setPoTax("0");
    setPoPaid("0");
    setPoNotes("");
    setPoLines([
      {
        id: `line-${Date.now()}`,
        variant: firstVar?.id || "",
        quantity: "10",
        unit_cost: firstVar ? firstVar.cost_price : "",
      },
    ]);
    setPoError(null);
    setCreateModalOpen(true);
  }

  function addPoLine() {
    setPoLines((prev) => [
      ...prev,
      {
        id: `line-${Date.now()}-${prev.length}`,
        variant: "",
        quantity: "10",
        unit_cost: "",
      },
    ]);
  }

  function updatePoLine(id: string, patch: Partial<PurchaseLineDraft>) {
    setPoLines((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next = { ...row, ...patch };
        if (patch.variant !== undefined) {
          const found = variants.find((v) => v.id === patch.variant);
          if (found && !row.unit_cost) {
            next.unit_cost = found.cost_price;
          } else if (found) {
            next.unit_cost = found.cost_price;
          }
        }
        return next;
      })
    );
  }

  function removePoLine(id: string) {
    setPoLines((prev) =>
      prev.length > 1 ? prev.filter((row) => row.id !== id) : prev
    );
  }

  const poSubtotal = useMemo(() => {
    return poLines.reduce((sum, row) => {
      const qty = parseInt(row.quantity, 10);
      const cost = Number(row.unit_cost);
      if (Number.isFinite(qty) && qty > 0 && Number.isFinite(cost) && cost >= 0) {
        return sum + qty * cost;
      }
      return sum;
    }, 0);
  }, [poLines]);

  const poGrandTotal = useMemo(() => {
    const disc = Number(poDiscount) || 0;
    const tax = Number(poTax) || 0;
    return Math.max(0, poSubtotal - disc + tax);
  }, [poSubtotal, poDiscount, poTax]);

  async function handleCreatePurchase(e: FormEvent) {
    e.preventDefault();
    setPoError(null);

    if (!poBranch || !poVendor) {
      setPoError("Branch and vendor are required.");
      return;
    }

    const validItems = poLines
      .map((row) => ({
        variant: row.variant,
        quantity: parseInt(row.quantity, 10),
        unit_cost: Number(row.unit_cost),
      }))
      .filter(
        (row) =>
          row.variant &&
          Number.isFinite(row.quantity) &&
          row.quantity > 0 &&
          Number.isFinite(row.unit_cost) &&
          row.unit_cost >= 0
      );

    if (validItems.length === 0) {
      setPoError("Add at least one valid product variant line item.");
      return;
    }

    setPoSaving(true);
    try {
      const { data } = await api.post<PurchaseAPI>("/transactions/purchases/", {
        branch: poBranch,
        vendor: poVendor,
        discount_amount: (Number(poDiscount) || 0).toFixed(2),
        tax_amount: (Number(poTax) || 0).toFixed(2),
        paid_amount: (Number(poPaid) || 0).toFixed(2),
        notes: poNotes.trim(),
        items: validItems.map((i) => ({
          variant: i.variant,
          quantity: i.quantity,
          unit_cost: i.unit_cost.toFixed(2),
        })),
      });
      setCreateModalOpen(false);
      showToast(
        `Created draft purchase order ${data.purchase_number} (${formatBDT(data.total_amount)}).`
      );
      await loadPurchases();
    } catch (err) {
      setPoError(extractApiError(err, "Failed to create purchase order."));
    } finally {
      setPoSaving(false);
    }
  }

  async function handleReceivePurchase(po: PurchaseAPI) {
    setReceivingId(po.id);
    try {
      const { data } = await api.post<PurchaseAPI>(
        `/transactions/purchases/${po.id}/receive/`
      );
      showToast(
        `Received ${data.purchase_number} into ${data.branch_code} stock and posted to accounting.`
      );
      await loadPurchases();
      if (viewingPurchase?.id === po.id) {
        setViewingPurchase(data);
      }
    } catch (err) {
      showToast(extractApiError(err, "Failed to receive purchase order."), "error");
    } finally {
      setReceivingId(null);
    }
  }

  return (
    <AppShell
      title="Purchases & Receiving"
      subtitle="Vendor purchase orders, warehouse stock receiving, and automated inventory/payable posting"
    >
      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed top-20 right-5 z-50 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium shadow-2xl backdrop-blur-xl max-w-md ${
            toast.tone === "success"
              ? "border-emerald-500/40 bg-emerald-950/95 text-emerald-100"
              : "border-rose-500/40 bg-rose-950/95 text-rose-100"
          }`}
        >
          {toast.tone === "success" ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Filter & Actions Bar */}
      <div className="mb-6 flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by branch"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 outline-none focus:border-emerald-400"
          >
            <option value="">
              {selectedBranch
                ? `Active: ${selectedBranch.code}`
                : "All Branches"}
            </option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} — {b.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by vendor"
            value={vendorFilter}
            onChange={(e) => setVendorFilter(e.target.value)}
            className="rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 outline-none focus:border-emerald-400"
          >
            <option value="">All Vendors</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
                {v.company_name ? ` (${v.company_name})` : ""}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 outline-none focus:border-emerald-400"
          >
            <option value="">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="RECEIVED">Received</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 transition cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-emerald-400 ${
                refreshing ? "animate-spin" : ""
              }`}
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={openNewPoModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 transition cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Purchase Order</span>
          </button>
        </div>
      </div>

      {/* Purchases Table */}
      <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
            <span>Loading purchase orders...</span>
          </div>
        ) : purchases.length === 0 ? (
          <div className="p-12 text-center text-slate-400">
            <ShoppingBag className="mx-auto h-9 w-9 text-slate-600 mb-2" />
            <p className="text-sm font-medium text-slate-300">
              No purchase orders found
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Create a draft purchase order from a vendor and receive stock into
              your warehouse.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">PO Number</th>
                  <th className="py-3 px-3">Branch</th>
                  <th className="py-3 px-3">Vendor</th>
                  <th className="py-3 px-3 text-right">Total</th>
                  <th className="py-3 px-3 text-right">Paid</th>
                  <th className="py-3 px-3">Payment</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-xs">
                {purchases.map((po) => {
                  const isBusy = receivingId === po.id;
                  return (
                    <tr
                      key={po.id}
                      className="hover:bg-slate-800/40 transition"
                    >
                      <td className="py-3.5 px-4">
                        <p className="font-mono font-bold text-white">
                          {po.purchase_number}
                        </p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {po.items.length} line
                          {po.items.length !== 1 ? "s" : ""} •{" "}
                          {new Date(po.created_at).toLocaleDateString("en-GB", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </p>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-slate-200">
                        {po.branch_code}
                      </td>
                      <td className="py-3.5 px-3 font-medium text-slate-200">
                        {po.vendor_name}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-bold text-white">
                        {formatBDT(po.total_amount)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono text-slate-300">
                        {formatBDT(po.paid_amount)}
                      </td>
                      <td className="py-3.5 px-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            PAY_STATUS_STYLES[po.payment_status]
                          }`}
                        >
                          {po.payment_status}
                        </span>
                      </td>
                      <td className="py-3.5 px-3">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            PO_STATUS_STYLES[po.status]
                          }`}
                        >
                          {po.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingPurchase(po)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 cursor-pointer"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Details</span>
                          </button>
                          {po.status === "DRAFT" && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleReceivePurchase(po)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <PackageCheck className="h-3 w-3" />
                              )}
                              <span>Receive Stock</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* NEW PURCHASE ORDER MODAL */}
      {createModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">
                  New Purchase Order
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Creates a DRAFT purchase order ready to receive into inventory
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {poError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{poError}</span>
              </div>
            )}

            <form onSubmit={handleCreatePurchase} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Receiving Branch *
                  </label>
                  <select
                    required
                    value={poBranch}
                    onChange={(e) => setPoBranch(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  >
                    <option value="">Select branch</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Vendor *
                  </label>
                  <select
                    required
                    value={poVendor}
                    onChange={(e) => setPoVendor(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  >
                    <option value="">Select vendor</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                        {v.company_name ? ` (${v.company_name})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Variant Line Items */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Purchase Items
                  </label>
                  <button
                    type="button"
                    onClick={addPoLine}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-slate-700 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Line</span>
                  </button>
                </div>

                {poLines.map((row) => {
                  const lineTotal =
                    (parseInt(row.quantity, 10) || 0) *
                    (Number(row.unit_cost) || 0);
                  return (
                    <div
                      key={row.id}
                      className="grid grid-cols-12 gap-2 items-center rounded-xl border border-slate-800 bg-slate-950/60 p-2.5"
                    >
                      <div className="col-span-5">
                        <select
                          required
                          value={row.variant}
                          onChange={(e) =>
                            updatePoLine(row.id, { variant: e.target.value })
                          }
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                        >
                          <option value="">Select variant...</option>
                          {variants.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.sku} — {v.product_name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-2">
                        <input
                          type="number"
                          min="1"
                          required
                          value={row.quantity}
                          onChange={(e) =>
                            updatePoLine(row.id, { quantity: e.target.value })
                          }
                          placeholder="Qty"
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                        />
                      </div>
                      <div className="col-span-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          required
                          value={row.unit_cost}
                          onChange={(e) =>
                            updatePoLine(row.id, { unit_cost: e.target.value })
                          }
                          placeholder="Cost ৳"
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                        />
                      </div>
                      <div className="col-span-2 text-right font-mono text-xs font-semibold text-emerald-300">
                        {formatBDT(lineTotal)}
                      </div>
                      <div className="col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => removePoLine(row.id)}
                          disabled={poLines.length === 1}
                          className="rounded-lg p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Financial Inputs */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Discount (&#2547;)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={poDiscount}
                    onChange={(e) => setPoDiscount(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Tax (&#2547;)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={poTax}
                    onChange={(e) => setPoTax(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Paid Amount (&#2547;)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={poPaid}
                    onChange={(e) => setPoPaid(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-emerald-300 outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={poNotes}
                  onChange={(e) => setPoNotes(e.target.value)}
                  placeholder="Invoice reference or shipment notes"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              {/* Totals Preview */}
              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/80 px-4 py-3 text-xs">
                <span className="text-slate-400">
                  Subtotal:{" "}
                  <strong className="font-mono text-slate-200">
                    {formatBDT(poSubtotal)}
                  </strong>
                </span>
                <span className="text-slate-300 font-semibold">
                  Grand Total:{" "}
                  <strong className="font-mono text-base text-emerald-400 ml-1">
                    {formatBDT(poGrandTotal)}
                  </strong>
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={poSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {poSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Create Purchase Order</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW PURCHASE DETAILS MODAL */}
      {viewingPurchase && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-white font-mono">
                    {viewingPurchase.purchase_number}
                  </h2>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      PO_STATUS_STYLES[viewingPurchase.status]
                    }`}
                  >
                    {viewingPurchase.status}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Vendor: {viewingPurchase.vendor_name} &bull; Branch:{" "}
                  {viewingPurchase.branch_code}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingPurchase(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-800 overflow-hidden mb-4">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-950/70 border-b border-slate-800 text-[10px] uppercase text-slate-400">
                    <th className="py-2.5 px-3">SKU</th>
                    <th className="py-2.5 px-3">Product</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-3 text-right">Unit Cost</th>
                    <th className="py-2.5 px-3 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {viewingPurchase.items.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2.5 px-3 font-mono text-emerald-300">
                        {item.sku}
                      </td>
                      <td className="py-2.5 px-3 text-slate-200">
                        {item.product_name}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-white">
                        {item.quantity}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-300">
                        {formatBDT(item.unit_cost)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-white">
                        {formatBDT(item.line_total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-1.5 text-xs mb-4">
              <div className="flex justify-between text-slate-400">
                <span>Subtotal</span>
                <span className="font-mono text-slate-200">
                  {formatBDT(viewingPurchase.subtotal)}
                </span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Discount</span>
                <span className="font-mono text-amber-300">
                  -{formatBDT(viewingPurchase.discount_amount)}
                </span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Tax</span>
                <span className="font-mono text-slate-200">
                  {formatBDT(viewingPurchase.tax_amount)}
                </span>
              </div>
              <div className="flex justify-between font-bold text-white border-t border-slate-800 pt-2">
                <span>Total Amount</span>
                <span className="font-mono text-emerald-400">
                  {formatBDT(viewingPurchase.total_amount)}
                </span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Paid Amount ({viewingPurchase.payment_status})</span>
                <span className="font-mono">
                  {formatBDT(viewingPurchase.paid_amount)}
                </span>
              </div>
            </div>

            {viewingPurchase.notes && (
              <p className="text-xs text-slate-400 mb-4">
                Notes: <span className="text-slate-200">{viewingPurchase.notes}</span>
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setViewingPurchase(null)}
                className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
              {viewingPurchase.status === "DRAFT" && (
                <button
                  type="button"
                  disabled={receivingId === viewingPurchase.id}
                  onClick={() => void handleReceivePurchase(viewingPurchase)}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {receivingId === viewingPurchase.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <PackageCheck className="h-3.5 w-3.5" />
                  )}
                  <span>Receive Stock</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

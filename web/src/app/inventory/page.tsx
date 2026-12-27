"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Loader2,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Truck,
  X,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import api, { extractApiError, fetchAllPages } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import type {
  BranchStockAPI,
  ProductVariantAPI,
  StockMovementAPI,
  StockMovementType,
  StockTransferAPI,
  StockTransferStatus,
} from "@/types/pos";

type InventoryTab = "stock" | "transfers" | "movements";

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "error";
}

interface TransferItemDraft {
  id: string;
  variant: string;
  quantity: string;
}

const MOVEMENT_TYPES: Array<{ value: StockMovementType; label: string }> = [
  { value: "PURCHASE_IN", label: "Purchase In" },
  { value: "SALE_OUT", label: "Sale Out" },
  { value: "TRANSFER_IN", label: "Transfer In" },
  { value: "TRANSFER_OUT", label: "Transfer Out" },
  { value: "ADJUSTMENT", label: "Adjustment" },
  { value: "RETURN_IN", label: "Return In" },
];

const TRANSFER_STATUS_STYLES: Record<StockTransferStatus, string> = {
  PENDING: "border-amber-500/35 bg-amber-500/15 text-amber-300",
  IN_TRANSIT: "border-sky-500/35 bg-sky-500/15 text-sky-300",
  RECEIVED: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
  CANCELLED: "border-rose-500/35 bg-rose-500/15 text-rose-300",
};

const MOVEMENT_BADGE_STYLES: Record<StockMovementType, string> = {
  PURCHASE_IN: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  RETURN_IN: "bg-teal-500/15 text-teal-300 border-teal-500/30",
  TRANSFER_IN: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  TRANSFER_OUT: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  SALE_OUT: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  ADJUSTMENT: "bg-amber-500/15 text-amber-300 border-amber-500/30",
};

export default function InventoryPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const branches = useAuthStore((s) => s.branches);
  const selectedBranch = useAuthStore((s) => s.selectedBranch);
  const globalBranchId = selectedBranch?.id ?? "";

  const [activeTab, setActiveTab] = useState<InventoryTab>("stock");
  const [refreshing, setRefreshing] = useState(false);

  // Branch Stock state
  const [branchFilter, setBranchFilter] = useState<string>("");
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [stockSearch, setStockSearch] = useState("");
  const [branchStocks, setBranchStocks] = useState<BranchStockAPI[]>([]);
  const [stockLoading, setStockLoading] = useState(true);

  // Transfers state
  const [transfers, setTransfers] = useState<StockTransferAPI[]>([]);
  const [transferStatusFilter, setTransferStatusFilter] = useState<string>("");
  const [transfersLoading, setTransfersLoading] = useState(false);
  const [busyTransferId, setBusyTransferId] = useState<string | null>(null);

  // Movement Ledger state
  const [movements, setMovements] = useState<StockMovementAPI[]>([]);
  const [movementTypeFilter, setMovementTypeFilter] = useState<string>("");
  const [movementSearch, setMovementSearch] = useState("");
  const [movementsLoading, setMovementsLoading] = useState(false);

  // All variants (for New Transfer modal & manual stock adjustment)
  const [allVariants, setAllVariants] = useState<ProductVariantAPI[]>([]);

  // Adjust Stock Modal state
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjustBranchId, setAdjustBranchId] = useState("");
  const [adjustVariantId, setAdjustVariantId] = useState("");
  const [adjustVariantLabel, setAdjustVariantLabel] = useState("");
  const [adjustCurrentQty, setAdjustCurrentQty] = useState<number | null>(null);
  const [adjustQtyChange, setAdjustQtyChange] = useState("");
  const [adjustMovementType, setAdjustMovementType] =
    useState<StockMovementType>("ADJUSTMENT");
  const [adjustReference, setAdjustReference] = useState("");
  const [adjustNotes, setAdjustNotes] = useState("");
  const [adjustSaving, setAdjustSaving] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  // New Stock Transfer Modal state
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [trfFromBranch, setTrfFromBranch] = useState("");
  const [trfToBranch, setTrfToBranch] = useState("");
  const [trfNotes, setTrfNotes] = useState("");
  const [trfItems, setTrfItems] = useState<TransferItemDraft[]>([
    { id: "row-1", variant: "", quantity: "1" },
  ]);
  const [trfSaving, setTrfSaving] = useState(false);
  const [trfError, setTrfError] = useState<string | null>(null);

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

  // Effective branch filter falls back to global AppShell branch selector when inline dropdown is empty
  const effectiveBranchId = branchFilter || globalBranchId;

  const fetchBranchStock = useCallback(async () => {
    const params: Record<string, string | boolean> = {};
    if (effectiveBranchId) params.branch = effectiveBranchId;
    if (lowStockOnly) params.low_stock = true;
    if (stockSearch.trim()) params.search = stockSearch.trim();
    const list = await fetchAllPages<BranchStockAPI>(
      "/inventory/branch-stock/",
      params
    );
    setBranchStocks(list);
  }, [effectiveBranchId, lowStockOnly, stockSearch]);

  const fetchTransfers = useCallback(async () => {
    const params: Record<string, string> = {};
    if (transferStatusFilter) params.status = transferStatusFilter;
    const list = await fetchAllPages<StockTransferAPI>(
      "/inventory/transfers/",
      params
    );
    setTransfers(list);
  }, [transferStatusFilter]);

  const fetchMovements = useCallback(async () => {
    const params: Record<string, string> = {};
    if (effectiveBranchId) params.branch = effectiveBranchId;
    if (movementTypeFilter) params.movement_type = movementTypeFilter;
    if (movementSearch.trim()) params.search = movementSearch.trim();
    const { data } = await api.get<{ results: StockMovementAPI[] }>(
      "/inventory/movements/",
      { params }
    );
    setMovements(data.results || []);
  }, [effectiveBranchId, movementTypeFilter, movementSearch]);

  // Initial load of variants catalog for modals
  useEffect(() => {
    if (!hasHydrated || !accessToken) return;
    let active = true;
    fetchAllPages<ProductVariantAPI>("/catalog/variants/", { is_active: true })
      .then((list) => {
        if (active) setAllVariants(list);
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken]);

  // Load Branch Stock when filters change
  useEffect(() => {
    if (!hasHydrated || !accessToken || activeTab !== "stock") return;
    let active = true;
    const params: Record<string, string | boolean> = {};
    if (effectiveBranchId) params.branch = effectiveBranchId;
    if (lowStockOnly) params.low_stock = true;
    if (stockSearch.trim()) params.search = stockSearch.trim();

    fetchAllPages<BranchStockAPI>("/inventory/branch-stock/", params)
      .then((list) => {
        if (active) setBranchStocks(list);
      })
      .catch((err) => {
        if (active) {
          showToast(extractApiError(err, "Failed to load branch stock."), "error");
        }
      })
      .finally(() => {
        if (active) setStockLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    hasHydrated,
    accessToken,
    activeTab,
    effectiveBranchId,
    lowStockOnly,
    stockSearch,
    showToast,
  ]);

  // Load Transfers when Transfers tab active
  useEffect(() => {
    if (!hasHydrated || !accessToken || activeTab !== "transfers") return;
    let active = true;
    const params: Record<string, string> = {};
    if (transferStatusFilter) params.status = transferStatusFilter;

    fetchAllPages<StockTransferAPI>("/inventory/transfers/", params)
      .then((list) => {
        if (active) setTransfers(list);
      })
      .catch((err) => {
        if (active) {
          showToast(
            extractApiError(err, "Failed to load stock transfers."),
            "error"
          );
        }
      })
      .finally(() => {
        if (active) setTransfersLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, activeTab, transferStatusFilter, showToast]);

  // Load Movement Ledger when Movements tab active
  useEffect(() => {
    if (!hasHydrated || !accessToken || activeTab !== "movements") return;
    let active = true;
    const params: Record<string, string> = {};
    if (effectiveBranchId) params.branch = effectiveBranchId;
    if (movementTypeFilter) params.movement_type = movementTypeFilter;
    if (movementSearch.trim()) params.search = movementSearch.trim();

    api
      .get<{ results: StockMovementAPI[] }>("/inventory/movements/", { params })
      .then(({ data }) => {
        if (active) setMovements(data.results || []);
      })
      .catch((err) => {
        if (active) {
          showToast(
            extractApiError(err, "Failed to load stock movement ledger."),
            "error"
          );
        }
      })
      .finally(() => {
        if (active) setMovementsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    hasHydrated,
    accessToken,
    activeTab,
    effectiveBranchId,
    movementTypeFilter,
    movementSearch,
    showToast,
  ]);

  async function handleManualRefresh() {
    setRefreshing(true);
    try {
      if (activeTab === "stock") await fetchBranchStock();
      if (activeTab === "transfers") await fetchTransfers();
      if (activeTab === "movements") await fetchMovements();
    } catch (err) {
      showToast(extractApiError(err, "Refresh failed."), "error");
    } finally {
      setRefreshing(false);
    }
  }

  // ---- Adjust Stock Modal ----
  function openAdjustModalFromRow(row: BranchStockAPI) {
    setAdjustBranchId(row.branch);
    setAdjustVariantId(row.variant);
    setAdjustVariantLabel(`${row.product_name} (${row.sku}) — ${row.branch_code}`);
    setAdjustCurrentQty(row.quantity);
    setAdjustQtyChange("");
    setAdjustMovementType("ADJUSTMENT");
    setAdjustReference("");
    setAdjustNotes("");
    setAdjustError(null);
    setAdjustModalOpen(true);
  }

  function openGenericAdjustModal() {
    setAdjustBranchId(effectiveBranchId || branches[0]?.id || "");
    setAdjustVariantId(allVariants[0]?.id || "");
    setAdjustVariantLabel("");
    setAdjustCurrentQty(null);
    setAdjustQtyChange("");
    setAdjustMovementType("ADJUSTMENT");
    setAdjustReference("");
    setAdjustNotes("");
    setAdjustError(null);
    setAdjustModalOpen(true);
  }

  async function handleAdjustSubmit(e: FormEvent) {
    e.preventDefault();
    setAdjustError(null);
    const delta = parseInt(adjustQtyChange, 10);
    if (!adjustBranchId || !adjustVariantId) {
      setAdjustError("Branch and product variant are required.");
      return;
    }
    if (!Number.isFinite(delta) || delta === 0) {
      setAdjustError("Quantity change must be a non-zero integer (+ or -).");
      return;
    }

    setAdjustSaving(true);
    try {
      const { data } = await api.post<StockMovementAPI>("/inventory/adjust/", {
        branch: adjustBranchId,
        variant: adjustVariantId,
        quantity_change: delta,
        movement_type: adjustMovementType,
        reference_id: adjustReference.trim(),
        notes: adjustNotes.trim(),
      });
      setAdjustModalOpen(false);
      showToast(
        `Adjusted ${data.sku} at ${data.branch_code} by ${
          delta > 0 ? `+${delta}` : delta
        }. New balance: ${data.balance_after}.`
      );
      await fetchBranchStock();
    } catch (err) {
      setAdjustError(extractApiError(err, "Stock adjustment failed."));
    } finally {
      setAdjustSaving(false);
    }
  }

  // ---- Stock Transfers ----
  function openNewTransferModal() {
    const wh = branches.find((b) => b.branch_type === "WAREHOUSE") ?? branches[0];
    const out =
      branches.find((b) => b.id !== wh?.id && b.branch_type === "OUTLET") ??
      branches.find((b) => b.id !== wh?.id) ??
      branches[0];
    setTrfFromBranch(wh?.id || "");
    setTrfToBranch(out?.id || "");
    setTrfNotes("");
    setTrfItems([
      { id: `row-${Date.now()}`, variant: allVariants[0]?.id || "", quantity: "5" },
    ]);
    setTrfError(null);
    setTransferModalOpen(true);
  }

  function addTransferRow() {
    setTrfItems((prev) => [
      ...prev,
      { id: `row-${Date.now()}-${prev.length}`, variant: "", quantity: "1" },
    ]);
  }

  function updateTransferRow(id: string, patch: Partial<TransferItemDraft>) {
    setTrfItems((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  }

  function removeTransferRow(id: string) {
    setTrfItems((prev) =>
      prev.length > 1 ? prev.filter((row) => row.id !== id) : prev
    );
  }

  async function handleCreateTransfer(e: FormEvent) {
    e.preventDefault();
    setTrfError(null);

    if (!trfFromBranch || !trfToBranch) {
      setTrfError("Select both source and destination branches.");
      return;
    }
    if (trfFromBranch === trfToBranch) {
      setTrfError("Source and destination branches must be different.");
      return;
    }

    const parsedItems = trfItems
      .map((row) => ({
        variant: row.variant,
        quantity: parseInt(row.quantity, 10),
      }))
      .filter((row) => row.variant && Number.isFinite(row.quantity) && row.quantity > 0);

    if (parsedItems.length === 0) {
      setTrfError("Add at least one variant with a positive quantity.");
      return;
    }

    setTrfSaving(true);
    try {
      const { data } = await api.post<StockTransferAPI>("/inventory/transfers/", {
        from_branch: trfFromBranch,
        to_branch: trfToBranch,
        notes: trfNotes.trim(),
        items: parsedItems,
      });
      setTransferModalOpen(false);
      showToast(`Created transfer ${data.transfer_number} (PENDING).`);
      setActiveTab("transfers");
      await fetchTransfers();
    } catch (err) {
      setTrfError(extractApiError(err, "Failed to create stock transfer."));
    } finally {
      setTrfSaving(false);
    }
  }

  async function handleDispatchTransfer(transfer: StockTransferAPI) {
    setBusyTransferId(transfer.id);
    try {
      const { data } = await api.post<StockTransferAPI>(
        `/inventory/transfers/${transfer.id}/dispatch/`
      );
      showToast(
        `Dispatched ${data.transfer_number} (${data.from_branch_code} → ${data.to_branch_code}).`
      );
      await fetchTransfers();
    } catch (err) {
      showToast(
        extractApiError(err, "Could not dispatch transfer (check available stock)."),
        "error"
      );
    } finally {
      setBusyTransferId(null);
    }
  }

  async function handleReceiveTransfer(transfer: StockTransferAPI) {
    setBusyTransferId(transfer.id);
    try {
      const { data } = await api.post<StockTransferAPI>(
        `/inventory/transfers/${transfer.id}/receive/`
      );
      showToast(
        `Received ${data.transfer_number} into ${data.to_branch_code} stock.`
      );
      await fetchTransfers();
    } catch (err) {
      showToast(extractApiError(err, "Could not receive transfer."), "error");
    } finally {
      setBusyTransferId(null);
    }
  }

  return (
    <AppShell
      title="Inventory & Stock Transfers"
      subtitle="Multi-branch stock balances, low-stock monitoring, transfers, and immutable audit ledger"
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

      {/* Tabs & Actions */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-2xl border border-slate-800 bg-slate-900/80 p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab("stock")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "stock"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Boxes className="h-3.5 w-3.5" />
            <span>Branch Stock</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTransfersLoading(true);
              setActiveTab("transfers");
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "transfers"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span>Stock Transfers</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMovementsLoading(true);
              setActiveTab("movements");
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "movements"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            <span>Movement Ledger</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 transition cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-emerald-400 ${
                refreshing ? "animate-spin" : ""
              }`}
            />
            <span>Refresh</span>
          </button>

          {activeTab === "stock" && (
            <button
              type="button"
              onClick={openGenericAdjustModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 transition cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Adjust Stock</span>
            </button>
          )}

          {activeTab === "transfers" && (
            <button
              type="button"
              onClick={openNewTransferModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 transition cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Stock Transfer</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: BRANCH STOCK */}
      {activeTab === "stock" && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="flex flex-col md:flex-row md:items-center gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Search stock by product name, SKU, or barcode..."
                className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-8 py-2.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
              />
              {stockSearch && (
                <button
                  type="button"
                  onClick={() => setStockSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="rounded-xl border border-slate-700/80 bg-slate-950 px-3.5 py-2.5 text-xs font-medium text-slate-200 outline-none focus:border-emerald-400 md:w-56"
            >
              <option value="">
                {selectedBranch
                  ? `Active: ${selectedBranch.code} — ${selectedBranch.name}`
                  : "All Branches"}
              </option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setLowStockOnly((prev) => !prev)}
              className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition cursor-pointer ${
                lowStockOnly
                  ? "border-amber-500/50 bg-amber-500/20 text-amber-200"
                  : "border-slate-700/80 bg-slate-950 text-slate-300 hover:border-slate-600"
              }`}
            >
              <AlertTriangle
                className={`h-3.5 w-3.5 ${
                  lowStockOnly ? "text-amber-300" : "text-slate-400"
                }`}
              />
              <span>Low Stock Only</span>
            </button>
          </div>

          {/* Branch Stock Table */}
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            {stockLoading ? (
              <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Loading branch stock...</span>
              </div>
            ) : branchStocks.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <Boxes className="mx-auto h-9 w-9 text-slate-600 mb-2" />
                <p className="text-sm font-medium text-slate-300">
                  No stock rows match your filters
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-3 px-4">Variant</th>
                      <th className="py-3 px-4">SKU</th>
                      <th className="py-3 px-4">Branch</th>
                      <th className="py-3 px-4 text-right">Current Qty</th>
                      <th className="py-3 px-4 text-right">Threshold</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-sm">
                    {branchStocks.map((row) => {
                      const attrs = [row.size, row.color, row.pack_size]
                        .filter(Boolean)
                        .join(" • ");
                      const qtyStyle =
                        row.quantity <= 0
                          ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                          : row.is_low_stock
                          ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                          : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";

                      return (
                        <tr
                          key={row.id}
                          className="hover:bg-slate-800/40 transition"
                        >
                          <td className="py-3 px-4">
                            <p className="font-semibold text-white">
                              {row.product_name}
                            </p>
                            {attrs && (
                              <p className="text-xs text-slate-400 mt-0.5">
                                {attrs}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-emerald-300">
                            {row.sku}
                          </td>
                          <td className="py-3 px-4">
                            <span className="rounded-lg border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-xs font-medium text-slate-200">
                              {row.branch_code} — {row.branch_name}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <span
                              className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 font-mono text-xs font-bold ${qtyStyle}`}
                            >
                              {row.quantity}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs text-slate-400">
                            {row.low_stock_threshold}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => openAdjustModalFromRow(row)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:border-emerald-500/40 hover:bg-emerald-500/10 hover:text-emerald-300 px-3 py-1.5 text-xs font-semibold text-slate-200 transition cursor-pointer"
                            >
                              <SlidersHorizontal className="h-3 w-3" />
                              <span>Adjust Stock</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: STOCK TRANSFERS */}
      {activeTab === "transfers" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4">
            <p className="text-xs text-slate-400">
              Workflow:{" "}
              <span className="text-amber-300 font-semibold">PENDING</span> →{" "}
              <span className="text-sky-300 font-semibold">IN_TRANSIT</span>{" "}
              (deducts source) →{" "}
              <span className="text-emerald-300 font-semibold">RECEIVED</span>{" "}
              (credits destination)
            </p>
            <select
              aria-label="Filter transfers by status"
              value={transferStatusFilter}
              onChange={(e) => setTransferStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-700/80 bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-200 outline-none focus:border-emerald-400"
            >
              <option value="">All Statuses</option>
              <option value="PENDING">Pending</option>
              <option value="IN_TRANSIT">In Transit</option>
              <option value="RECEIVED">Received</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            {transfersLoading ? (
              <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Loading transfers...</span>
              </div>
            ) : transfers.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <ArrowLeftRight className="mx-auto h-9 w-9 text-slate-600 mb-2" />
                <p className="text-sm font-medium text-slate-300">
                  No stock transfers found
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Create a transfer to move stock between Central Warehouse and
                  outlets.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-3 px-4">Transfer #</th>
                      <th className="py-3 px-4">Route</th>
                      <th className="py-3 px-4">Items</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-sm">
                    {transfers.map((trf) => {
                      const totalUnits = trf.items.reduce(
                        (acc, it) => acc + it.quantity,
                        0
                      );
                      const isBusy = busyTransferId === trf.id;

                      return (
                        <tr
                          key={trf.id}
                          className="hover:bg-slate-800/40 transition"
                        >
                          <td className="py-3.5 px-4">
                            <p className="font-mono text-xs font-bold text-white">
                              {trf.transfer_number}
                            </p>
                            {trf.notes && (
                              <p className="text-[11px] text-slate-400 mt-0.5 truncate max-w-[200px]">
                                {trf.notes}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-200">
                              <span className="rounded bg-slate-800 px-2 py-0.5 font-mono">
                                {trf.from_branch_code}
                              </span>
                              <ArrowRight className="h-3.5 w-3.5 text-emerald-400" />
                              <span className="rounded bg-slate-800 px-2 py-0.5 font-mono">
                                {trf.to_branch_code}
                              </span>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-300">
                            <p className="font-semibold text-white">
                              {trf.items.length} SKU
                              {trf.items.length !== 1 ? "s" : ""} ({totalUnits}{" "}
                              units)
                            </p>
                            <p className="text-[11px] text-slate-400 mt-0.5 truncate max-w-[240px]">
                              {trf.items
                                .map((it) => `${it.sku} ×${it.quantity}`)
                                .join(", ")}
                            </p>
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                TRANSFER_STATUS_STYLES[trf.status]
                              }`}
                            >
                              {trf.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-400 whitespace-nowrap">
                            {new Date(trf.created_at).toLocaleString("en-GB", {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            {trf.status === "PENDING" && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDispatchTransfer(trf)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition disabled:opacity-60 cursor-pointer"
                              >
                                {isBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Truck className="h-3.5 w-3.5" />
                                )}
                                <span>Dispatch</span>
                              </button>
                            )}
                            {trf.status === "IN_TRANSIT" && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReceiveTransfer(trf)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition disabled:opacity-60 cursor-pointer"
                              >
                                {isBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <PackageCheck className="h-3.5 w-3.5" />
                                )}
                                <span>Receive Stock</span>
                              </button>
                            )}
                            {trf.status === "RECEIVED" && (
                              <span className="text-xs text-slate-500">
                                Received by {trf.received_by_username || "staff"}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MOVEMENT LEDGER */}
      {activeTab === "movements" && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={movementSearch}
                onChange={(e) => setMovementSearch(e.target.value)}
                placeholder="Search ledger by SKU, reference ID, notes, or user..."
                className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-4 py-2.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
              />
            </div>

            <select
              aria-label="Filter ledger by branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="rounded-xl border border-slate-700/80 bg-slate-950 px-3.5 py-2.5 text-xs font-medium text-slate-200 outline-none focus:border-emerald-400 md:w-52"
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
              aria-label="Filter by movement type"
              value={movementTypeFilter}
              onChange={(e) => setMovementTypeFilter(e.target.value)}
              className="rounded-xl border border-slate-700/80 bg-slate-950 px-3.5 py-2.5 text-xs font-medium text-slate-200 outline-none focus:border-emerald-400 md:w-48"
            >
              <option value="">All Movement Types</option>
              {MOVEMENT_TYPES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            {movementsLoading ? (
              <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Loading audit ledger...</span>
              </div>
            ) : movements.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <ClipboardList className="mx-auto h-9 w-9 text-slate-600 mb-2" />
                <p className="text-sm font-medium text-slate-300">
                  No stock movements found
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-3 px-4">Timestamp</th>
                      <th className="py-3 px-4">Branch</th>
                      <th className="py-3 px-4">Variant</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4 text-right">Qty Change</th>
                      <th className="py-3 px-4 text-right">Balance After</th>
                      <th className="py-3 px-4">Reference &amp; Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {movements.map((mov) => (
                      <tr
                        key={mov.id}
                        className="hover:bg-slate-800/40 transition"
                      >
                        <td className="py-3 px-4 text-slate-400 whitespace-nowrap font-mono">
                          {new Date(mov.created_at).toLocaleString("en-GB", {
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-200">
                          {mov.branch_code}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-white">
                            {mov.product_name}
                          </p>
                          <p className="font-mono text-[11px] text-emerald-300">
                            {mov.sku}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              MOVEMENT_BADGE_STYLES[mov.movement_type]
                            }`}
                          >
                            {mov.movement_type}
                          </span>
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono font-bold ${
                            mov.quantity_change > 0
                              ? "text-emerald-400"
                              : "text-rose-400"
                          }`}
                        >
                          {mov.quantity_change > 0
                            ? `+${mov.quantity_change}`
                            : mov.quantity_change}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-slate-200">
                          {mov.balance_after}
                        </td>
                        <td className="py-3 px-4">
                          {mov.reference_id && (
                            <span className="inline-block rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 mr-1.5">
                              {mov.reference_id}
                            </span>
                          )}
                          <span className="text-slate-400">
                            {mov.notes || "—"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: STOCK ADJUSTMENT */}
      {adjustModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">
                  Manual Stock Adjustment
                </h2>
                {adjustVariantLabel && (
                  <p className="text-xs text-emerald-300 mt-0.5">
                    {adjustVariantLabel}
                    {adjustCurrentQty !== null
                      ? ` (Current: ${adjustCurrentQty})`
                      : ""}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setAdjustModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {adjustError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{adjustError}</span>
              </div>
            )}

            <form onSubmit={handleAdjustSubmit} className="space-y-4">
              {!adjustVariantLabel && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Branch *
                    </label>
                    <select
                      required
                      value={adjustBranchId}
                      onChange={(e) => setAdjustBranchId(e.target.value)}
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
                      Product Variant *
                    </label>
                    <select
                      required
                      value={adjustVariantId}
                      onChange={(e) => setAdjustVariantId(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                    >
                      <option value="">Select variant</option>
                      {allVariants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.sku} — {v.product_name}
                          {v.size ? ` (${v.size})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Quantity Change (+ / -) *
                  </label>
                  <input
                    type="number"
                    required
                    autoFocus
                    value={adjustQtyChange}
                    onChange={(e) => setAdjustQtyChange(e.target.value)}
                    placeholder="e.g. +10 or -3"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-sm font-bold text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Movement Type
                  </label>
                  <select
                    value={adjustMovementType}
                    onChange={(e) =>
                      setAdjustMovementType(e.target.value as StockMovementType)
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  >
                    {MOVEMENT_TYPES.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Reference ID (optional)
                </label>
                <input
                  type="text"
                  value={adjustReference}
                  onChange={(e) => setAdjustReference(e.target.value)}
                  placeholder="e.g. ADJ-AUDIT-01"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Reason / Notes
                </label>
                <textarea
                  rows={2}
                  value={adjustNotes}
                  onChange={(e) => setAdjustNotes(e.target.value)}
                  placeholder="Physical stock count reconciliation, damaged goods write-off, etc."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={adjustSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {adjustSaving && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>Confirm Adjustment</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: NEW STOCK TRANSFER */}
      {transferModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">
                  New Stock Transfer
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Create a PENDING transfer from warehouse or branch to another
                  location
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTransferModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {trfError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{trfError}</span>
              </div>
            )}

            <form onSubmit={handleCreateTransfer} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    From Branch (Source) *
                  </label>
                  <select
                    required
                    value={trfFromBranch}
                    onChange={(e) => setTrfFromBranch(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  >
                    <option value="">Select source</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    To Branch (Destination) *
                  </label>
                  <select
                    required
                    value={trfToBranch}
                    onChange={(e) => setTrfToBranch(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  >
                    <option value="">Select destination</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Transfer Items */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Transfer Line Items
                  </label>
                  <button
                    type="button"
                    onClick={addTransferRow}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-slate-700 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Item</span>
                  </button>
                </div>

                {trfItems.map((row) => (
                  <div
                    key={row.id}
                    className="grid grid-cols-12 gap-2 items-center"
                  >
                    <div className="col-span-8">
                      <select
                        required
                        value={row.variant}
                        onChange={(e) =>
                          updateTransferRow(row.id, { variant: e.target.value })
                        }
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                      >
                        <option value="">Select variant...</option>
                        {allVariants.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.sku} — {v.product_name}
                            {v.size ? ` [${v.size}]` : ""}
                            {v.color ? ` ${v.color}` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-3">
                      <input
                        type="number"
                        min="1"
                        required
                        value={row.quantity}
                        onChange={(e) =>
                          updateTransferRow(row.id, { quantity: e.target.value })
                        }
                        placeholder="Qty"
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                      />
                    </div>
                    <div className="col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => removeTransferRow(row.id)}
                        disabled={trfItems.length === 1}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Notes (optional)
                </label>
                <input
                  type="text"
                  value={trfNotes}
                  onChange={(e) => setTrfNotes(e.target.value)}
                  placeholder="Weekly outlet replenishment"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTransferModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={trfSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {trfSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Create Transfer</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}

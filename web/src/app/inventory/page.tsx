"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Download,
  Layers,
  Loader2,
  Package,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import api, { extractApiError, fetchAllPages } from "@/lib/api";
import { exportToCsv } from "@/lib/exportCsv";
import { useAuthStore } from "@/store/authStore";
import type {
  BranchStockAPI,
  ProductVariantAPI,
  StockMovementAPI,
  StockMovementType,
} from "@/types/pos";

type InventoryTab = "stock" | "movements";

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "error";
}

const MOVEMENT_TYPES: Array<{ value: StockMovementType; label: string }> = [
  { value: "PURCHASE_IN", label: "Purchase In" },
  { value: "SALE_OUT", label: "Sale Out" },
  { value: "ADJUSTMENT", label: "Adjustment" },
  { value: "RETURN_IN", label: "Return In" },
];

const MOVEMENT_BADGE_STYLES: Record<StockMovementType, string> = {
  PURCHASE_IN: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  RETURN_IN: "bg-teal-500/15 text-teal-300 border-teal-500/30",
  TRANSFER_IN: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  TRANSFER_OUT: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  SALE_OUT: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  ADJUSTMENT: "bg-amber-500/15 text-amber-300 border-amber-500/30",
};

function formatBdtWhole(value: number): string {
  return `৳${Math.round(value).toLocaleString("en-IN")}`;
}

function formatPriceShort(raw: string | number | undefined): string {
  const num = typeof raw === "string" ? parseFloat(raw) : Number(raw ?? 0);
  if (!Number.isFinite(num)) return "৳0";
  return Number.isInteger(num)
    ? `৳${num.toLocaleString("en-IN")}`
    : `৳${num.toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
}

export default function InventoryPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const selectedBranch = useAuthStore((s) => s.selectedBranch);
  const globalBranchId = selectedBranch?.id ?? "";

  const [activeTab, setActiveTab] = useState<InventoryTab>("stock");
  const [refreshing, setRefreshing] = useState(false);

  // Warehouse Stock state (load full warehouse inventory once and filter cleanly client-side for instant KPIs + search)
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [stockSearch, setStockSearch] = useState("");
  const [warehouseStocks, setWarehouseStocks] = useState<BranchStockAPI[]>([]);
  const [stockLoading, setStockLoading] = useState(true);

  // Movement Ledger state
  const [movements, setMovements] = useState<StockMovementAPI[]>([]);
  const [movementTypeFilter, setMovementTypeFilter] = useState<string>("");
  const [movementSearch, setMovementSearch] = useState("");
  const [movementsLoading, setMovementsLoading] = useState(false);

  // Variants catalog (for manual stock adjustment picker & price fallback)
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

  // Always scoped to CottonKing Main Warehouse
  const effectiveBranchId = globalBranchId;

  const fetchWarehouseStock = useCallback(async () => {
    const params: Record<string, string> = {};
    if (effectiveBranchId) params.branch = effectiveBranchId;
    const list = await fetchAllPages<BranchStockAPI>(
      "/inventory/branch-stock/",
      params
    );
    setWarehouseStocks(list);
  }, [effectiveBranchId]);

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

  // Initial load of variants catalog for modal & price enrichment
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

  // Load Warehouse Stock
  useEffect(() => {
    if (!hasHydrated || !accessToken || activeTab !== "stock") return;
    let active = true;
    const params: Record<string, string> = {};
    if (effectiveBranchId) params.branch = effectiveBranchId;

    fetchAllPages<BranchStockAPI>("/inventory/branch-stock/", params)
      .then((list) => {
        if (active) setWarehouseStocks(list);
      })
      .catch((err) => {
        if (active) {
          showToast(
            extractApiError(err, "Failed to load warehouse stock."),
            "error"
          );
        }
      })
      .finally(() => {
        if (active) setStockLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, activeTab, effectiveBranchId, showToast]);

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

  const variantLookup = useMemo(() => {
    const map = new Map<string, ProductVariantAPI>();
    for (const v of allVariants) {
      map.set(v.id, v);
    }
    return map;
  }, [allVariants]);

  const kpiSummary = useMemo(() => {
    let totalUnits = 0;
    let lowStockCount = 0;
    let estimatedValue = 0;

    for (const row of warehouseStocks) {
      const qty = Math.max(0, row.quantity);
      totalUnits += qty;
      if (row.is_low_stock || row.quantity <= row.low_stock_threshold) {
        lowStockCount += 1;
      }
      const fallback = variantLookup.get(row.variant);
      const tp = parseFloat(
        row.trade_price ?? fallback?.trade_price ?? fallback?.wholesale_price ?? "0"
      );
      const cost = parseFloat(row.cost_price ?? fallback?.cost_price ?? "0");
      const unitVal = Number.isFinite(tp) && tp > 0 ? tp : Number.isFinite(cost) ? cost : 0;
      estimatedValue += qty * unitVal;
    }

    return {
      totalVariants: warehouseStocks.length,
      totalUnits,
      lowStockCount,
      estimatedValue,
    };
  }, [warehouseStocks, variantLookup]);

  const filteredStocks = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return warehouseStocks.filter((row) => {
      if (lowStockOnly && !row.is_low_stock && row.quantity > row.low_stock_threshold) {
        return false;
      }
      if (!q) return true;
      const fallback = variantLookup.get(row.variant);
      const baseCode = (row.base_barcode || fallback?.base_barcode || "").toLowerCase();
      return (
        row.product_name.toLowerCase().includes(q) ||
        row.sku.toLowerCase().includes(q) ||
        (row.barcode || "").toLowerCase().includes(q) ||
        baseCode.includes(q) ||
        (row.size || "").toLowerCase().includes(q) ||
        (row.color || "").toLowerCase().includes(q)
      );
    });
  }, [warehouseStocks, lowStockOnly, stockSearch, variantLookup]);

  async function handleManualRefresh() {
    setRefreshing(true);
    try {
      if (activeTab === "stock") await fetchWarehouseStock();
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
    setAdjustVariantLabel(`${row.product_name} (${row.sku})`);
    setAdjustCurrentQty(row.quantity);
    setAdjustQtyChange("");
    setAdjustMovementType("ADJUSTMENT");
    setAdjustReference("");
    setAdjustNotes("");
    setAdjustError(null);
    setAdjustModalOpen(true);
  }

  function openGenericAdjustModal() {
    setAdjustBranchId(effectiveBranchId || "");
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
    if (!adjustVariantId) {
      setAdjustError("Product variant is required.");
      return;
    }
    if (!Number.isFinite(delta) || delta === 0) {
      setAdjustError("Quantity change must be a non-zero integer (+ or -).");
      return;
    }

    const targetBranch = adjustBranchId || effectiveBranchId;
    setAdjustSaving(true);
    try {
      const { data } = await api.post<StockMovementAPI>("/inventory/adjust/", {
        ...(targetBranch ? { branch: targetBranch } : {}),
        variant: adjustVariantId,
        quantity_change: delta,
        movement_type: adjustMovementType,
        reference_id: adjustReference.trim(),
        notes: adjustNotes.trim(),
      });
      setAdjustModalOpen(false);
      showToast(
        `Adjusted ${data.sku} by ${
          delta > 0 ? `+${delta}` : delta
        }. New balance: ${data.balance_after}.`
      );
      await fetchWarehouseStock();
      window.dispatchEvent(new Event("cottonking:notifications-changed"));
    } catch (err) {
      setAdjustError(extractApiError(err, "Stock adjustment failed."));
    } finally {
      setAdjustSaving(false);
    }
  }

  return (
    <AppShell
      title="Warehouse Inventory"
      subtitle="CottonKing Main Warehouse stock balances, low-stock alerts, manual adjustments, and movement ledger"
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
      <div className="mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
            <span>Warehouse Stock</span>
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

        <div className="flex flex-wrap items-center gap-2">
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
            <>
              <button
                type="button"
                disabled={filteredStocks.length === 0}
                onClick={() =>
                  exportToCsv(
                    "cottonking-warehouse-stock.csv",
                    [
                      "Product",
                      "Size",
                      "Color",
                      "Pack Size",
                      "SKU",
                      "Base Code",
                      "TP (৳)",
                      "MRP (৳)",
                      "Stock Qty",
                      "Threshold",
                      "Status",
                    ],
                    filteredStocks.map((row) => {
                      const fallback = variantLookup.get(row.variant);
                      const statusLabel =
                        row.quantity <= 0
                          ? "Out of Stock"
                          : row.is_low_stock
                          ? "Low Stock"
                          : "In Stock";
                      return [
                        row.product_name,
                        row.size,
                        row.color,
                        row.pack_size,
                        row.sku,
                        row.base_barcode || fallback?.base_barcode || "",
                        row.trade_price ?? fallback?.trade_price ?? "",
                        row.mrp ?? fallback?.mrp ?? "",
                        row.quantity,
                        row.low_stock_threshold,
                        statusLabel,
                      ];
                    })
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3.5 py-2 text-xs font-semibold text-emerald-300 disabled:opacity-50 transition cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export Excel (CSV)</span>
              </button>
              <button
                type="button"
                onClick={openGenericAdjustModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 transition cursor-pointer"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Adjust Stock</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* TAB 1: WAREHOUSE STOCK */}
      {activeTab === "stock" && (
        <div className="space-y-4">
          {/* Compact 4-Card KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400 truncate">
                  Total Variants
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-white">
                  {kpiSummary.totalVariants.toLocaleString("en-IN")}
                </p>
              </div>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-800/70 text-slate-300">
                <Layers className="h-5 w-5" />
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400 truncate">
                  Total Units in Warehouse
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-emerald-300">
                  {kpiSummary.totalUnits.toLocaleString("en-IN")}
                </p>
              </div>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                <Package className="h-5 w-5" />
              </div>
            </div>

            <button
              type="button"
              onClick={() => setLowStockOnly((prev) => !prev)}
              title="Click to toggle Low Stock filter"
              className={`text-left rounded-2xl border px-4 py-3.5 flex items-center justify-between gap-3 transition cursor-pointer ${
                lowStockOnly
                  ? "border-amber-400/70 bg-amber-500/20 ring-2 ring-amber-400/25"
                  : "border-amber-500/30 bg-amber-500/[0.08] hover:border-amber-400/50 hover:bg-amber-500/15"
              }`}
            >
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300 truncate">
                  Low Stock Alerts
                </p>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="font-mono text-xl font-bold text-amber-200">
                    {kpiSummary.lowStockCount.toLocaleString("en-IN")}
                  </span>
                  <span className="text-[10px] font-medium text-amber-300/80">
                    {lowStockOnly ? "Filter active" : "Click to filter"}
                  </span>
                </div>
              </div>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-500/35 bg-amber-500/15 text-amber-300">
                <AlertTriangle className="h-5 w-5" />
              </div>
            </button>

            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400 truncate">
                  Est. Stock Value
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-white truncate">
                  {formatBdtWhole(kpiSummary.estimatedValue)}
                </p>
              </div>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                <Banknote className="h-5 w-5" />
              </div>
            </div>
          </div>

          {/* Search & Filter Bar */}
          <div className="flex flex-col md:flex-row md:items-center gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-3.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Search stock by product name, SKU, base code, size, or color..."
                className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-8 py-2.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
              />
              {stockSearch && (
                <button
                  type="button"
                  onClick={() => setStockSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setLowStockOnly((prev) => !prev)}
              className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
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

          {/* Warehouse Stock Table */}
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            {stockLoading ? (
              <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Loading warehouse stock...</span>
              </div>
            ) : filteredStocks.length === 0 ? (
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
                      <th className="py-3 px-4">Product &amp; Variant</th>
                      <th className="py-3 px-4 whitespace-nowrap">
                        SKU / Base Code
                      </th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">
                        TP / MRP
                      </th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">
                        Stock Qty
                      </th>
                      <th className="py-3 px-3 text-center whitespace-nowrap">
                        Threshold
                      </th>
                      <th className="py-3 px-4 whitespace-nowrap">Status</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-sm">
                    {filteredStocks.map((row) => {
                      const fallback = variantLookup.get(row.variant);
                      const attrs = [row.size, row.color, row.pack_size]
                        .filter(Boolean)
                        .join(" • ");
                      const baseCode =
                        row.base_barcode || fallback?.base_barcode || "";
                      const tp =
                        row.trade_price ??
                        fallback?.trade_price ??
                        fallback?.wholesale_price;
                      const mrp =
                        row.mrp ?? fallback?.mrp ?? fallback?.retail_price;

                      const isOut = row.quantity <= 0;
                      const isLow = !isOut && row.is_low_stock;

                      const qtyPillClass = isOut
                        ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                        : isLow
                        ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                        : "border-emerald-500/35 bg-emerald-500/15 text-emerald-300";

                      const statusMeta = isOut
                        ? {
                            label: "Out of Stock",
                            cls: "border-rose-500/35 bg-rose-500/15 text-rose-300",
                          }
                        : isLow
                        ? {
                            label: "Low Stock",
                            cls: "border-amber-500/35 bg-amber-500/15 text-amber-300",
                          }
                        : {
                            label: "In Stock",
                            cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
                          };

                      return (
                        <tr
                          key={row.id}
                          className="hover:bg-slate-800/40 transition"
                        >
                          <td className="py-3 px-4 min-w-[200px]">
                            <p className="font-semibold text-white leading-snug">
                              {row.product_name}
                            </p>
                            {attrs && (
                              <p className="text-[11px] text-slate-400 mt-0.5">
                                {attrs}
                              </p>
                            )}
                          </td>

                          <td className="py-3 px-4 whitespace-nowrap">
                            <p className="font-mono text-xs font-medium text-emerald-300">
                              {row.sku}
                            </p>
                            {baseCode && (
                              <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                                Base: {baseCode}
                              </p>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right whitespace-nowrap font-mono text-xs">
                            <span className="font-semibold text-emerald-300">
                              {formatPriceShort(tp)}
                            </span>
                            <span className="text-slate-600 mx-1">/</span>
                            <span className="text-slate-300">
                              {formatPriceShort(mrp)}
                            </span>
                          </td>

                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <span
                              className={`inline-flex items-center justify-center min-w-[44px] rounded-full border px-2.5 py-0.5 font-mono text-xs font-bold ${qtyPillClass}`}
                            >
                              {row.quantity}
                            </span>
                          </td>

                          <td className="py-3 px-3 text-center whitespace-nowrap font-mono text-xs text-slate-400">
                            {row.low_stock_threshold}
                          </td>

                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${statusMeta.cls}`}
                            >
                              {statusMeta.label}
                            </span>
                          </td>

                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openAdjustModalFromRow(row)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:border-emerald-500/40 hover:bg-emerald-500/10 hover:text-emerald-300 px-3 py-1.5 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0 transition cursor-pointer"
                            >
                              <SlidersHorizontal className="h-3 w-3 shrink-0" />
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

      {/* TAB 2: MOVEMENT LEDGER */}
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
                      <th className="py-3 px-4 whitespace-nowrap">Timestamp</th>
                      <th className="py-3 px-4">Product &amp; Variant</th>
                      <th className="py-3 px-4 whitespace-nowrap">Type</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">
                        Qty Change
                      </th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">
                        Balance After
                      </th>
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
                        <td className="py-3 px-4">
                          <p className="font-semibold text-white">
                            {mov.product_name}
                          </p>
                          <p className="font-mono text-[11px] text-emerald-300">
                            {mov.sku}
                          </p>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
                              MOVEMENT_BADGE_STYLES[mov.movement_type]
                            }`}
                          >
                            {mov.movement_type}
                          </span>
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono font-bold whitespace-nowrap ${
                            mov.quantity_change > 0
                              ? "text-emerald-400"
                              : "text-rose-400"
                          }`}
                        >
                          {mov.quantity_change > 0
                            ? `+${mov.quantity_change}`
                            : mov.quantity_change}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-slate-200 whitespace-nowrap">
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
    </AppShell>
  );
}

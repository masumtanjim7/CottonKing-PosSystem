"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Barcode,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  EyeOff,
  History,
  Loader2,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Trash2,
  User,
  X,
  XCircle,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import ShareOrderModal from "@/components/orders/ShareOrderModal";
import api, { extractApiError, fetchAllPages } from "@/lib/api";
import { formatBDT } from "@/lib/format";
import { playScanBeep } from "@/lib/offlineDb";
import { useAuthStore } from "@/store/authStore";
import type {
  BarcodeLookupResponse,
  CustomerAPI,
  FieldOrderAPI,
  FieldOrderStatus,
  ProductVariantAPI,
  StaffDirectoryOption,
} from "@/types/pos";

type OrdersTab = "queue" | "create" | "history";

interface DraftOrderItem {
  variantId: string;
  sku: string;
  productName: string;
  variantLabel: string;
  scannedBarcode: string;
  quantity: number;
  tradePrice: number;
  mrp: number;
  warehouseStock: number | null;
}

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "error";
}

const ORDER_STATUS_STYLES: Record<FieldOrderStatus, string> = {
  PENDING: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  FULFILLED: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  CANCELLED: "border-rose-500/40 bg-rose-500/15 text-rose-300",
};

function notifyOrdersChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("cottonking:field-orders-changed"));
  }
}

export default function FieldOrdersPage() {
  const router = useRouter();
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const staffProfile = useAuthStore((s) => s.staffProfile);

  const [activeTab, setActiveTab] = useState<OrdersTab>("queue");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Orders data
  const [queueOrders, setQueueOrders] = useState<FieldOrderAPI[]>([]);
  const [historyOrders, setHistoryOrders] = useState<FieldOrderAPI[]>([]);
  const [expandedOrderIds, setExpandedOrderIds] = useState<
    Record<string, boolean>
  >({});

  // History filters
  const [historySearch, setHistorySearch] = useState("");
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>("");

  // Supporting lookup data for Create New Order
  const [customers, setCustomers] = useState<CustomerAPI[]>([]);
  const [variants, setVariants] = useState<ProductVariantAPI[]>([]);
  const [staffDirectory, setStaffDirectory] = useState<StaffDirectoryOption[]>(
    []
  );

  // Create New Order form state
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [selectedOutletId, setSelectedOutletId] = useState("");
  const [poNumber, setPoNumber] = useState("");
  const [orderTakerId, setOrderTakerId] = useState("");
  const [notes, setNotes] = useState("");
  const [draftItems, setDraftItems] = useState<DraftOrderItem[]>([]);
  const [postingOrder, setPostingOrder] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Scanner & quick search in Create New Order
  const scanInputRef = useRef<HTMLInputElement | null>(null);
  const [scanInput, setScanInput] = useState("");
  const [scanning, setScanning] = useState(false);
  const [lastScannedBanner, setLastScannedBanner] = useState<{
    productName: string;
    sku: string;
    tp: number;
    mrp: number;
    stock: number;
    matchedVia: string;
    clientName: string | null;
  } | null>(null);
  const [variantSearch, setVariantSearch] = useState("");

  // Share Copy Modal
  const [shareOrder, setShareOrder] = useState<FieldOrderAPI | null>(null);

  // Busy row action id
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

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

  const loadOrders = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);
      try {
        const [activeList, allList] = await Promise.all([
          fetchAllPages<FieldOrderAPI>("/transactions/field-orders/", {
            active_queue: true,
          }),
          fetchAllPages<FieldOrderAPI>("/transactions/field-orders/"),
        ]);
        setQueueOrders(activeList);
        setHistoryOrders(allList);
        notifyOrdersChanged();
      } catch (err) {
        if (isManual) {
          showToast(
            extractApiError(err, "Failed to refresh field orders."),
            "error"
          );
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [showToast]
  );

  // Initial load of orders, customers, variants, and staff directory
  useEffect(() => {
    if (!hasHydrated || !accessToken) return;
    let active = true;

    Promise.all([
      fetchAllPages<FieldOrderAPI>("/transactions/field-orders/", {
        active_queue: true,
      }),
      fetchAllPages<FieldOrderAPI>("/transactions/field-orders/"),
      fetchAllPages<CustomerAPI>("/parties/customers/", { is_active: true }),
      fetchAllPages<ProductVariantAPI>("/catalog/variants/", {
        is_active: true,
      }),
      api
        .get<StaffDirectoryOption[]>("/core/staff/directory/")
        .then((r) => r.data)
        .catch(() => [] as StaffDirectoryOption[]),
    ])
      .then(([activeList, allList, custList, varList, staffList]) => {
        if (!active) return;
        setQueueOrders(activeList);
        setHistoryOrders(allList);
        setCustomers(custList);
        setVariants(varList);
        setStaffDirectory(staffList);
      })
      .catch((err) => {
        if (active) {
          showToast(
            extractApiError(err, "Failed to load field orders."),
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
  }, [hasHydrated, accessToken, showToast]);

  // Auto-poll active queue every 30s
  useEffect(() => {
    if (!hasHydrated || !accessToken) return;
    const interval = window.setInterval(() => {
      void loadOrders(false);
    }, 30000);
    return () => window.clearInterval(interval);
  }, [hasHydrated, accessToken, loadOrders]);

  const effectiveOrderTakerId = orderTakerId || staffProfile?.id || "";

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId]
  );

  const customerOutlets = useMemo(
    () => (selectedCustomer?.outlets || []).filter((o) => o.is_active),
    [selectedCustomer]
  );

  const filteredVariantPicker = useMemo(() => {
    const q = variantSearch.trim().toLowerCase();
    if (!q) return variants.slice(0, 12);
    return variants
      .filter(
        (v) =>
          v.product_name.toLowerCase().includes(q) ||
          v.sku.toLowerCase().includes(q) ||
          (v.barcode && v.barcode.toLowerCase().includes(q)) ||
          (v.base_barcode && v.base_barcode.toLowerCase().includes(q)) ||
          (v.barcodes &&
            v.barcodes.some((bc) => bc.barcode.toLowerCase().includes(q)))
      )
      .slice(0, 15);
  }, [variants, variantSearch]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return historyOrders.filter((ord) => {
      if (historyStatusFilter && ord.status !== historyStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        ord.order_number.toLowerCase().includes(q) ||
        ord.customer_name.toLowerCase().includes(q) ||
        (ord.outlet_name && ord.outlet_name.toLowerCase().includes(q)) ||
        (ord.po_number && ord.po_number.toLowerCase().includes(q)) ||
        (ord.order_taker_name &&
          ord.order_taker_name.toLowerCase().includes(q)) ||
        ord.chalan_numbers.some((ch) => ch.toLowerCase().includes(q))
      );
    });
  }, [historyOrders, historySearch, historyStatusFilter]);

  const draftEstimatedTotal = useMemo(
    () =>
      draftItems.reduce((sum, item) => sum + item.tradePrice * item.quantity, 0),
    [draftItems]
  );

  function toggleExpand(orderId: string) {
    setExpandedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  }

  function addDraftItem(item: Omit<DraftOrderItem, "quantity">, qty = 1) {
    setDraftItems((prev) => {
      const idx = prev.findIndex((i) => i.variantId === item.variantId);
      if (idx >= 0) {
        return prev.map((row, i) =>
          i === idx
            ? {
                ...row,
                quantity: row.quantity + qty,
                scannedBarcode: item.scannedBarcode || row.scannedBarcode,
              }
            : row
        );
      }
      return [...prev, { ...item, quantity: qty }];
    });
  }

  function addVariantFromPicker(v: ProductVariantAPI) {
    const tp =
      Number(v.trade_price) > 0
        ? Number(v.trade_price)
        : Number(v.wholesale_price) > 0
        ? Number(v.wholesale_price)
        : Number(v.mrp) || Number(v.retail_price) || 0;
    const mrpVal = Number(v.mrp) > 0 ? Number(v.mrp) : Number(v.retail_price) || 0;
    addDraftItem({
      variantId: v.id,
      sku: v.sku,
      productName: v.product_name,
      variantLabel: [v.size, v.color, v.pack_size].filter(Boolean).join(" • "),
      scannedBarcode: v.barcode || "",
      tradePrice: tp,
      mrp: mrpVal,
      warehouseStock: null,
    });
  }

  async function handleBarcodeLookup(e: FormEvent) {
    e.preventDefault();
    const code = scanInput.trim();
    if (!code) return;

    setScanning(true);
    setCreateError(null);
    try {
      const { data } = await api.get<BarcodeLookupResponse>(
        "/catalog/variants/lookup/",
        { params: { barcode: code } }
      );
      const tp =
        Number(data.trade_price) > 0
          ? Number(data.trade_price)
          : Number(data.wholesale_price) > 0
          ? Number(data.wholesale_price)
          : Number(data.mrp) || Number(data.retail_price) || 0;
      const mrpVal =
        Number(data.mrp) > 0 ? Number(data.mrp) : Number(data.retail_price) || 0;

      addDraftItem({
        variantId: data.id,
        sku: data.sku,
        productName: data.product_name,
        variantLabel: [data.size, data.color, data.pack_size]
          .filter(Boolean)
          .join(" • "),
        scannedBarcode: data.matched_barcode || code,
        tradePrice: tp,
        mrp: mrpVal,
        warehouseStock: data.warehouse_stock,
      });

      setLastScannedBanner({
        productName: data.product_name,
        sku: data.sku,
        tp,
        mrp: mrpVal,
        stock: data.warehouse_stock,
        matchedVia: data.matched_via,
        clientName: data.matched_customer?.name ?? null,
      });
      playScanBeep(true);
    } catch (err) {
      playScanBeep(false);
      setCreateError(
        extractApiError(err, `No product variant found for barcode "${code}".`)
      );
    } finally {
      setScanning(false);
      setScanInput("");
      scanInputRef.current?.focus();
    }
  }

  function updateDraftQty(variantId: string, nextQty: number) {
    if (nextQty <= 0) {
      setDraftItems((prev) => prev.filter((i) => i.variantId !== variantId));
      return;
    }
    setDraftItems((prev) =>
      prev.map((i) => (i.variantId === variantId ? { ...i, quantity: nextQty } : i))
    );
  }

  async function handlePostOrder(e: FormEvent) {
    e.preventDefault();
    setCreateError(null);

    if (!selectedCustomerId) {
      setCreateError("Select a B2B customer / client first.");
      return;
    }
    if (draftItems.length === 0) {
      setCreateError("Scan or add at least one product item.");
      return;
    }

    setPostingOrder(true);
    try {
      const { data } = await api.post<FieldOrderAPI>(
        "/transactions/field-orders/",
        {
          customer: selectedCustomerId,
          outlet: selectedOutletId || null,
          order_taker: effectiveOrderTakerId || null,
          po_number: poNumber.trim(),
          notes: notes.trim(),
          items: draftItems.map((item) => ({
            variant: item.variantId,
            scanned_barcode: item.scannedBarcode,
            quantity: item.quantity,
            trade_price: item.tradePrice.toFixed(2),
            mrp: item.mrp.toFixed(2),
          })),
        }
      );

      showToast(
        `Posted Field Order ${data.order_number} (${formatBDT(
          data.total_estimated_amount
        )}) to Central PC queue.`
      );
      setSelectedCustomerId("");
      setSelectedOutletId("");
      setPoNumber("");
      setNotes("");
      setDraftItems([]);
      setLastScannedBanner(null);

      await loadOrders(false);
      setShareOrder(data);
    } catch (err) {
      setCreateError(extractApiError(err, "Failed to post field order."));
    } finally {
      setPostingOrder(false);
    }
  }

  async function handleDismissOrder(order: FieldOrderAPI) {
    setBusyOrderId(order.id);
    try {
      await api.post(`/transactions/field-orders/${order.id}/dismiss/`);
      showToast(
        `Dismissed ${order.order_number} from live queue (preserved in Order History).`
      );
      await loadOrders(false);
    } catch (err) {
      showToast(extractApiError(err, "Failed to dismiss order."), "error");
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleRestoreOrder(order: FieldOrderAPI) {
    setBusyOrderId(order.id);
    try {
      await api.post(`/transactions/field-orders/${order.id}/restore/`);
      showToast(`Restored ${order.order_number} back to Active Pending Queue.`);
      await loadOrders(false);
    } catch (err) {
      showToast(extractApiError(err, "Failed to restore order."), "error");
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleCancelOrder(order: FieldOrderAPI) {
    if (!window.confirm(`Cancel field order ${order.order_number}?`)) return;
    setBusyOrderId(order.id);
    try {
      await api.post(`/transactions/field-orders/${order.id}/cancel/`);
      showToast(`Cancelled order ${order.order_number}.`);
      await loadOrders(false);
    } catch (err) {
      showToast(extractApiError(err, "Failed to cancel order."), "error");
    } finally {
      setBusyOrderId(null);
    }
  }

  return (
    <AppShell
      title="Field Orders & Central Queue"
      subtitle="Live pending B2B orders from sales reps, WhatsApp share copies, and 1-click Chalan linkup in POS"
    >
      {/* Floating Toast */}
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

      {/* Top Tabs & Refresh */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-2xl border border-slate-800 bg-slate-900/80 p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab("queue")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "queue"
                ? "bg-amber-500/20 text-amber-300 border border-amber-500/35"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            <span>Active Pending Queue</span>
            {queueOrders.length > 0 && (
              <span className="rounded-full bg-amber-400 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-slate-950">
                {queueOrders.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("create")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "create"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/35"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Create New Order</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "history"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/35"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>Order History ({historyOrders.length})</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadOrders(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-emerald-400 ${
              refreshing ? "animate-spin" : ""
            }`}
          />
          <span>Refresh Queue</span>
        </button>
      </div>

      {/* TAB 1: ACTIVE PENDING QUEUE (CENTRAL PC DISPLAY) */}
      {activeTab === "queue" && (
        <div className="space-y-4">
          {loading ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-12 flex items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
              <span>Loading live pending orders...</span>
            </div>
          ) : queueOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/50 p-14 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500/60 mb-2.5" />
              <p className="text-sm font-semibold text-white">
                All caught up! No pending field orders in the live queue.
              </p>
              <p className="text-xs text-slate-400 mt-1">
                New orders submitted by field sales reps appear here
                automatically every 30 seconds.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab("create")}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create New Field Order</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {queueOrders.map((order) => {
                const isExpanded = Boolean(expandedOrderIds[order.id]);
                const totalUnits = order.items.reduce(
                  (acc, i) => acc + i.quantity,
                  0
                );
                const createdLabel = new Date(order.created_at).toLocaleString(
                  "en-GB",
                  {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: true,
                  }
                );
                const isBusy = busyOrderId === order.id;

                return (
                  <div
                    key={order.id}
                    className="rounded-2xl border border-amber-500/35 bg-slate-900/85 shadow-lg shadow-amber-950/20 overflow-hidden flex flex-col"
                  >
                    {/* Clickable Alert Header */}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => toggleExpand(order.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          toggleExpand(order.id);
                        }
                      }}
                      className="p-4 hover:bg-slate-800/40 transition cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
                            <span className="font-mono text-xs font-extrabold text-amber-300">
                              {order.order_number}
                            </span>
                            {order.po_number && (
                              <span className="rounded-md border border-sky-500/35 bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                                PO: {order.po_number}
                              </span>
                            )}
                          </div>

                          <h3 className="mt-1.5 text-base font-bold text-white leading-snug">
                            {order.outlet_name || order.customer_name}
                          </h3>
                          {order.outlet_name && (
                            <p className="text-xs font-medium text-emerald-300">
                              Client: {order.customer_name}
                              {order.outlet_code ? ` (${order.outlet_code})` : ""}
                            </p>
                          )}
                          {order.outlet_address && (
                            <p className="mt-1 flex items-start gap-1 text-xs text-slate-400">
                              <MapPin className="h-3.5 w-3.5 text-slate-500 shrink-0 mt-0.5" />
                              <span>{order.outlet_address}</span>
                            </p>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          <p className="font-mono text-base font-extrabold text-emerald-400">
                            {formatBDT(order.total_estimated_amount)}
                          </p>
                          <p className="text-[11px] text-slate-400 font-mono">
                            {order.items.length} SKU • {totalUnits} units
                          </p>
                          <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-400">
                            {isExpanded ? (
                              <>
                                <span>Hide items</span>
                                <ChevronUp className="h-3.5 w-3.5" />
                              </>
                            ) : (
                              <>
                                <span>View items</span>
                                <ChevronDown className="h-3.5 w-3.5" />
                              </>
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <User className="h-3 w-3 text-emerald-400" />
                          <span>
                            Order Taker:{" "}
                            <strong className="text-slate-200">
                              {order.order_taker_name || "Staff"}
                            </strong>
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Clock className="h-3 w-3 text-slate-500" />
                          <span>{createdLabel}</span>
                        </span>
                      </div>
                    </div>

                    {/* Expanded Itemized List */}
                    {isExpanded && (
                      <div className="border-t border-slate-800 bg-slate-950/70 px-4 py-3">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                                <th className="py-1.5 pr-2">Product</th>
                                <th className="py-1.5 px-2 text-right">Qty</th>
                                <th className="py-1.5 px-2 text-right">TP</th>
                                <th className="py-1.5 px-2 text-right">MRP</th>
                                <th className="py-1.5 pl-2 text-right">Total</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/60">
                              {order.items.map((item) => (
                                <tr key={item.id}>
                                  <td className="py-2 pr-2">
                                    <p className="font-semibold text-white">
                                      {item.product_name}
                                    </p>
                                    <p className="font-mono text-[10px] text-slate-400">
                                      {item.sku}
                                      {[item.size, item.color, item.pack_size]
                                        .filter(Boolean)
                                        .join(" / ") &&
                                        ` • ${[
                                          item.size,
                                          item.color,
                                          item.pack_size,
                                        ]
                                          .filter(Boolean)
                                          .join(" / ")}`}
                                    </p>
                                  </td>
                                  <td className="py-2 px-2 text-right font-mono font-bold text-white">
                                    {item.quantity}
                                  </td>
                                  <td className="py-2 px-2 text-right font-mono text-sky-300">
                                    {formatBDT(item.trade_price)}
                                  </td>
                                  <td className="py-2 px-2 text-right font-mono text-slate-300">
                                    {formatBDT(item.mrp)}
                                  </td>
                                  <td className="py-2 pl-2 text-right font-mono font-bold text-emerald-400">
                                    {formatBDT(item.line_total)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {order.notes && (
                          <p className="mt-2.5 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-[11px] text-slate-300">
                            <strong className="text-slate-400">Notes: </strong>
                            {order.notes}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Quick Action Bar */}
                    <div className="border-t border-slate-800 bg-slate-950/50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => router.push(`/pos?order_id=${order.id}`)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition cursor-pointer"
                      >
                        <span>Process Chalan in POS</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setShareOrder(order)}
                          className="inline-flex items-center gap-1 rounded-xl border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 px-3 py-2 text-xs font-semibold text-sky-300 cursor-pointer"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                          <span>Share Copy</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDismissOrder(order)}
                          title="Hide from Central PC display without deleting from history"
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 disabled:opacity-50 cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" />
                          )}
                          <span>Dismiss</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CREATE NEW ORDER */}
      {activeTab === "create" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Barcode Scanner + Product Picker */}
          <div className="lg:col-span-7 space-y-4">
            {/* Client / Mother Barcode Scanner */}
            <div className="rounded-2xl border border-emerald-500/30 bg-slate-900/80 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Barcode className="h-4 w-4 text-emerald-400" />
                    <span>Scan Client or Mother Barcode</span>
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Resolves any buyer-prefixed barcode (e.g. 3310001) to the
                    Mother Product with TP &amp; MRP
                  </p>
                </div>
              </div>

              <form onSubmit={handleBarcodeLookup} className="flex gap-2">
                <input
                  ref={scanInputRef}
                  type="text"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  placeholder="Scan client barcode (e.g. 3310001) or Mother barcode + Enter..."
                  className="flex-1 rounded-xl border border-emerald-500/40 bg-slate-950 px-3.5 py-2.5 font-mono text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20"
                />
                <button
                  type="submit"
                  disabled={scanning || !scanInput.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-50 cursor-pointer"
                >
                  {scanning ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  <span>Scan / Add</span>
                </button>
              </form>

              {lastScannedBanner && (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-emerald-200">
                      Added: {lastScannedBanner.productName}{" "}
                      <span className="font-mono text-emerald-300">
                        ({lastScannedBanner.sku})
                      </span>
                    </p>
                    <p className="text-[11px] text-emerald-200/80 mt-0.5">
                      {lastScannedBanner.matchedVia === "CLIENT_BARCODE" &&
                      lastScannedBanner.clientName
                        ? `Matched ${lastScannedBanner.clientName} Barcode • `
                        : ""}
                      Warehouse Stock: {lastScannedBanner.stock}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-xs font-bold">
                    <span className="rounded bg-sky-500/20 border border-sky-500/35 px-2 py-0.5 text-sky-300">
                      TP {formatBDT(lastScannedBanner.tp)}
                    </span>
                    <span className="rounded bg-slate-800 border border-slate-700 px-2 py-0.5 text-white">
                      MRP {formatBDT(lastScannedBanner.mrp)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Quick Catalog Search & Add */}
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={variantSearch}
                  onChange={(e) => setVariantSearch(e.target.value)}
                  placeholder="Or search CottonKing catalog by product name, SKU, or barcode..."
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-8 py-2.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
                />
                {variantSearch && (
                  <button
                    type="button"
                    onClick={() => setVariantSearch("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
                {filteredVariantPicker.map((v) => {
                  const tp =
                    Number(v.trade_price) > 0
                      ? v.trade_price
                      : v.wholesale_price;
                  const mrp = Number(v.mrp) > 0 ? v.mrp : v.retail_price;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => addVariantFromPicker(v)}
                      className="text-left rounded-xl border border-slate-800 bg-slate-950/70 hover:border-emerald-500/45 hover:bg-slate-900 p-3 transition cursor-pointer"
                    >
                      <p className="text-xs font-semibold text-white line-clamp-1">
                        {v.product_name}
                      </p>
                      <p className="font-mono text-[10px] text-slate-400 mt-0.5">
                        {v.sku}
                        {[v.size, v.color, v.pack_size]
                          .filter(Boolean)
                          .join(" / ") &&
                          ` • ${[v.size, v.color, v.pack_size]
                            .filter(Boolean)
                            .join(" / ")}`}
                      </p>
                      <div className="mt-2 flex items-center justify-between font-mono text-[11px]">
                        <span className="font-bold text-sky-300">
                          TP {formatBDT(tp)}
                        </span>
                        <span className="text-slate-300">
                          MRP {formatBDT(mrp)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Order Header + Items + Post CTA */}
          <form
            onSubmit={handlePostOrder}
            className="lg:col-span-5 rounded-2xl border border-slate-800/90 bg-slate-900/85 p-5 space-y-4"
          >
            <h2 className="text-sm font-bold text-white border-b border-slate-800 pb-3">
              Order Details &amp; Summary
            </h2>

            {createError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{createError}</span>
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Client / Customer *
                </label>
                <select
                  required
                  value={selectedCustomerId}
                  onChange={(e) => {
                    setSelectedCustomerId(e.target.value);
                    setSelectedOutletId("");
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                >
                  <option value="">Select B2B client...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.barcode_prefix ? ` [Prefix ${c.barcode_prefix}]` : ""} —{" "}
                      {c.phone}
                    </option>
                  ))}
                </select>
              </div>

              {customerOutlets.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-emerald-300 mb-1">
                    Showroom / Outlet
                  </label>
                  <select
                    value={selectedOutletId}
                    onChange={(e) => setSelectedOutletId(e.target.value)}
                    className="w-full rounded-xl border border-emerald-500/40 bg-slate-950 px-3 py-2 text-xs text-emerald-100 outline-none focus:border-emerald-400"
                  >
                    <option value="">Head Office / Select Showroom...</option>
                    {customerOutlets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                        {o.outlet_code ? ` (${o.outlet_code})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Client PO # (Optional)
                  </label>
                  <input
                    type="text"
                    value={poNumber}
                    onChange={(e) => setPoNumber(e.target.value)}
                    placeholder="e.g. PO-SHW-882"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Order Taker
                  </label>
                  <select
                    value={effectiveOrderTakerId}
                    onChange={(e) => setOrderTakerId(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  >
                    <option value="">Logged-in Staff</option>
                    {staffDirectory.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.role})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Order Notes
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Delivery timing, carton instructions..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>
            </div>

            {/* Draft Items List */}
            <div className="border-t border-slate-800 pt-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-300">
                  Order Items ({draftItems.length})
                </span>
                <span className="font-mono text-slate-400">
                  {draftItems.reduce((a, b) => a + b.quantity, 0)} units
                </span>
              </div>

              {draftItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                  Scan a barcode or click any variant on the left to build the
                  order.
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {draftItems.map((item) => (
                    <div
                      key={item.variantId}
                      className="rounded-xl border border-slate-800 bg-slate-950/75 p-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {item.productName}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400">
                          {item.sku} • TP {formatBDT(item.tradePrice)} • MRP{" "}
                          {formatBDT(item.mrp)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <div className="inline-flex items-center rounded-lg border border-slate-700 bg-slate-900">
                          <button
                            type="button"
                            onClick={() =>
                              updateDraftQty(item.variantId, item.quantity - 1)
                            }
                            className="p-1 text-slate-300 hover:text-white cursor-pointer"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            value={item.quantity}
                            onChange={(e) =>
                              updateDraftQty(
                                item.variantId,
                                parseInt(e.target.value, 10) || 1
                              )
                            }
                            className="w-11 bg-transparent text-center font-mono text-xs font-bold text-white outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateDraftQty(item.variantId, item.quantity + 1)
                            }
                            className="p-1 text-slate-300 hover:text-white cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => updateDraftQty(item.variantId, 0)}
                          className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Estimated Total + Post Order CTA */}
            <div className="border-t border-slate-800 pt-3 space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-semibold text-slate-400">
                  Estimated Total (TP)
                </span>
                <span className="font-mono text-xl font-extrabold text-emerald-400">
                  {formatBDT(draftEstimatedTotal)}
                </span>
              </div>

              <button
                type="submit"
                disabled={postingOrder || draftItems.length === 0}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 px-4 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-950/50 disabled:opacity-50 cursor-pointer"
              >
                {postingOrder ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Posting Order...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Post Order &amp; Generate Share Copy</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 3: PERMANENT ORDER HISTORY */}
      {activeTab === "history" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search by Order #, PO #, Chalan #, Client, Outlet, or Order Taker..."
                className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-4 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
              />
            </div>

            <select
              aria-label="Filter order history by status"
              value={historyStatusFilter}
              onChange={(e) => setHistoryStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 outline-none focus:border-emerald-400 sm:w-44"
            >
              <option value="">All Statuses</option>
              <option value="PENDING">Pending</option>
              <option value="FULFILLED">Fulfilled</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">Order # / PO #</th>
                    <th className="py-3 px-3">Client &amp; Outlet</th>
                    <th className="py-3 px-3">Order Taker</th>
                    <th className="py-3 px-3">Linked Chalan</th>
                    <th className="py-3 px-3 text-right">Est. Total (TP)</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-xs">
                  {filteredHistory.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-10 text-center text-slate-500"
                      >
                        No field orders match your search.
                      </td>
                    </tr>
                  ) : (
                    filteredHistory.map((ord) => {
                      const isBusy = busyOrderId === ord.id;
                      return (
                        <tr
                          key={ord.id}
                          className="hover:bg-slate-800/40 transition"
                        >
                          <td className="py-3.5 px-4">
                            <p className="font-mono font-bold text-white">
                              {ord.order_number}
                            </p>
                            {ord.po_number && (
                              <p className="font-mono text-[10px] text-sky-300">
                                PO: {ord.po_number}
                              </p>
                            )}
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              {new Date(ord.created_at).toLocaleString("en-GB", {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </p>
                          </td>
                          <td className="py-3.5 px-3">
                            <p className="font-semibold text-white">
                              {ord.customer_name}
                            </p>
                            {ord.outlet_name && (
                              <p className="text-[11px] text-emerald-300">
                                {ord.outlet_name}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-3 text-slate-300">
                            {ord.order_taker_name || "—"}
                          </td>
                          <td className="py-3.5 px-3 font-mono">
                            {ord.chalan_numbers.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {ord.chalan_numbers.map((ch) => (
                                  <span
                                    key={ch}
                                    className="rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300"
                                  >
                                    {ch}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-600">—</span>
                            )}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono font-bold text-white">
                            {formatBDT(ord.total_estimated_amount)}
                            <p className="text-[10px] font-normal text-slate-400">
                              {ord.items.reduce((a, b) => a + b.quantity, 0)}{" "}
                              units
                            </p>
                          </td>
                          <td className="py-3.5 px-3">
                            <div className="flex flex-wrap items-center gap-1">
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                  ORDER_STATUS_STYLES[ord.status]
                                }`}
                              >
                                {ord.status}
                              </span>
                              {ord.status === "PENDING" &&
                                ord.is_dismissed_from_display && (
                                  <span className="rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
                                    Dismissed
                                  </span>
                                )}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setShareOrder(ord)}
                                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 px-2 py-1 text-[11px] font-semibold text-sky-300 cursor-pointer"
                              >
                                <Share2 className="h-3 w-3" />
                                <span>Copy</span>
                              </button>

                              {ord.status === "PENDING" && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      router.push(`/pos?order_id=${ord.id}`)
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-2.5 py-1 text-[11px] font-bold text-slate-950 cursor-pointer"
                                  >
                                    <span>POS</span>
                                    <ArrowRight className="h-3 w-3" />
                                  </button>

                                  {ord.is_dismissed_from_display && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        void handleRestoreOrder(ord)
                                      }
                                      title="Restore to Active Pending Queue"
                                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-2 py-1 text-[11px] font-semibold text-amber-300 cursor-pointer"
                                    >
                                      <RotateCcw className="h-3 w-3" />
                                      <span>Restore</span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleCancelOrder(ord)}
                                    title="Cancel Order"
                                    className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
                                  >
                                    <XCircle className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SHAREABLE ORDER COPY MODAL */}
      <ShareOrderModal order={shareOrder} onClose={() => setShareOrder(null)} />
    </AppShell>
  );
}

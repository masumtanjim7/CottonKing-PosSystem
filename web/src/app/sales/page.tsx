"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  CloudUpload,
  Loader2,
  Printer,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import ThermalReceiptModal from "@/components/pos/ThermalReceiptModal";
import api, { extractApiError } from "@/lib/api";
import { formatBDT } from "@/lib/format";
import { getCachedBusinessSetting } from "@/lib/offlineDb";
import { useAuthStore } from "@/store/authStore";
import type {
  BusinessSetting,
  CashRegisterShift,
  PaginatedResponse,
  ReceiptData,
  ReturnType,
  SaleResponse,
  SaleReturnAPI,
} from "@/types/pos";

type SalesTab = "sales" | "returns" | "shifts";

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "error";
}

interface ReturnDraftItem {
  variant: string;
  sku: string;
  product_name: string;
  maxQty: number;
  unitRefund: number;
  returnQty: number;
}

const SALE_STATUS_STYLES: Record<SaleResponse["status"], string> = {
  COMPLETED: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
  HOLD: "border-amber-500/35 bg-amber-500/15 text-amber-300",
  VOID: "border-rose-500/35 bg-rose-500/15 text-rose-300",
  RETURNED: "border-sky-500/35 bg-sky-500/15 text-sky-300",
};

export default function SalesPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const selectedBranch = useAuthStore((s) => s.selectedBranch);
  const branchId = selectedBranch?.id ?? "";

  const [activeTab, setActiveTab] = useState<SalesTab>("sales");
  const [refreshing, setRefreshing] = useState(false);

  // Business setting for receipt reprint
  const [businessSetting, setBusinessSetting] =
    useState<BusinessSetting | null>(() => getCachedBusinessSetting());

  // Sales History state
  const [sales, setSales] = useState<SaleResponse[]>([]);
  const [salesLoading, setSalesLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [saleTypeFilter, setSaleTypeFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  // Returns & Exchanges state
  const [returnsList, setReturnsList] = useState<SaleReturnAPI[]>([]);
  const [returnsLoading, setReturnsLoading] = useState(false);

  // Cash Shifts state
  const [shifts, setShifts] = useState<CashRegisterShift[]>([]);
  const [shiftsLoading, setShiftsLoading] = useState(false);
  const [shiftStatusFilter, setShiftStatusFilter] = useState("");

  // Modals: Reprint Receipt, Process Return, Void Sale
  const [receiptData, setReceiptData] = useState<ReceiptData | null>(null);

  const [returnTargetSale, setReturnTargetSale] = useState<SaleResponse | null>(
    null
  );
  const [returnDraftItems, setReturnDraftItems] = useState<ReturnDraftItem[]>(
    []
  );
  const [returnType, setReturnType] = useState<ReturnType>("REFUND");
  const [returnReason, setReturnReason] = useState("");
  const [returnSaving, setReturnSaving] = useState(false);
  const [returnError, setReturnError] = useState<string | null>(null);

  const [voidTargetSale, setVoidTargetSale] = useState<SaleResponse | null>(
    null
  );
  const [voidReason, setVoidReason] = useState("");
  const [voidSaving, setVoidSaving] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);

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

  // Load business settings once for receipt header/footer
  useEffect(() => {
    if (!hasHydrated || !accessToken) return;
    let active = true;
    api
      .get<BusinessSetting>("/core/settings/")
      .then(({ data }) => {
        if (active) setBusinessSetting(data);
      })
      .catch(() => {
        // fallback to cached setting
      });
    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken]);

  const fetchSales = useCallback(async () => {
    const params: Record<string, string> = {};
    if (branchId) params.branch = branchId;
    if (statusFilter) params.status = statusFilter;
    if (saleTypeFilter) params.sale_type = saleTypeFilter;
    if (searchQuery.trim()) params.search = searchQuery.trim();
    const { data } = await api.get<PaginatedResponse<SaleResponse>>(
      "/transactions/sales/",
      { params }
    );
    setSales(data.results || []);
  }, [branchId, statusFilter, saleTypeFilter, searchQuery]);

  const fetchReturns = useCallback(async () => {
    const params: Record<string, string> = {};
    if (branchId) params.branch = branchId;
    const { data } = await api.get<PaginatedResponse<SaleReturnAPI>>(
      "/transactions/returns/",
      { params }
    );
    setReturnsList(data.results || []);
  }, [branchId]);

  const fetchShifts = useCallback(async () => {
    const params: Record<string, string> = {};
    if (branchId) params.branch = branchId;
    if (shiftStatusFilter) params.status = shiftStatusFilter;
    const { data } = await api.get<PaginatedResponse<CashRegisterShift>>(
      "/transactions/shifts/",
      { params }
    );
    setShifts(data.results || []);
  }, [branchId, shiftStatusFilter]);

  useEffect(() => {
    if (!hasHydrated || !accessToken || activeTab !== "sales") return;
    let active = true;
    const params: Record<string, string> = {};
    if (branchId) params.branch = branchId;
    if (statusFilter) params.status = statusFilter;
    if (saleTypeFilter) params.sale_type = saleTypeFilter;
    if (searchQuery.trim()) params.search = searchQuery.trim();

    api
      .get<PaginatedResponse<SaleResponse>>("/transactions/sales/", { params })
      .then(({ data }) => {
        if (active) setSales(data.results || []);
      })
      .catch((err) => {
        if (active) {
          showToast(extractApiError(err, "Failed to load sales history."), "error");
        }
      })
      .finally(() => {
        if (active) setSalesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    hasHydrated,
    accessToken,
    activeTab,
    branchId,
    statusFilter,
    saleTypeFilter,
    searchQuery,
    showToast,
  ]);

  useEffect(() => {
    if (!hasHydrated || !accessToken || activeTab !== "returns") return;
    let active = true;
    const params: Record<string, string> = {};
    if (branchId) params.branch = branchId;

    api
      .get<PaginatedResponse<SaleReturnAPI>>("/transactions/returns/", { params })
      .then(({ data }) => {
        if (active) setReturnsList(data.results || []);
      })
      .catch((err) => {
        if (active) {
          showToast(extractApiError(err, "Failed to load returns."), "error");
        }
      })
      .finally(() => {
        if (active) setReturnsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, activeTab, branchId, showToast]);

  useEffect(() => {
    if (!hasHydrated || !accessToken || activeTab !== "shifts") return;
    let active = true;
    const params: Record<string, string> = {};
    if (branchId) params.branch = branchId;
    if (shiftStatusFilter) params.status = shiftStatusFilter;

    api
      .get<PaginatedResponse<CashRegisterShift>>("/transactions/shifts/", {
        params,
      })
      .then(({ data }) => {
        if (active) setShifts(data.results || []);
      })
      .catch((err) => {
        if (active) {
          showToast(extractApiError(err, "Failed to load cash shifts."), "error");
        }
      })
      .finally(() => {
        if (active) setShiftsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, activeTab, branchId, shiftStatusFilter, showToast]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      if (activeTab === "sales") await fetchSales();
      if (activeTab === "returns") await fetchReturns();
      if (activeTab === "shifts") await fetchShifts();
    } catch (err) {
      showToast(extractApiError(err, "Refresh failed."), "error");
    } finally {
      setRefreshing(false);
    }
  }

  function openReceiptReprint(sale: SaleResponse) {
    const mapped: ReceiptData = {
      invoice_number: sale.invoice_number,
      is_offline: false,
      client_sale_uuid: sale.client_sale_uuid || sale.id,
      sold_at: sale.sold_at,
      branch_name: sale.branch_name,
      branch_code: sale.branch_code,
      cashier_name: sale.cashier_username || "Staff",
      customer_name: sale.customer_name || "Walk-in Customer",
      customer_phone: sale.customer_phone || "",
      sale_type: sale.sale_type,
      items: sale.items.map((item) => ({
        sku: item.sku,
        product_name: item.product_name,
        variant_label: "",
        quantity: item.quantity,
        unit_price: Number(item.unit_price) || 0,
        discount_amount: Number(item.discount_amount) || 0,
        vat_amount: Number(item.vat_amount) || 0,
        line_total: Number(item.line_total) || 0,
      })),
      subtotal: Number(sale.subtotal) || 0,
      discount_amount: Number(sale.discount_amount) || 0,
      vat_amount: Number(sale.vat_amount) || 0,
      total_amount: Number(sale.total_amount) || 0,
      payments: sale.payments.map((p) => ({
        method: p.method,
        amount: Number(p.amount) || 0,
        reference_no: p.reference_no || "",
      })),
      paid_amount: Number(sale.paid_amount) || 0,
      change_amount: Number(sale.change_amount) || 0,
      store_name: businessSetting?.company_name || "CottonKing",
      receipt_header: businessSetting?.receipt_header || "",
      receipt_footer:
        businessSetting?.receipt_footer || "Thank you for shopping at CottonKing!",
      tax_registration_no: businessSetting?.tax_registration_no || "",
    };
    setReceiptData(mapped);
  }

  function openReturnModal(sale: SaleResponse) {
    setReturnTargetSale(sale);
    setReturnType("REFUND");
    setReturnReason("");
    setReturnError(null);
    setReturnDraftItems(
      sale.items.map((item) => {
        const lineTot = Number(item.line_total) || 0;
        const unitRef = item.quantity > 0 ? lineTot / item.quantity : 0;
        return {
          variant: item.variant,
          sku: item.sku,
          product_name: item.product_name,
          maxQty: item.quantity,
          unitRefund: unitRef,
          returnQty: 0,
        };
      })
    );
  }

  async function handleProcessReturn(e: FormEvent) {
    e.preventDefault();
    if (!returnTargetSale) return;
    setReturnError(null);

    const selected = returnDraftItems.filter((item) => item.returnQty > 0);
    if (selected.length === 0) {
      setReturnError("Select a return quantity of at least 1 item.");
      return;
    }

    setReturnSaving(true);
    try {
      const { data } = await api.post<SaleReturnAPI>("/transactions/returns/", {
        original_sale: returnTargetSale.id,
        return_type: returnType,
        reason: returnReason.trim(),
        items: selected.map((item) => ({
          variant: item.variant,
          quantity: item.returnQty,
        })),
      });
      setReturnTargetSale(null);
      showToast(
        `Processed ${data.return_type} ${data.return_number} (${formatBDT(data.total_refund_amount)}). Stock restocked.`
      );
      await fetchSales();
    } catch (err) {
      setReturnError(extractApiError(err, "Failed to process sale return."));
    } finally {
      setReturnSaving(false);
    }
  }

  async function handleConfirmVoid(e: FormEvent) {
    e.preventDefault();
    if (!voidTargetSale) return;
    setVoidError(null);
    setVoidSaving(true);
    try {
      const { data } = await api.post<SaleResponse>(
        `/transactions/sales/${voidTargetSale.id}/void/`,
        { reason: voidReason.trim() }
      );
      setVoidTargetSale(null);
      setVoidReason("");
      showToast(`Invoice ${data.invoice_number} voided and stock restored.`);
      await fetchSales();
    } catch (err) {
      setVoidError(extractApiError(err, "Failed to void invoice."));
    } finally {
      setVoidSaving(false);
    }
  }

  const estimatedReturnRefund = returnDraftItems.reduce(
    (sum, item) => sum + item.unitRefund * item.returnQty,
    0
  );

  return (
    <AppShell
      title="Sales & Returns"
      subtitle="Invoice history, thermal receipt reprinting, customer refunds/exchanges, and register shifts"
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

      {/* Tabs & Refresh */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-2xl border border-slate-800 bg-slate-900/80 p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab("sales")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "sales"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <ReceiptText className="h-3.5 w-3.5" />
            <span>Sales History</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setReturnsLoading(true);
              setActiveTab("returns");
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "returns"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Returns &amp; Exchanges</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShiftsLoading(true);
              setActiveTab("shifts");
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "shifts"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            <span>Cash Shifts</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 transition cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-emerald-400 ${
              refreshing ? "animate-spin" : ""
            }`}
          />
          <span>Refresh</span>
        </button>
      </div>

      {/* TAB 1: SALES HISTORY */}
      {activeTab === "sales" && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by invoice number, customer name, or phone..."
                className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-8 py-2.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter by sale status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-700/80 bg-slate-950 px-3.5 py-2.5 text-xs font-medium text-slate-200 outline-none focus:border-emerald-400 md:w-44"
            >
              <option value="">All Statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="HOLD">Hold</option>
              <option value="VOID">Void</option>
              <option value="RETURNED">Returned</option>
            </select>

            <select
              aria-label="Filter by sale type"
              value={saleTypeFilter}
              onChange={(e) => setSaleTypeFilter(e.target.value)}
              className="rounded-xl border border-slate-700/80 bg-slate-950 px-3.5 py-2.5 text-xs font-medium text-slate-200 outline-none focus:border-emerald-400 md:w-44"
            >
              <option value="">All Sale Types</option>
              <option value="RETAIL">Retail</option>
              <option value="WHOLESALE">Wholesale</option>
            </select>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            {salesLoading ? (
              <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Loading sales invoices...</span>
              </div>
            ) : sales.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <ReceiptText className="mx-auto h-9 w-9 text-slate-600 mb-2" />
                <p className="text-sm font-medium text-slate-300">
                  No sales invoices found
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-3 px-4">Invoice &amp; Flags</th>
                      <th className="py-3 px-3">Date / Branch</th>
                      <th className="py-3 px-3">Customer</th>
                      <th className="py-3 px-3">Type</th>
                      <th className="py-3 px-3 text-right">Total</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {sales.map((sale) => (
                      <tr
                        key={sale.id}
                        className="hover:bg-slate-800/40 transition"
                      >
                        <td className="py-3.5 px-4">
                          <p className="font-mono font-bold text-white">
                            {sale.invoice_number}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {sale.is_offline_synced && (
                              <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                                <CloudUpload className="h-2.5 w-2.5" />
                                Offline Synced
                              </span>
                            )}
                            {sale.has_stock_discrepancy && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 border border-amber-500/35 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                <AlertTriangle className="h-2.5 w-2.5" />
                                Stock Discrepancy
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-slate-300 whitespace-nowrap">
                          <p>
                            {new Date(sale.sold_at).toLocaleString("en-GB", {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </p>
                          <p className="text-[11px] font-mono text-slate-400">
                            {sale.branch_code} • {sale.cashier_username || "—"}
                          </p>
                        </td>
                        <td className="py-3.5 px-3">
                          <p className="font-medium text-slate-200">
                            {sale.customer_name || "Walk-in"}
                          </p>
                          {sale.customer_phone && (
                            <p className="font-mono text-[11px] text-slate-400">
                              {sale.customer_phone}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-200">
                            {sale.sale_type}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <p className="font-mono font-bold text-emerald-400">
                            {formatBDT(sale.total_amount)}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            {sale.items.length} item
                            {sale.items.length !== 1 ? "s" : ""}
                          </p>
                        </td>
                        <td className="py-3.5 px-3">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              SALE_STATUS_STYLES[sale.status]
                            }`}
                          >
                            {sale.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openReceiptReprint(sale)}
                              title="View / Reprint Receipt"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition cursor-pointer"
                            >
                              <Printer className="h-3 w-3 text-emerald-400" />
                              <span>Receipt</span>
                            </button>

                            {(sale.status === "COMPLETED" ||
                              sale.status === "RETURNED") && (
                              <button
                                type="button"
                                onClick={() => openReturnModal(sale)}
                                title="Process Return / Exchange"
                                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-sky-300 transition cursor-pointer"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Return</span>
                              </button>
                            )}

                            {sale.status === "COMPLETED" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setVoidTargetSale(sale);
                                  setVoidReason("");
                                  setVoidError(null);
                                }}
                                title="Void Sale"
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300 transition cursor-pointer"
                              >
                                <Ban className="h-3 w-3" />
                                <span>Void</span>
                              </button>
                            )}
                          </div>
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

      {/* TAB 2: RETURNS & EXCHANGES */}
      {activeTab === "returns" && (
        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
          {returnsLoading ? (
            <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
              <span>Loading returns...</span>
            </div>
          ) : returnsList.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <RotateCcw className="mx-auto h-9 w-9 text-slate-600 mb-2" />
              <p className="text-sm font-medium text-slate-300">
                No returns or exchanges processed yet
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">Return #</th>
                    <th className="py-3 px-4">Original Invoice</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Items</th>
                    <th className="py-3 px-4 text-right">Refund Amount</th>
                    <th className="py-3 px-4">Reason</th>
                    <th className="py-3 px-4">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-xs">
                  {returnsList.map((ret) => (
                    <tr
                      key={ret.id}
                      className="hover:bg-slate-800/40 transition"
                    >
                      <td className="py-3.5 px-4 font-mono font-bold text-white">
                        {ret.return_number}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-emerald-300">
                        {ret.original_invoice_number}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            ret.return_type === "REFUND"
                              ? "border-rose-500/30 bg-rose-500/15 text-rose-300"
                              : "border-sky-500/30 bg-sky-500/15 text-sky-300"
                          }`}
                        >
                          {ret.return_type}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-300">
                        {ret.items
                          .map((i) => `${i.sku} ×${i.quantity}`)
                          .join(", ")}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-rose-300">
                        {formatBDT(ret.total_refund_amount)}
                      </td>
                      <td className="py-3.5 px-4 text-slate-400 max-w-[220px] truncate">
                        {ret.reason || "—"}
                      </td>
                      <td className="py-3.5 px-4 text-slate-400 whitespace-nowrap font-mono">
                        {new Date(ret.created_at).toLocaleString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CASH SHIFTS */}
      {activeTab === "shifts" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <select
              aria-label="Filter shifts by status"
              value={shiftStatusFilter}
              onChange={(e) => setShiftStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-700/80 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 outline-none focus:border-emerald-400"
            >
              <option value="">All Shift Statuses</option>
              <option value="OPEN">Open</option>
              <option value="CLOSED">Closed</option>
            </select>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            {shiftsLoading ? (
              <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Loading shift logs...</span>
              </div>
            ) : shifts.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <Clock className="mx-auto h-9 w-9 text-slate-600 mb-2" />
                <p className="text-sm font-medium text-slate-300">
                  No cash register shifts recorded
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-3 px-4">Branch</th>
                      <th className="py-3 px-3">Cashier</th>
                      <th className="py-3 px-3 text-right">Opening</th>
                      <th className="py-3 px-3 text-right">Expected</th>
                      <th className="py-3 px-3 text-right">Actual Closing</th>
                      <th className="py-3 px-3 text-right">Discrepancy</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-4">Opened / Closed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {shifts.map((shift) => {
                      const disc = Number(shift.discrepancy) || 0;
                      const discColor =
                        Math.abs(disc) < 0.01
                          ? "text-emerald-400"
                          : disc > 0
                          ? "text-emerald-300"
                          : "text-rose-400";

                      return (
                        <tr
                          key={shift.id}
                          className="hover:bg-slate-800/40 transition"
                        >
                          <td className="py-3.5 px-4 font-mono font-semibold text-white">
                            {shift.branch_code} — {shift.branch_name}
                          </td>
                          <td className="py-3.5 px-3 text-slate-200">
                            {shift.cashier_username}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono text-slate-300">
                            {formatBDT(shift.opening_cash)}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono text-slate-200">
                            {formatBDT(shift.expected_cash)}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono text-white">
                            {shift.actual_closing_cash !== null
                              ? formatBDT(shift.actual_closing_cash)
                              : "—"}
                          </td>
                          <td
                            className={`py-3.5 px-3 text-right font-mono font-bold ${discColor}`}
                          >
                            {shift.status === "CLOSED"
                              ? `${disc > 0 ? "+" : ""}${formatBDT(disc)}`
                              : "—"}
                          </td>
                          <td className="py-3.5 px-3">
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                shift.status === "OPEN"
                                  ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                                  : "border-slate-700 bg-slate-800 text-slate-300"
                              }`}
                            >
                              {shift.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-slate-400 font-mono text-[11px] whitespace-nowrap">
                            <div>
                              In:{" "}
                              {new Date(shift.opened_at).toLocaleString(
                                "en-GB",
                                {
                                  day: "2-digit",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                }
                              )}
                            </div>
                            {shift.closed_at && (
                              <div>
                                Out:{" "}
                                {new Date(shift.closed_at).toLocaleString(
                                  "en-GB",
                                  {
                                    day: "2-digit",
                                    month: "short",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  }
                                )}
                              </div>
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

      {/* REPRINT THERMAL RECEIPT MODAL */}
      <ThermalReceiptModal
        receipt={receiptData}
        onNewSale={() => setReceiptData(null)}
        closeLabel="Close Receipt"
      />

      {/* PROCESS RETURN / EXCHANGE MODAL */}
      {returnTargetSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">
                  Process Return / Exchange
                </h2>
                <p className="text-xs text-emerald-300 font-mono mt-0.5">
                  Invoice {returnTargetSale.invoice_number} (
                  {returnTargetSale.branch_code})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReturnTargetSale(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {returnError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{returnError}</span>
              </div>
            )}

            <form onSubmit={handleProcessReturn} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Return Type
                  </label>
                  <select
                    value={returnType}
                    onChange={(e) => setReturnType(e.target.value as ReturnType)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-emerald-400"
                  >
                    <option value="REFUND">Refund (Cash)</option>
                    <option value="EXCHANGE">Exchange</option>
                  </select>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 px-3.5 py-2">
                  <p className="text-[10px] uppercase text-slate-400">
                    Estimated Refund
                  </p>
                  <p className="font-mono text-base font-bold text-rose-300">
                    {formatBDT(estimatedReturnRefund)}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Select Return Quantities
                </p>
                {returnDraftItems.map((item, idx) => (
                  <div
                    key={`${item.variant}-${idx}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">
                        {item.product_name}
                      </p>
                      <p className="font-mono text-[11px] text-slate-400">
                        {item.sku} • Sold: {item.maxQty} •{" "}
                        {formatBDT(item.unitRefund)}/unit
                      </p>
                    </div>
                    <input
                      type="number"
                      min="0"
                      max={item.maxQty}
                      value={item.returnQty}
                      onChange={(e) => {
                        const qty = Math.max(
                          0,
                          Math.min(item.maxQty, parseInt(e.target.value, 10) || 0)
                        );
                        setReturnDraftItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, returnQty: qty } : row
                          )
                        );
                      }}
                      className="w-20 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-center font-mono text-xs font-bold text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Reason
                </label>
                <input
                  type="text"
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  placeholder="Size mismatch, defective stitch, customer exchange..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReturnTargetSale(null)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={returnSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-500 hover:bg-sky-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {returnSaving && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>Confirm Return &amp; Restock</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VOID SALE CONFIRMATION MODAL */}
      {voidTargetSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Ban className="h-5 w-5 text-rose-400" />
                <h2 className="text-base font-bold text-white">
                  Void Invoice {voidTargetSale.invoice_number}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setVoidTargetSale(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300 mb-4">
              Voiding this invoice ({formatBDT(voidTargetSale.total_amount)})
              will mark it as <strong className="text-rose-300">VOID</strong>{" "}
              and restock all items back into{" "}
              <strong className="text-white">
                {voidTargetSale.branch_code}
              </strong>
              .
            </p>

            {voidError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{voidError}</span>
              </div>
            )}

            <form onSubmit={handleConfirmVoid} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Void Reason (optional)
                </label>
                <input
                  type="text"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="Duplicate entry, billing mistake..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-rose-400"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setVoidTargetSale(null)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={voidSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-500 hover:bg-rose-400 px-4 py-2 text-xs font-bold text-white disabled:opacity-60 cursor-pointer"
                >
                  {voidSaving && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>Confirm Void</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}

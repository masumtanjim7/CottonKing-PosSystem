"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AlertCircle,
  AlertTriangle,
  Barcode,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileCheck2,
  FileSpreadsheet,
  History,
  Loader2,
  Package,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import TopSheetPrintModal from "@/components/grn/TopSheetPrintModal";
import api, { extractApiError, fetchAllPages } from "@/lib/api";
import { exportToCsv } from "@/lib/exportCsv";
import { formatBDT } from "@/lib/format";
import { getCachedBusinessSetting, playScanBeep } from "@/lib/offlineDb";
import { useAuthStore } from "@/store/authStore";
import type {
  BillSubmissionStatus,
  BusinessSetting,
  CustomerAPI,
  GrnStatus,
  SaleResponse,
  TopSheetAPI,
  TopSheetItemAPI,
  TopSheetStatus,
} from "@/types/pos";

type GrnTab = "pending-grn" | "lookup" | "builder" | "history";

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "error";
}

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const emptySubscribe = () => () => {};
function getClientToday(): string {
  return todayIso();
}
function getServerToday(): string {
  return "";
}

const GRN_STATUS_STYLES: Record<GrnStatus, string> = {
  PENDING: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  RECEIVED: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  DISCREPANCY: "border-rose-500/40 bg-rose-500/15 text-rose-300",
};

const BILL_STATUS_STYLES: Record<BillSubmissionStatus, string> = {
  NOT_SUBMITTED: "border-slate-700 bg-slate-800 text-slate-300",
  SUBMITTED: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  RETURNED: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  PAID: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
};

const TOP_SHEET_STATUS_STYLES: Record<TopSheetStatus, string> = {
  DRAFT: "border-slate-700 bg-slate-800 text-slate-300",
  SUBMITTED: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  RETURNED: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  SETTLED: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
};

export default function GrnTopSheetPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);

  const clientToday = useSyncExternalStore(
    emptySubscribe,
    getClientToday,
    getServerToday
  );

  const [activeTab, setActiveTab] = useState<GrnTab>("pending-grn");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Core data
  const [customers, setCustomers] = useState<CustomerAPI[]>([]);
  const [pendingGrnSales, setPendingGrnSales] = useState<SaleResponse[]>([]);
  const [topSheets, setTopSheets] = useState<TopSheetAPI[]>([]);
  const [businessSetting] = useState<BusinessSetting | null>(() =>
    getCachedBusinessSetting()
  );

  // Tab 1: Missing / Pending GRN filters & quick scan
  const [pendingCustomerFilter, setPendingCustomerFilter] = useState("");
  const [pendingOutletFilter, setPendingOutletFilter] = useState("");
  const [pendingScanCode, setPendingScanCode] = useState("");
  const [pendingScanning, setPendingScanning] = useState(false);

  // GRN Entry Modal state
  const [grnTargetSale, setGrnTargetSale] = useState<SaleResponse | null>(null);
  const [grnNumberInput, setGrnNumberInput] = useState("");
  const [grnPoInput, setGrnPoInput] = useState("");
  const [grnReceivedAmtInput, setGrnReceivedAmtInput] = useState("");
  const [grnNotesInput, setGrnNotesInput] = useState("");
  const [restockSectionOpen, setRestockSectionOpen] = useState(false);
  const [restockShortage, setRestockShortage] = useState(false);
  const [returnedQtyByItem, setReturnedQtyByItem] = useState<
    Record<string, string>
  >({});
  const [grnSaving, setGrnSaving] = useState(false);
  const [grnError, setGrnError] = useState<string | null>(null);

  // Tab 2: 360° Chalan Lookup state
  const lookupInputRef = useRef<HTMLInputElement | null>(null);
  const [lookupCode, setLookupCode] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<SaleResponse | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  // Tab 3: Scan-to-Build Top Sheet state
  const builderScanRef = useRef<HTMLInputElement | null>(null);
  const [builderCustomerId, setBuilderCustomerId] = useState("");
  const [customSubmitDate, setCustomSubmitDate] = useState<string | null>(null);
  const builderSubmitDate = customSubmitDate ?? clientToday;
  const [builderNotes, setBuilderNotes] = useState("");
  const [builderScanCode, setBuilderScanCode] = useState("");
  const [builderScanning, setBuilderScanning] = useState(false);
  const [eligibleCustomerSales, setEligibleCustomerSales] = useState<
    SaleResponse[]
  >([]);
  const [builderSales, setBuilderSales] = useState<SaleResponse[]>([]);
  const [builderSaving, setBuilderSaving] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);

  // Tab 4: Top Sheet History state
  const [historySearch, setHistorySearch] = useState("");
  const [expandedSheetIds, setExpandedSheetIds] = useState<
    Record<string, boolean>
  >({});
  const [printingTopSheet, setPrintingTopSheet] = useState<TopSheetAPI | null>(
    null
  );
  const [cancelTarget, setCancelTarget] = useState<{
    sheet: TopSheetAPI;
    item: TopSheetItemAPI;
  } | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancellingItem, setCancellingItem] = useState(false);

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

  const loadCoreData = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);
      try {
        const [custList, pendingSales, sheetsList] = await Promise.all([
          fetchAllPages<CustomerAPI>("/parties/customers/", { is_active: true }),
          fetchAllPages<SaleResponse>("/transactions/sales/", {
            sale_type: "WHOLESALE",
            grn_status: "PENDING",
            status: "COMPLETED",
          }),
          fetchAllPages<TopSheetAPI>("/transactions/top-sheets/"),
        ]);
        setCustomers(custList);
        setPendingGrnSales(pendingSales);
        setTopSheets(sheetsList);
      } catch (err) {
        if (isManual) {
          showToast(
            extractApiError(err, "Failed to refresh GRN & Top Sheets."),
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

  useEffect(() => {
    if (!hasHydrated || !accessToken) return;
    let active = true;

    Promise.all([
      fetchAllPages<CustomerAPI>("/parties/customers/", { is_active: true }),
      fetchAllPages<SaleResponse>("/transactions/sales/", {
        sale_type: "WHOLESALE",
        grn_status: "PENDING",
        status: "COMPLETED",
      }),
      fetchAllPages<TopSheetAPI>("/transactions/top-sheets/"),
    ])
      .then(([custList, pendingSales, sheetsList]) => {
        if (!active) return;
        setCustomers(custList);
        setPendingGrnSales(pendingSales);
        setTopSheets(sheetsList);
      })
      .catch((err) => {
        if (active) {
          showToast(
            extractApiError(err, "Failed to load GRN & Top Sheets."),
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

  // Load eligible unsubmitted chalans when customer changes in Top Sheet Builder
  useEffect(() => {
    if (!hasHydrated || !accessToken || !builderCustomerId) return;
    let active = true;
    fetchAllPages<SaleResponse>("/transactions/sales/", {
      customer: builderCustomerId,
      status: "COMPLETED",
    })
      .then((sales) => {
        if (!active) return;
        setEligibleCustomerSales(
          sales.filter((s) => s.bill_submission_status !== "SUBMITTED")
        );
      })
      .catch(() => {
        if (active) setEligibleCustomerSales([]);
      });
    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, builderCustomerId]);

  // Auto-focus scanner when switching to Lookup or Builder
  useEffect(() => {
    if (activeTab === "lookup") {
      window.setTimeout(() => lookupInputRef.current?.focus(), 60);
    } else if (activeTab === "builder" && builderCustomerId) {
      window.setTimeout(() => builderScanRef.current?.focus(), 60);
    }
  }, [activeTab, builderCustomerId]);

  // Outlets dropdown for Pending GRN customer filter
  const pendingFilterOutlets = useMemo(() => {
    if (!pendingCustomerFilter) return [];
    const cust = customers.find((c) => c.id === pendingCustomerFilter);
    return cust?.outlets || [];
  }, [customers, pendingCustomerFilter]);

  const filteredPendingGrnSales = useMemo(() => {
    return pendingGrnSales.filter((s) => {
      if (pendingCustomerFilter && s.customer !== pendingCustomerFilter) {
        return false;
      }
      if (pendingOutletFilter && s.outlet !== pendingOutletFilter) {
        return false;
      }
      return true;
    });
  }, [pendingGrnSales, pendingCustomerFilter, pendingOutletFilter]);

  // GRN Entry Modal Helpers
  function openGrnModal(sale: SaleResponse) {
    setGrnTargetSale(sale);
    setGrnNumberInput(sale.grn_number || "");
    setGrnPoInput(sale.po_number || "");
    setGrnReceivedAmtInput(
      sale.grn_received_amount !== null && sale.grn_received_amount !== undefined
        ? sale.grn_received_amount
        : sale.total_amount
    );
    setGrnNotesInput(sale.grn_notes || "");
    setRestockSectionOpen(false);
    setRestockShortage(false);
    setReturnedQtyByItem({});
    setGrnError(null);
  }

  async function handlePendingGrnScan(e: FormEvent) {
    e.preventDefault();
    const code = pendingScanCode.trim();
    if (!code) return;
    setPendingScanning(true);
    try {
      const { data } = await api.get<SaleResponse>(
        "/transactions/sales/lookup-chalan/",
        { params: { chalan: code } }
      );
      playScanBeep(true);
      openGrnModal(data);
    } catch (err) {
      playScanBeep(false);
      showToast(
        extractApiError(err, `Chalan "${code}" not found.`),
        "error"
      );
    } finally {
      setPendingScanning(false);
      setPendingScanCode("");
    }
  }

  async function handleSubmitGrn(e: FormEvent) {
    e.preventDefault();
    if (!grnTargetSale) return;
    setGrnError(null);

    if (!grnNumberInput.trim()) {
      setGrnError("GRN number is required.");
      return;
    }
    const amt = Number(grnReceivedAmtInput);
    if (!Number.isFinite(amt) || amt < 0) {
      setGrnError("Enter a valid non-negative GRN received amount.");
      return;
    }

    const returnedItemsPayload =
      grnModalDiscrepancy > 0 && restockShortage
        ? grnTargetSale.items
            .map((item) => ({
              sale_item_id: item.id,
              returned_qty: parseInt(returnedQtyByItem[item.id] || "0", 10) || 0,
            }))
            .filter((entry) => entry.returned_qty > 0)
        : [];
    const totalRestockedUnits = returnedItemsPayload.reduce(
      (sum, entry) => sum + entry.returned_qty,
      0
    );

    setGrnSaving(true);
    try {
      const { data } = await api.post<SaleResponse>(
        `/transactions/sales/${grnTargetSale.id}/record-grn/`,
        {
          grn_number: grnNumberInput.trim(),
          grn_received_amount: amt.toFixed(2),
          po_number: grnPoInput.trim(),
          grn_notes: grnNotesInput.trim(),
          restock_shortage: returnedItemsPayload.length > 0,
          returned_items: returnedItemsPayload,
        }
      );
      setGrnTargetSale(null);
      if (lookupResult?.id === data.id) {
        setLookupResult(data);
      }
      const disc = Number(data.grn_discrepancy_amount || 0);
      showToast(
        disc > 0
          ? `Recorded GRN ${data.grn_number} with ${formatBDT(
              disc
            )} short-receive discrepancy${
              totalRestockedUnits > 0
                ? ` and restocked ${totalRestockedUnits} returned unit(s) to warehouse`
                : ""
            }.`
          : `Recorded full GRN ${data.grn_number} for ${
              data.chalan_number || data.invoice_number
            }.`
      );
      await loadCoreData(false);
    } catch (err) {
      setGrnError(extractApiError(err, "Failed to record GRN."));
    } finally {
      setGrnSaving(false);
    }
  }

  // 360° Lookup Handler
  async function handleLookupChalan(e: FormEvent) {
    e.preventDefault();
    const code = lookupCode.trim();
    if (!code) return;

    setLookupLoading(true);
    setLookupError(null);
    try {
      const { data } = await api.get<SaleResponse>(
        "/transactions/sales/lookup-chalan/",
        { params: { chalan: code } }
      );
      setLookupResult(data);
      playScanBeep(true);
    } catch (err) {
      playScanBeep(false);
      setLookupResult(null);
      setLookupError(
        extractApiError(err, `No Chalan, Invoice, or GRN found for "${code}".`)
      );
    } finally {
      setLookupLoading(false);
      setLookupCode("");
      lookupInputRef.current?.focus();
    }
  }

  // Top Sheet Builder Helpers
  function appendSaleToBuilder(sale: SaleResponse) {
    setBuilderError(null);
    if (builderCustomerId && sale.customer !== builderCustomerId) {
      setBuilderError(
        `Chalan ${sale.chalan_number || sale.invoice_number} belongs to ${
          sale.customer_name || "another customer"
        }, not the selected customer.`
      );
      playScanBeep(false);
      return;
    }
    if (sale.bill_submission_status === "SUBMITTED") {
      setBuilderError(
        `Chalan ${
          sale.chalan_number || sale.invoice_number
        } is already submitted on Top Sheet ${sale.top_sheet_number || ""}.`
      );
      playScanBeep(false);
      return;
    }
    if (builderSales.some((s) => s.id === sale.id)) {
      showToast(
        `Chalan ${sale.chalan_number || sale.invoice_number} is already in the list.`,
        "error"
      );
      playScanBeep(false);
      return;
    }
    if (!builderCustomerId && sale.customer) {
      setBuilderCustomerId(sale.customer);
    }
    setBuilderSales((prev) => [...prev, sale]);
    playScanBeep(true);
  }

  async function handleBuilderScan(e: FormEvent) {
    e.preventDefault();
    const code = builderScanCode.trim();
    if (!code) return;

    setBuilderScanning(true);
    setBuilderError(null);
    try {
      const { data } = await api.get<SaleResponse>(
        "/transactions/sales/lookup-chalan/",
        { params: { chalan: code } }
      );
      appendSaleToBuilder(data);
    } catch (err) {
      playScanBeep(false);
      setBuilderError(
        extractApiError(err, `Chalan "${code}" not found.`)
      );
    } finally {
      setBuilderScanning(false);
      setBuilderScanCode("");
      builderScanRef.current?.focus();
    }
  }

  const builderTotals = useMemo(() => {
    const orig = builderSales.reduce(
      (sum, s) => sum + (Number(s.total_amount) || 0),
      0
    );
    const payable = builderSales.reduce(
      (sum, s) =>
        sum +
        (s.grn_received_amount !== null && s.grn_received_amount !== undefined
          ? Number(s.grn_received_amount)
          : Number(s.total_amount) || 0),
      0
    );
    return { orig, payable };
  }, [builderSales]);

  async function handleSaveTopSheet() {
    setBuilderError(null);
    if (!builderCustomerId) {
      setBuilderError("Select a B2B Customer first.");
      return;
    }
    if (builderSales.length === 0) {
      setBuilderError("Scan or add at least one chalan to build a Top Sheet.");
      return;
    }

    setBuilderSaving(true);
    try {
      const { data } = await api.post<TopSheetAPI>(
        "/transactions/top-sheets/",
        {
          customer: builderCustomerId,
          sale_ids: builderSales.map((s) => s.id),
          submit_date: builderSubmitDate || undefined,
          notes: builderNotes.trim(),
        }
      );
      showToast(
        `Created Top Sheet ${data.top_sheet_number} (${formatBDT(
          data.total_grn_amount
        )}) with ${data.items.length} chalan(s).`
      );
      setBuilderSales([]);
      setBuilderNotes("");
      setEligibleCustomerSales((prev) =>
        prev.filter((s) => !data.items.some((i) => i.sale === s.id))
      );
      setPrintingTopSheet(data);
      await loadCoreData(false);
    } catch (err) {
      setBuilderError(extractApiError(err, "Failed to create Top Sheet."));
    } finally {
      setBuilderSaving(false);
    }
  }

  // Top Sheet History cancel item
  async function handleConfirmCancelItem(e: FormEvent) {
    e.preventDefault();
    if (!cancelTarget) return;
    setCancellingItem(true);
    try {
      const { data } = await api.post<TopSheetAPI>(
        `/transactions/top-sheets/${cancelTarget.sheet.id}/cancel-item/`,
        {
          item_id: cancelTarget.item.id,
          reason: cancelReason.trim(),
        }
      );
      showToast(
        `Marked ${
          cancelTarget.item.chalan_number || cancelTarget.item.invoice_number
        } as Returned/Cancelled — freed for future Top Sheet submission.`
      );
      setCancelTarget(null);
      setCancelReason("");
      setTopSheets((prev) =>
        prev.map((ts) => (ts.id === data.id ? data : ts))
      );
      await loadCoreData(false);
    } catch (err) {
      showToast(extractApiError(err, "Failed to cancel Top Sheet item."), "error");
    } finally {
      setCancellingItem(false);
    }
  }

  const filteredHistorySheets = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return topSheets;
    return topSheets.filter(
      (ts) =>
        ts.top_sheet_number.toLowerCase().includes(q) ||
        ts.customer_name.toLowerCase().includes(q) ||
        ts.items.some(
          (i) =>
            (i.chalan_number && i.chalan_number.toLowerCase().includes(q)) ||
            (i.grn_number && i.grn_number.toLowerCase().includes(q))
        )
    );
  }, [topSheets, historySearch]);

  const grnModalOriginalAmt = grnTargetSale
    ? Number(grnTargetSale.total_amount) || 0
    : 0;
  const grnModalReceivedNum = Number(grnReceivedAmtInput);
  const grnModalDiscrepancy =
    Number.isFinite(grnModalReceivedNum) && grnModalReceivedNum >= 0
      ? Math.max(0, grnModalOriginalAmt - grnModalReceivedNum)
      : 0;

  return (
    <AppShell
      title="GRN & Top Sheets"
      subtitle="Buyer GRN reconciliation, 360° Chalan barcode audit, and Scan-to-Build Head Office Top Sheets"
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

      {/* Tabs & Refresh Strip */}
      <div className="mb-6 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-2xl border border-slate-800 bg-slate-900/80 p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab("pending-grn")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "pending-grn"
                ? "bg-amber-500/20 text-amber-300 border border-amber-500/35"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Missing / Pending GRN</span>
            {pendingGrnSales.length > 0 && (
              <span className="rounded-full bg-amber-400 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-slate-950">
                {pendingGrnSales.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("lookup")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "lookup"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/35"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Barcode className="h-3.5 w-3.5" />
            <span>Scan &amp; Lookup Chalan (360&deg;)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("builder")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "builder"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/35"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Top Sheet Builder</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "history"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/35"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>Top Sheet History ({topSheets.length})</span>
          </button>
        </div>

        <div className="flex items-center gap-2 self-start xl:self-auto">
          {activeTab === "pending-grn" && (
            <button
              type="button"
              disabled={filteredPendingGrnSales.length === 0}
              onClick={() =>
                exportToCsv(
                  "cottonking-missing-pending-grn.csv",
                  [
                    "Chalan #",
                    "Invoice #",
                    "Customer",
                    "Outlet",
                    "Order #",
                    "PO #",
                    "Dispatch Date",
                    "Chalan Amount (৳)",
                    "GRN Status",
                  ],
                  filteredPendingGrnSales.map((s) => [
                    s.chalan_number || "",
                    s.invoice_number,
                    s.customer_name || "",
                    s.outlet_name || "",
                    s.field_order_number || "",
                    s.po_number || "",
                    s.sold_at,
                    s.total_amount,
                    s.grn_status || "PENDING",
                  ])
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3.5 py-2 text-xs font-semibold text-emerald-300 disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Excel (CSV)</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadCoreData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-emerald-400 ${
                refreshing ? "animate-spin" : ""
              }`}
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: MISSING / PENDING GRN                                          */}
      {/* ===================================================================== */}
      {activeTab === "pending-grn" && (
        <div className="space-y-4">
          {/* Fast Scan Chalan Bar + Filters */}
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
            <form
              onSubmit={handlePendingGrnScan}
              className="lg:col-span-6 flex gap-2"
            >
              <div className="relative flex-1">
                <Barcode className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-400" />
                <input
                  type="text"
                  value={pendingScanCode}
                  onChange={(e) => setPendingScanCode(e.target.value)}
                  placeholder="Scan Chalan Barcode (e.g. CH-20261228-0001) + Enter to record GRN..."
                  className="w-full rounded-xl border border-emerald-500/40 bg-slate-950 pl-9 pr-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
                />
              </div>
              <button
                type="submit"
                disabled={pendingScanning || !pendingScanCode.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-bold text-slate-950 disabled:opacity-50 cursor-pointer"
              >
                {pendingScanning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileCheck2 className="h-3.5 w-3.5" />
                )}
                <span>Open GRN</span>
              </button>
            </form>

            <div className="lg:col-span-6 flex flex-wrap gap-2 justify-end">
              <select
                aria-label="Filter pending GRN by customer"
                value={pendingCustomerFilter}
                onChange={(e) => {
                  setPendingCustomerFilter(e.target.value);
                  setPendingOutletFilter("");
                }}
                className="rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-slate-200 outline-none focus:border-emerald-400"
              >
                <option value="">All B2B Customers</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              {pendingFilterOutlets.length > 0 && (
                <select
                  aria-label="Filter pending GRN by outlet"
                  value={pendingOutletFilter}
                  onChange={(e) => setPendingOutletFilter(e.target.value)}
                  className="rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-slate-200 outline-none focus:border-emerald-400"
                >
                  <option value="">All Outlets</option>
                  {pendingFilterOutlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            {loading ? (
              <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Loading wholesale chalans awaiting GRN...</span>
              </div>
            ) : filteredPendingGrnSales.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-500/70 mb-2" />
                <p className="text-sm font-semibold text-white">
                  No Pending GRNs found
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  All dispatched wholesale chalans have been reconciled with
                  buyer GRNs.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-3 px-4">Chalan # / Invoice #</th>
                      <th className="py-3 px-3">Customer &amp; Outlet</th>
                      <th className="py-3 px-3">Order # / PO #</th>
                      <th className="py-3 px-3">Date</th>
                      <th className="py-3 px-3 text-right">
                        Chalan Amount (&#2547;)
                      </th>
                      <th className="py-3 px-3">GRN Status</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {filteredPendingGrnSales.map((sale) => (
                      <tr
                        key={sale.id}
                        className="hover:bg-slate-800/40 transition"
                      >
                        <td className="py-3.5 px-4 font-mono">
                          <p className="font-bold text-emerald-300">
                            {sale.chalan_number || "No Chalan #"}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {sale.invoice_number}
                          </p>
                        </td>
                        <td className="py-3.5 px-3">
                          <p className="font-semibold text-white">
                            {sale.customer_name || "—"}
                          </p>
                          {sale.outlet_name && (
                            <p className="text-[11px] text-sky-300">
                              {sale.outlet_name}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-3 font-mono text-slate-300">
                          {sale.field_order_number && (
                            <p className="text-[11px] text-amber-300">
                              {sale.field_order_number}
                            </p>
                          )}
                          <p className="text-[11px]">
                            {sale.po_number ? `PO: ${sale.po_number}` : "No PO"}
                          </p>
                        </td>
                        <td className="py-3.5 px-3 font-mono text-slate-400 whitespace-nowrap">
                          {new Date(sale.sold_at).toLocaleDateString("en-GB", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono font-bold text-white">
                          {formatBDT(sale.total_amount)}
                        </td>
                        <td className="py-3.5 px-3">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              GRN_STATUS_STYLES[sale.grn_status || "PENDING"]
                            }`}
                          >
                            {sale.grn_status || "PENDING"}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openGrnModal(sale)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-xs font-bold text-slate-950 cursor-pointer"
                          >
                            <FileCheck2 className="h-3.5 w-3.5" />
                            <span>Enter GRN</span>
                          </button>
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

      {/* ===================================================================== */}
      {/* TAB 2: SCAN & LOOKUP CHALAN (360° HISTORY)                            */}
      {/* ===================================================================== */}
      {activeTab === "lookup" && (
        <div className="space-y-5">
          <form
            onSubmit={handleLookupChalan}
            className="rounded-2xl border border-emerald-500/30 bg-slate-900/80 p-5 flex flex-col sm:flex-row gap-3"
          >
            <div className="relative flex-1">
              <Barcode className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-400" />
              <input
                ref={lookupInputRef}
                type="text"
                value={lookupCode}
                onChange={(e) => setLookupCode(e.target.value)}
                placeholder="Scan Chalan Barcode (CH-...), Invoice #, or GRN # and press Enter..."
                className="w-full rounded-xl border border-emerald-500/40 bg-slate-950 pl-10 pr-4 py-3 font-mono text-sm text-white placeholder:text-slate-500 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>
            <button
              type="submit"
              disabled={lookupLoading || !lookupCode.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-6 py-3 text-xs font-bold text-slate-950 disabled:opacity-50 cursor-pointer"
            >
              {lookupLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              <span>360&deg; Lookup</span>
            </button>
          </form>

          {lookupError && (
            <div className="flex items-start gap-2 rounded-2xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{lookupError}</span>
            </div>
          )}

          {lookupResult && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-6">
              {/* Top Audit Header */}
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-slate-800 pb-5">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-mono text-xl font-extrabold text-emerald-400">
                      {lookupResult.chalan_number || lookupResult.invoice_number}
                    </h2>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                        GRN_STATUS_STYLES[lookupResult.grn_status || "PENDING"]
                      }`}
                    >
                      GRN: {lookupResult.grn_status || "PENDING"}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                        BILL_STATUS_STYLES[
                          lookupResult.bill_submission_status || "NOT_SUBMITTED"
                        ]
                      }`}
                    >
                      BILL:{" "}
                      {lookupResult.bill_submission_status || "NOT_SUBMITTED"}
                    </span>
                    <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-[10px] font-semibold text-slate-200">
                      DELIVERY: {lookupResult.delivery_status}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-white">
                    {lookupResult.customer_name || "Walk-in Customer"}
                    {lookupResult.outlet_name
                      ? ` → ${lookupResult.outlet_name}`
                      : ""}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {lookupResult.delivery_address || "CottonKing Warehouse"} •{" "}
                    {new Date(lookupResult.sold_at).toLocaleString("en-GB")}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openGrnModal(lookupResult)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                  >
                    <FileCheck2 className="h-3.5 w-3.5" />
                    <span>
                      {lookupResult.grn_number
                        ? "Update GRN"
                        : "Record GRN"}
                    </span>
                  </button>
                </div>
              </div>

              {/* Document References Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <p className="text-[10px] uppercase text-slate-500">
                    Invoice #
                  </p>
                  <p className="mt-1 font-mono text-xs font-bold text-white">
                    {lookupResult.invoice_number}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <p className="text-[10px] uppercase text-slate-500">Order #</p>
                  <p className="mt-1 font-mono text-xs font-bold text-amber-300">
                    {lookupResult.field_order_number || "Direct Sale"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <p className="text-[10px] uppercase text-slate-500">
                    Client PO #
                  </p>
                  <p className="mt-1 font-mono text-xs font-bold text-sky-300">
                    {lookupResult.po_number || "—"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <p className="text-[10px] uppercase text-slate-500">GRN #</p>
                  <p className="mt-1 font-mono text-xs font-bold text-emerald-300">
                    {lookupResult.grn_number || "Pending"}
                  </p>
                  {lookupResult.grn_received_date && (
                    <p className="font-mono text-[10px] text-slate-500">
                      {lookupResult.grn_received_date}
                    </p>
                  )}
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <p className="text-[10px] uppercase text-slate-500">
                    Top Sheet #
                  </p>
                  <p className="mt-1 font-mono text-xs font-bold text-sky-300">
                    {lookupResult.top_sheet_number || "Not Submitted"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <p className="text-[10px] uppercase text-slate-500">
                    Bill Submit Date
                  </p>
                  <p className="mt-1 font-mono text-xs font-bold text-white">
                    {lookupResult.bill_submitted_date || "—"}
                  </p>
                </div>
              </div>

              {/* Financial Reconciliation Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                  <p className="text-[10px] uppercase text-slate-400">
                    Original Chalan Amt
                  </p>
                  <p className="mt-1 font-mono text-base font-extrabold text-white">
                    {formatBDT(lookupResult.total_amount)}
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
                  <p className="text-[10px] uppercase text-emerald-300">
                    GRN Received Amt
                  </p>
                  <p className="mt-1 font-mono text-base font-extrabold text-emerald-300">
                    {lookupResult.grn_received_amount !== null &&
                    lookupResult.grn_received_amount !== undefined
                      ? formatBDT(lookupResult.grn_received_amount)
                      : "Pending"}
                  </p>
                </div>
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5">
                  <p className="text-[10px] uppercase text-rose-300">
                    GRN Discrepancy
                  </p>
                  <p className="mt-1 font-mono text-base font-extrabold text-rose-300">
                    {formatBDT(lookupResult.grn_discrepancy_amount || 0)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                  <p className="text-[10px] uppercase text-slate-400">
                    Paid Amount
                  </p>
                  <p className="mt-1 font-mono text-base font-bold text-slate-200">
                    {formatBDT(lookupResult.paid_amount)}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5">
                  <p className="text-[10px] uppercase text-amber-300">
                    Current Due Balance
                  </p>
                  <p className="mt-1 font-mono text-base font-extrabold text-amber-300">
                    {formatBDT(lookupResult.due_amount)}
                  </p>
                </div>
              </div>

              {/* 3-Staff Audit Trail */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs font-bold text-emerald-300 flex items-center gap-1.5 mb-3">
                  <UserCheck className="h-4 w-4" />
                  <span>3-Staff Accountability Trail</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                    <p className="text-[10px] uppercase text-slate-500">
                      1. Order Taker (Sales Rep)
                    </p>
                    <p className="mt-1 font-semibold text-white">
                      {lookupResult.order_taker_name || "Not Assigned"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                    <p className="text-[10px] uppercase text-slate-500">
                      2. Packer (Mal Namano)
                    </p>
                    <p className="mt-1 font-semibold text-white">
                      {lookupResult.packer_name || "Not Assigned"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                    <p className="text-[10px] uppercase text-slate-500">
                      3. Delivery Person
                    </p>
                    <p className="mt-1 font-semibold text-white">
                      {lookupResult.delivery_staff_name ||
                        lookupResult.delivered_by ||
                        "Not Assigned"}
                    </p>
                    {lookupResult.vehicle_no && (
                      <p className="font-mono text-[10px] text-slate-400">
                        Vehicle: {lookupResult.vehicle_no}
                      </p>
                    )}
                  </div>
                </div>
                {lookupResult.grn_notes && (
                  <p className="mt-3 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
                    <strong>GRN Notes: </strong>
                    {lookupResult.grn_notes}
                  </p>
                )}
              </div>

              {/* Itemized Table */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                  <Package className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Dispatched Items ({lookupResult.items.length})</span>
                </h3>
                <div className="overflow-x-auto rounded-xl border border-slate-800">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 bg-slate-950/70 text-[10px] uppercase text-slate-400">
                        <th className="py-2.5 px-3">SKU</th>
                        <th className="py-2.5 px-3">Product &amp; Variant</th>
                        <th className="py-2.5 px-3 text-right">Qty</th>
                        <th className="py-2.5 px-3 text-right">Unit Price</th>
                        <th className="py-2.5 px-3 text-right">VAT</th>
                        <th className="py-2.5 px-3 text-right">Line Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {lookupResult.items.map((item) => (
                        <tr key={item.id}>
                          <td className="py-2.5 px-3 font-mono font-semibold text-emerald-300">
                            {item.sku}
                          </td>
                          <td className="py-2.5 px-3 text-white">
                            {item.product_name}
                            {[item.size, item.color, item.pack_size]
                              .filter(Boolean)
                              .join(" / ") && (
                              <span className="ml-1.5 text-[10px] text-slate-400">
                                (
                                {[item.size, item.color, item.pack_size]
                                  .filter(Boolean)
                                  .join(" / ")}
                                )
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-white">
                            {item.quantity}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-300">
                            {formatBDT(item.unit_price)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-400">
                            {formatBDT(item.vat_amount)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-400">
                            {formatBDT(item.line_total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: SCAN-TO-BUILD TOP SHEET GENERATOR                              */}
      {/* ===================================================================== */}
      {activeTab === "builder" && (
        <div className="space-y-4">
          {/* Customer, Submit Date & Notes */}
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-4">
              <label className="block text-xs font-medium text-slate-300 mb-1">
                B2B Customer (Head Office) *
              </label>
              <select
                value={builderCustomerId}
                onChange={(e) => {
                  setBuilderCustomerId(e.target.value);
                  setBuilderSales([]);
                  setBuilderError(null);
                }}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
              >
                <option value="">Select client (e.g. Shwapno)...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Submit Date *
              </label>
              <input
                type="date"
                value={builderSubmitDate}
                onChange={(e) => setCustomSubmitDate(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
              />
            </div>

            <div className="md:col-span-5">
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Submission Notes (Optional)
              </label>
              <input
                type="text"
                value={builderNotes}
                onChange={(e) => setBuilderNotes(e.target.value)}
                placeholder="e.g. December Week 4 bill bundle — submitted to Accounts Desk"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
              />
            </div>
          </div>

          {/* Scan Chalan Barcode OR Pick from Unsubmitted Dropdown */}
          <div className="rounded-2xl border border-emerald-500/30 bg-slate-900/80 p-5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
            <form
              onSubmit={handleBuilderScan}
              className="lg:col-span-7 flex gap-2 items-end"
            >
              <div className="flex-1">
                <label className="block text-xs font-semibold text-emerald-300 mb-1">
                  Scan Chalan Barcode to Append
                </label>
                <div className="relative">
                  <Barcode className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-400" />
                  <input
                    ref={builderScanRef}
                    type="text"
                    value={builderScanCode}
                    onChange={(e) => setBuilderScanCode(e.target.value)}
                    placeholder="Scan printed Chalan barcode (CH-...) + Enter..."
                    className="w-full rounded-xl border border-emerald-500/40 bg-slate-950 pl-9 pr-3 py-2.5 font-mono text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={builderScanning || !builderScanCode.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-50 cursor-pointer"
              >
                {builderScanning ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                <span>Scan Add</span>
              </button>
            </form>

            <div className="lg:col-span-5">
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Or Pick Eligible Unsubmitted Chalan
              </label>
              <select
                value=""
                disabled={!builderCustomerId}
                onChange={(e) => {
                  const chosen = eligibleCustomerSales.find(
                    (s) => s.id === e.target.value
                  );
                  if (chosen) appendSaleToBuilder(chosen);
                }}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-slate-200 outline-none focus:border-emerald-400 disabled:opacity-50"
              >
                <option value="">
                  {builderCustomerId
                    ? `Select from ${
                        eligibleCustomerSales.filter(
                          (s) => !builderSales.some((b) => b.id === s.id)
                        ).length
                      } unsubmitted chalan(s)...`
                    : "Select a customer first..."}
                </option>
                {eligibleCustomerSales
                  .filter((s) => !builderSales.some((b) => b.id === s.id))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.chalan_number || s.invoice_number} —{" "}
                      {s.outlet_name || "HO"} — GRN: {s.grn_number || "Pending"}{" "}
                      ({formatBDT(s.grn_received_amount ?? s.total_amount)})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {builderError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{builderError}</span>
            </div>
          )}

          {/* Top Sheet Builder Table */}
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 overflow-hidden">
            {builderSales.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <FileSpreadsheet className="mx-auto h-9 w-9 text-slate-600 mb-2" />
                <p className="text-sm font-medium text-slate-300">
                  Top Sheet is empty
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Scan Chalan barcodes or pick eligible chalans above to compile
                  your Head Office bill bundle.
                </p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 bg-slate-950/60 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        <th className="py-3 px-3 text-center w-10">SL</th>
                        <th className="py-3 px-3">Chalan #</th>
                        <th className="py-3 px-3">Outlet</th>
                        <th className="py-3 px-3">PO #</th>
                        <th className="py-3 px-3">GRN #</th>
                        <th className="py-3 px-3 text-right">Original Amt</th>
                        <th className="py-3 px-3 text-right">
                          Final Payable (GRN)
                        </th>
                        <th className="py-3 px-3 text-right">Remove</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80">
                      {builderSales.map((sale, idx) => {
                        const payable =
                          sale.grn_received_amount !== null &&
                          sale.grn_received_amount !== undefined
                            ? Number(sale.grn_received_amount)
                            : Number(sale.total_amount) || 0;
                        return (
                          <tr key={sale.id} className="hover:bg-slate-800/30">
                            <td className="py-3 px-3 text-center font-mono text-slate-400">
                              {idx + 1}
                            </td>
                            <td className="py-3 px-3 font-mono font-bold text-emerald-300">
                              {sale.chalan_number || sale.invoice_number}
                            </td>
                            <td className="py-3 px-3 text-white">
                              {sale.outlet_name || "Head Office"}
                            </td>
                            <td className="py-3 px-3 font-mono text-slate-300">
                              {sale.po_number || "—"}
                            </td>
                            <td className="py-3 px-3 font-mono">
                              {sale.grn_number ? (
                                <span className="text-emerald-300 font-semibold">
                                  {sale.grn_number}
                                </span>
                              ) : (
                                <span className="rounded bg-amber-500/15 border border-amber-500/35 px-1.5 py-0.5 text-[10px] text-amber-300">
                                  No GRN
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right font-mono text-slate-400">
                              {formatBDT(sale.total_amount)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-bold text-white">
                              {formatBDT(payable)}
                            </td>
                            <td className="py-3 px-3 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setBuilderSales((prev) =>
                                    prev.filter((s) => s.id !== sale.id)
                                  )
                                }
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Live Totals Footer & Save CTA */}
                <div className="border-t border-slate-800 bg-slate-950/90 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-6 text-xs">
                    <div>
                      <span className="text-slate-400 block">Chalans</span>
                      <strong className="font-mono text-base text-white">
                        {builderSales.length}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">
                        Original Total
                      </span>
                      <strong className="font-mono text-base text-slate-300">
                        {formatBDT(builderTotals.orig)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-emerald-400 block">
                        Final Payable (GRN Total)
                      </span>
                      <strong className="font-mono text-xl font-extrabold text-emerald-400">
                        {formatBDT(builderTotals.payable)}
                      </strong>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={builderSaving}
                    onClick={() => void handleSaveTopSheet()}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 px-5 py-3 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-950/50 disabled:opacity-50 cursor-pointer"
                  >
                    {builderSaving ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Printer className="h-4 w-4" />
                    )}
                    <span>Save &amp; Print Top Sheet</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: TOP SHEET HISTORY                                              */}
      {/* ===================================================================== */}
      {activeTab === "history" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4">
            <div className="relative max-w-md">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search by Top Sheet #, Customer, Chalan #, or GRN #..."
                className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-4 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
              />
            </div>
          </div>

          <div className="space-y-3">
            {filteredHistorySheets.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/50 p-12 text-center text-xs text-slate-500">
                No Top Sheets created yet. Build one in the Top Sheet Builder
                tab.
              </div>
            ) : (
              filteredHistorySheets.map((ts) => {
                const isExpanded = Boolean(expandedSheetIds[ts.id]);
                return (
                  <div
                    key={ts.id}
                    className="rounded-2xl border border-slate-800/90 bg-slate-900/75 overflow-hidden"
                  >
                    <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSheetIds((prev) => ({
                            ...prev,
                            [ts.id]: !prev[ts.id],
                          }))
                        }
                        className="text-left flex items-start gap-3 flex-1 cursor-pointer"
                      >
                        <span className="mt-0.5 text-slate-400">
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4 text-emerald-400" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </span>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-extrabold text-emerald-300">
                              {ts.top_sheet_number}
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                TOP_SHEET_STATUS_STYLES[ts.status]
                              }`}
                            >
                              {ts.status}
                            </span>
                            <span className="font-mono text-xs text-slate-400">
                              {ts.submit_date}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-white mt-1">
                            {ts.customer_name} • {ts.active_item_count} active /{" "}
                            {ts.items.length} total chalan(s)
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <p className="font-mono text-sm font-extrabold text-white">
                            {formatBDT(ts.total_grn_amount)}
                          </p>
                          {ts.total_chalan_amount !== ts.total_grn_amount && (
                            <p className="font-mono text-[10px] text-slate-400">
                              Orig: {formatBDT(ts.total_chalan_amount)}
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setPrintingTopSheet(ts)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-2 text-xs font-semibold text-emerald-300 cursor-pointer"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          <span>Reprint A4</span>
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-slate-800 bg-slate-950/60 p-4">
                        <div className="overflow-x-auto rounded-xl border border-slate-800">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-slate-800 bg-slate-900/80 text-[10px] uppercase text-slate-400">
                                <th className="py-2 px-3">Chalan #</th>
                                <th className="py-2 px-3">Outlet</th>
                                <th className="py-2 px-3">PO # / GRN #</th>
                                <th className="py-2 px-3 text-right">
                                  Payable Amt
                                </th>
                                <th className="py-2 px-3">Status</th>
                                <th className="py-2 px-3 text-right">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70">
                              {ts.items.map((item) => (
                                <tr key={item.id}>
                                  <td className="py-2.5 px-3 font-mono font-bold text-white">
                                    {item.chalan_number || item.invoice_number}
                                  </td>
                                  <td className="py-2.5 px-3 text-slate-300">
                                    {item.outlet_name || "Head Office"}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono text-slate-300">
                                    {item.po_number || "—"} /{" "}
                                    <span className="text-emerald-300">
                                      {item.grn_number || "No GRN"}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-400">
                                    {formatBDT(item.payable_amount)}
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <span
                                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                        item.status === "SUBMITTED"
                                          ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                                          : "border-rose-500/40 bg-rose-500/15 text-rose-300"
                                      }`}
                                    >
                                      {item.status === "SUBMITTED"
                                        ? "SUBMITTED"
                                        : "RETURNED / CANCELLED"}
                                    </span>
                                    {item.returned_reason && (
                                      <p className="text-[10px] text-rose-300 mt-0.5">
                                        {item.returned_reason}
                                      </p>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-right">
                                    {item.status === "SUBMITTED" ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setCancelTarget({ sheet: ts, item });
                                          setCancelReason("");
                                        }}
                                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-300 cursor-pointer"
                                      >
                                        <XCircle className="h-3 w-3" />
                                        <span>Mark Returned / Cancel</span>
                                      </button>
                                    ) : (
                                      <span className="text-[11px] text-slate-500">
                                        Freed for re-submit
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: RECORD / RECONCILE GRN                                         */}
      {/* ===================================================================== */}
      {grnTargetSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-white">
                  Record Buyer GRN —{" "}
                  <span className="font-mono text-emerald-400">
                    {grnTargetSale.chalan_number || grnTargetSale.invoice_number}
                  </span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {grnTargetSale.customer_name}
                  {grnTargetSale.outlet_name
                    ? ` → ${grnTargetSale.outlet_name}`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGrnTargetSale(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {grnError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{grnError}</span>
              </div>
            )}

            <form onSubmit={handleSubmitGrn} className="space-y-4">
              {/* Original Read-Only Amount */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 flex items-center justify-between">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">
                    Original Chalan Amount (Preserved Permanently)
                  </p>
                  <p className="font-mono text-lg font-extrabold text-white mt-0.5">
                    {formatBDT(grnModalOriginalAmt)}
                  </p>
                </div>
                <span className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[10px] font-semibold text-slate-300">
                  Read-only
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-300 mb-1">
                    GRN Number *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={grnNumberInput}
                    onChange={(e) => setGrnNumberInput(e.target.value)}
                    placeholder="Scan or type GRN # (e.g. GRN-2026-441)"
                    className="w-full rounded-xl border border-emerald-500/40 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    PO Number (Editable)
                  </label>
                  <input
                    type="text"
                    value={grnPoInput}
                    onChange={(e) => setGrnPoInput(e.target.value)}
                    placeholder="Client PO #"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Actual GRN Received Amount (&#2547;) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={grnReceivedAmtInput}
                  onChange={(e) => setGrnReceivedAmtInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm font-bold text-white outline-none focus:border-emerald-400"
                />
              </div>

              {/* Live Discrepancy Preview */}
              <div
                className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between ${
                  grnModalDiscrepancy > 0
                    ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
                    : "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                }`}
              >
                <span className="font-semibold">
                  {grnModalDiscrepancy > 0
                    ? "Short-Received Discrepancy (Auto-Posts Sales Allowance):"
                    : "Full GRN Match:"}
                </span>
                <span className="font-mono text-sm font-extrabold">
                  {grnModalDiscrepancy > 0
                    ? `-${formatBDT(grnModalDiscrepancy)} short`
                    : "৳0.00"}
                </span>
              </div>

              {/* Optional Collapsible Short-Receive Physical Stock Restock */}
              {grnModalDiscrepancy > 0 && grnTargetSale.items.length > 0 && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setRestockSectionOpen((prev) => !prev)}
                    className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/15 transition cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Package className="h-3.5 w-3.5 text-amber-400" />
                      <span>
                        Restock Short-Received / Returned Items to Warehouse
                        (Optional)
                      </span>
                    </span>
                    {restockSectionOpen ? (
                      <ChevronUp className="h-4 w-4 text-amber-300 shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-amber-300 shrink-0" />
                    )}
                  </button>

                  {restockSectionOpen && (
                    <div className="border-t border-amber-500/25 p-3.5 space-y-3 bg-slate-950/60">
                      <label className="inline-flex items-center gap-2 text-xs text-amber-100 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={restockShortage}
                          onChange={(e) => setRestockShortage(e.target.checked)}
                          className="rounded border-amber-500/50 bg-slate-900 text-emerald-500"
                        />
                        <span>
                          Add returned quantities back to Warehouse stock
                          (original Chalan quantities stay untouched)
                        </span>
                      </label>

                      <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                        {grnTargetSale.items.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-white truncate">
                                {item.product_name}
                              </p>
                              <p className="font-mono text-[10px] text-slate-400">
                                {item.sku} • Dispatched: {item.quantity}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <label
                                htmlFor={`ret-qty-${item.id}`}
                                className="text-[10px] text-slate-400"
                              >
                                Return Qty
                              </label>
                              <input
                                id={`ret-qty-${item.id}`}
                                type="number"
                                min={0}
                                max={item.quantity}
                                value={returnedQtyByItem[item.id] ?? "0"}
                                onChange={(e) => {
                                  const rawVal = e.target.value;
                                  const parsed = Math.max(
                                    0,
                                    Math.min(
                                      item.quantity,
                                      parseInt(rawVal, 10) || 0
                                    )
                                  );
                                  setReturnedQtyByItem((prev) => ({
                                    ...prev,
                                    [item.id]: String(parsed),
                                  }));
                                  if (parsed > 0) {
                                    setRestockShortage(true);
                                  }
                                }}
                                className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-center font-mono text-xs font-bold text-amber-300 outline-none focus:border-emerald-400"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  GRN Notes (Reason for Short Receive / Remarks)
                </label>
                <textarea
                  rows={2}
                  value={grnNotesInput}
                  onChange={(e) => setGrnNotesInput(e.target.value)}
                  placeholder="Optional remarks..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setGrnTargetSale(null)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={grnSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {grnSaving && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>Save GRN Reconciliation</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: MARK TOP SHEET ITEM RETURNED / CANCELLED                       */}
      {/* ===================================================================== */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">
                Mark Bill Returned / Cancel
              </h2>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400 mb-4">
              Cancelling{" "}
              <strong className="font-mono text-white">
                {cancelTarget.item.chalan_number ||
                  cancelTarget.item.invoice_number}
              </strong>{" "}
              from{" "}
              <strong className="font-mono text-emerald-300">
                {cancelTarget.sheet.top_sheet_number}
              </strong>{" "}
              will mark it as Returned and unlock it so it can be submitted on a
              future Top Sheet.
            </p>
            <form onSubmit={handleConfirmCancelItem} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Head Office Rejection / Return Reason
                </label>
                <input
                  type="text"
                  autoFocus
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g. Missing store manager seal / PO mismatch"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCancelTarget(null)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Keep Submitted
                </button>
                <button
                  type="submit"
                  disabled={cancellingItem}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {cancellingItem && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>Confirm Bill Returned</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* A4 PRINTABLE TOP SHEET MODAL */}
      <TopSheetPrintModal
        topSheet={printingTopSheet}
        businessSetting={businessSetting}
        onClose={() => setPrintingTopSheet(null)}
      />
    </AppShell>
  );
}

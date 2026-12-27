"use client";

import { FormEvent, useState } from "react";
import { AxiosError } from "axios";
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Loader2,
  Plus,
  Smartphone,
  Trash2,
  Truck,
  UserCheck,
  Wallet,
  WifiOff,
  X,
} from "lucide-react";

import api from "@/lib/api";
import { formatBDT } from "@/lib/format";
import {
  type LocalCustomer,
  type LocalVariant,
  queueOfflineSale,
} from "@/lib/offlineDb";
import type {
  BranchSummary,
  BusinessSetting,
  CashRegisterShift,
  CustomerOutletAPI,
  DeliveryStatus,
  FieldOrderAPI,
  PaymentMethod,
  ReceiptData,
  SaleCreatePayload,
  SaleResponse,
  SaleType,
  StaffDirectoryOption,
} from "@/types/pos";

export interface CheckoutCartLine {
  variant: LocalVariant;
  quantity: number;
  unitPrice: number;
  lineDiscount: number;
  vatAmount: number;
  lineTotal: number;
}

interface PaymentDraft {
  id: string;
  method: PaymentMethod;
  amount: string;
  reference_no: string;
}

const PAYMENT_METHODS: Array<{ value: PaymentMethod; label: string }> = [
  { value: "CASH", label: "Cash" },
  { value: "BANK_TRANSFER", label: "Bank Transfer" },
  { value: "BKASH", label: "bKash" },
  { value: "NAGAD", label: "Nagad" },
  { value: "CARD", label: "Card" },
  { value: "ROCKET", label: "Rocket" },
  { value: "DUE", label: "Customer Due" },
];

function needsReference(method: PaymentMethod): boolean {
  return (
    method === "BKASH" ||
    method === "NAGAD" ||
    method === "CARD" ||
    method === "ROCKET" ||
    method === "BANK_TRANSFER"
  );
}

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  branch: BranchSummary;
  activeShift: CashRegisterShift | null;
  customer: LocalCustomer | null;
  selectedOutlet: CustomerOutletAPI | null;
  linkedFieldOrder?: FieldOrderAPI | null;
  staffDirectory?: StaffDirectoryOption[];
  saleType: SaleType;
  items: CheckoutCartLine[];
  subtotal: number;
  orderDiscount: number;
  totalDiscount: number;
  vatTotal: number;
  grandTotal: number;
  cashierName: string;
  businessSetting: BusinessSetting | null;
  isOnline: boolean;
  onSaleCompleted: (receipt: ReceiptData, queuedOffline: boolean) => void;
}

export default function CheckoutModal({
  isOpen,
  onClose,
  branch,
  activeShift,
  customer,
  selectedOutlet,
  linkedFieldOrder = null,
  staffDirectory = [],
  saleType,
  items,
  subtotal,
  orderDiscount,
  totalDiscount,
  vatTotal,
  grandTotal,
  cashierName,
  businessSetting,
  isOnline,
  onSaleCompleted,
}: CheckoutModalProps) {
  const isB2BEligible = saleType === "WHOLESALE" || Boolean(customer);

  const [payments, setPayments] = useState<PaymentDraft[]>(() => [
    {
      id: "pay-1",
      method: saleType === "WHOLESALE" ? "BANK_TRANSFER" : "CASH",
      amount: grandTotal.toFixed(2),
      reference_no: "",
    },
  ]);

  // Order Linkup & 3-Staff Audit Trail
  const [poNumber, setPoNumber] = useState(linkedFieldOrder?.po_number || "");
  const [orderTakerId, setOrderTakerId] = useState(
    linkedFieldOrder?.order_taker || ""
  );
  const [packerId, setPackerId] = useState("");
  const [deliveryStaffId, setDeliveryStaffId] = useState("");

  // Collapsible B2B Delivery / Chalan Info
  const [deliveryOpen, setDeliveryOpen] = useState(
    saleType === "WHOLESALE" ||
      Boolean(selectedOutlet) ||
      Boolean(linkedFieldOrder)
  );
  const [deliveryStatus, setDeliveryStatus] = useState<DeliveryStatus>(
    saleType === "WHOLESALE" ? "PENDING" : "DELIVERED"
  );
  const [deliveryAddress, setDeliveryAddress] = useState(
    selectedOutlet?.address || linkedFieldOrder?.outlet_address || ""
  );
  const [deliveredBy, setDeliveredBy] = useState("");
  const [vehicleNo, setVehicleNo] = useState("");

  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const nonDuePaidNow = payments.reduce((acc, p) => {
    if (p.method === "DUE") return acc;
    const val = Number(p.amount);
    return acc + (Number.isFinite(val) && val > 0 ? val : 0);
  }, 0);

  const dueBalance = Math.max(0, grandTotal - nonDuePaidNow);
  const changeDue = Math.max(0, nonDuePaidNow - grandTotal);

  function updatePayment(id: string, patch: Partial<PaymentDraft>) {
    setPayments((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  }

  function addSplitPayment() {
    setPayments((prev) => [
      ...prev,
      {
        id: `pay-${Date.now()}`,
        method: "BKASH",
        amount: dueBalance > 0 ? dueBalance.toFixed(2) : "",
        reference_no: "",
      },
    ]);
  }

  function removePayment(id: string) {
    setPayments((prev) =>
      prev.length > 1 ? prev.filter((p) => p.id !== id) : prev
    );
  }

  function applyQuickCash(amount: number) {
    setPayments((prev) => {
      const cashIdx = prev.findIndex((p) => p.method === "CASH");
      if (cashIdx >= 0) {
        return prev.map((p, idx) =>
          idx === cashIdx ? { ...p, amount: amount.toFixed(2) } : p
        );
      }
      return [
        ...prev,
        {
          id: `pay-${Date.now()}`,
          method: "CASH",
          amount: amount.toFixed(2),
          reference_no: "",
        },
      ];
    });
  }

  function applyFullDue() {
    setPayments([
      {
        id: `pay-${Date.now()}`,
        method: "DUE",
        amount: grandTotal.toFixed(2),
        reference_no: "",
      },
    ]);
  }

  function lookupStaffName(id: string): string | null {
    if (!id) return null;
    const found = staffDirectory.find((s) => s.id === id);
    return found ? found.name : null;
  }

  function buildReceipt(
    clientSaleUuid: string,
    invoiceNumber: string,
    chalanNumber: string | null,
    isOffline: boolean,
    soldAt: string,
    parsedPayments: Array<{
      method: PaymentMethod;
      amount: number;
      reference_no: string;
    }>,
    serverSale?: SaleResponse
  ): ReceiptData {
    const resolvedOrderTakerName =
      serverSale?.order_taker_name ??
      lookupStaffName(orderTakerId) ??
      linkedFieldOrder?.order_taker_name ??
      null;
    const resolvedPackerName =
      serverSale?.packer_name ?? lookupStaffName(packerId);
    const resolvedDeliveryStaffName =
      serverSale?.delivery_staff_name ?? lookupStaffName(deliveryStaffId);

    return {
      invoice_number: invoiceNumber,
      chalan_number: chalanNumber,
      field_order_number:
        serverSale?.field_order_number ??
        linkedFieldOrder?.order_number ??
        null,
      po_number: serverSale?.po_number ?? poNumber.trim(),
      order_taker_name: resolvedOrderTakerName,
      packer_name: resolvedPackerName,
      delivery_staff_name: resolvedDeliveryStaffName,
      is_offline: isOffline,
      client_sale_uuid: clientSaleUuid,
      sold_at: soldAt,
      branch_name: branch.name,
      branch_code: branch.code,
      cashier_name: cashierName,
      customer_name: customer?.name || "Walk-in Customer",
      customer_phone: customer?.phone || "",
      outlet_name:
        selectedOutlet?.name || linkedFieldOrder?.outlet_name || null,
      delivery_status: deliveryStatus,
      delivery_address:
        deliveryAddress.trim() ||
        selectedOutlet?.address ||
        linkedFieldOrder?.outlet_address ||
        "",
      delivered_by:
        deliveredBy.trim() || resolvedDeliveryStaffName || "",
      vehicle_no: vehicleNo.trim(),
      sale_type: saleType,
      items: items.map((line) => ({
        sku: line.variant.sku,
        product_name: line.variant.product_name,
        variant_label: [
          line.variant.size,
          line.variant.color,
          line.variant.pack_size,
        ]
          .filter(Boolean)
          .join(" / "),
        quantity: line.quantity,
        unit_price: line.unitPrice,
        discount_amount: line.lineDiscount,
        vat_amount: line.vatAmount,
        line_total: line.lineTotal,
      })),
      subtotal,
      discount_amount: totalDiscount,
      vat_amount: vatTotal,
      total_amount: grandTotal,
      payments: parsedPayments,
      paid_amount: nonDuePaidNow,
      due_amount: dueBalance,
      change_amount: changeDue,
      store_name: businessSetting?.company_name || "CottonKing",
      receipt_header: businessSetting?.receipt_header || "",
      receipt_footer:
        businessSetting?.receipt_footer ||
        "Thank you for partnering with CottonKing!",
      tax_registration_no: businessSetting?.tax_registration_no || "",
    };
  }

  async function handleConfirmCheckout(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const validPayments = payments
      .map((p) => ({
        method: p.method,
        amount: Number(p.amount),
        reference_no: p.reference_no.trim(),
      }))
      .filter((p) => Number.isFinite(p.amount) && p.amount > 0);

    // For non-B2B walk-in (no customer), require full payment
    if (!customer && dueBalance > 0.009) {
      setError(
        `Short by ${formatBDT(dueBalance)}. Select a B2B/registered customer to leave a due balance, or pay in full.`
      );
      return;
    }

    if (validPayments.length === 0 && !customer) {
      setError("Enter at least one valid payment amount.");
      return;
    }

    const clientSaleUuid = crypto.randomUUID();
    const soldAtIso = new Date().toISOString();

    // Ensure DUE line is recorded if client is paying partial / zero upfront
    const apiPayments = [...validPayments];
    const explicitDue = apiPayments
      .filter((p) => p.method === "DUE")
      .reduce((acc, p) => acc + p.amount, 0);
    if (customer && dueBalance > 0.009 && explicitDue < dueBalance - 0.009) {
      apiPayments.push({
        method: "DUE",
        amount: Math.max(0, dueBalance - explicitDue),
        reference_no: "",
      });
    }

    const payload: SaleCreatePayload = {
      client_sale_uuid: clientSaleUuid,
      branch: branch.id,
      shift: activeShift?.id ?? null,
      customer: customer?.id ?? null,
      outlet: selectedOutlet?.id ?? null,
      field_order: linkedFieldOrder?.id ?? null,
      po_number: poNumber.trim(),
      order_taker: orderTakerId || null,
      packer: packerId || null,
      delivery_staff: deliveryStaffId || null,
      sale_type: saleType,
      discount_amount: orderDiscount.toFixed(2),
      status: "COMPLETED",
      delivery_status: deliveryStatus,
      delivery_address:
        deliveryAddress.trim() ||
        selectedOutlet?.address ||
        linkedFieldOrder?.outlet_address ||
        "",
      delivered_by:
        deliveredBy.trim() || lookupStaffName(deliveryStaffId) || "",
      vehicle_no: vehicleNo.trim(),
      is_offline_synced: !isOnline,
      sold_at: soldAtIso,
      notes: notes.trim(),
      items: items.map((line) => ({
        variant: line.variant.id,
        quantity: line.quantity,
        unit_price: line.unitPrice.toFixed(2),
        discount_amount: line.lineDiscount.toFixed(2),
        vat_amount: line.vatAmount.toFixed(2),
      })),
      payments: apiPayments.map((p) => ({
        method: p.method,
        amount: p.amount.toFixed(2),
        reference_no: p.reference_no,
      })),
    };

    setSubmitting(true);

    if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      try {
        await queueOfflineSale(payload);
        const offlineRef = `OFF-${clientSaleUuid.slice(0, 8).toUpperCase()}`;
        const receipt = buildReceipt(
          clientSaleUuid,
          offlineRef,
          `CH-OFF-${clientSaleUuid.slice(0, 6).toUpperCase()}`,
          true,
          soldAtIso,
          apiPayments
        );
        onSaleCompleted(receipt, true);
      } catch {
        setError("Failed to save offline sale to IndexedDB.");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    try {
      const { data } = await api.post<SaleResponse>(
        "/transactions/sales/",
        payload
      );
      const receipt = buildReceipt(
        clientSaleUuid,
        data.invoice_number,
        data.chalan_number,
        false,
        data.sold_at || soldAtIso,
        apiPayments,
        data
      );
      onSaleCompleted(receipt, false);
    } catch (err) {
      const axiosErr = err as AxiosError<{ detail?: string }>;
      if (!axiosErr.response) {
        try {
          await queueOfflineSale(payload);
          const offlineRef = `OFF-${clientSaleUuid.slice(0, 8).toUpperCase()}`;
          const receipt = buildReceipt(
            clientSaleUuid,
            offlineRef,
            `CH-OFF-${clientSaleUuid.slice(0, 6).toUpperCase()}`,
            true,
            soldAtIso,
            apiPayments
          );
          onSaleCompleted(receipt, true);
          return;
        } catch {
          setError("Network error and failed to queue offline sale.");
          return;
        }
      }

      setError(
        axiosErr.response.data?.detail ||
          "Checkout rejected by server. Verify stock availability and payment details."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl border border-slate-700/90 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-white">
              {saleType === "WHOLESALE"
                ? "B2B Wholesale Checkout & Chalan"
                : "Split Payment Checkout"}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {items.length} line item{items.length !== 1 ? "s" : ""} &bull;{" "}
              {customer ? customer.name : "Walk-in"}
              {selectedOutlet ? ` → ${selectedOutlet.name}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={handleConfirmCheckout}
          className="flex-1 overflow-y-auto p-6 space-y-5"
        >
          {!isOnline && (
            <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              <WifiOff className="h-4 w-4 text-amber-400 shrink-0" />
              <span>
                Offline mode: Invoice &amp; Chalan will be queued in IndexedDB
                and auto-synced online.
              </span>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Paid Now vs Due Balance Summary */}
          <div className="grid grid-cols-3 gap-3 rounded-2xl border border-slate-800 bg-slate-950/80 p-4">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                Grand Total
              </p>
              <p className="mt-1 font-mono text-xl font-bold text-white">
                {formatBDT(grandTotal)}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                Paid Now
              </p>
              <p className="mt-1 font-mono text-xl font-bold text-emerald-400">
                {formatBDT(nonDuePaidNow)}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                {dueBalance > 0 ? "Due Balance" : "Change Due"}
              </p>
              <p
                className={`mt-1 font-mono text-xl font-bold ${
                  dueBalance > 0 ? "text-amber-400" : "text-sky-400"
                }`}
              >
                {formatBDT(dueBalance > 0 ? dueBalance : changeDue)}
              </p>
            </div>
          </div>

          {/* Quick Cash & B2B Full Due Buttons */}
          <div>
            <p className="text-xs font-medium text-slate-400 mb-2">
              Quick Tenders
            </p>
            <div
              className={`grid gap-2 ${
                isB2BEligible ? "grid-cols-5" : "grid-cols-4"
              }`}
            >
              {[500, 1000, 2000].map((denom) => (
                <button
                  key={denom}
                  type="button"
                  onClick={() => applyQuickCash(denom)}
                  className="rounded-xl border border-slate-700/80 bg-slate-950/70 py-2 font-mono text-xs font-semibold text-slate-200 hover:border-emerald-500/50 hover:bg-emerald-500/10 hover:text-emerald-300 transition cursor-pointer"
                >
                  &#2547;{denom}
                </button>
              ))}
              <button
                type="button"
                onClick={() => applyQuickCash(grandTotal)}
                className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 transition cursor-pointer"
              >
                Exact
              </button>
              {isB2BEligible && (
                <button
                  type="button"
                  onClick={applyFullDue}
                  className="rounded-xl border border-amber-500/40 bg-amber-500/15 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 transition cursor-pointer"
                >
                  Full Due
                </button>
              )}
            </div>
          </div>

          {/* Split Payment Lines */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Payment Breakdown
              </p>
              <button
                type="button"
                onClick={addSplitPayment}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-slate-800 transition cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Split Method</span>
              </button>
            </div>

            {payments.map((payment) => (
              <div
                key={payment.id}
                className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2.5"
              >
                <div className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-5">
                    <select
                      value={payment.method}
                      onChange={(e) =>
                        updatePayment(payment.id, {
                          method: e.target.value as PaymentMethod,
                        })
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-emerald-400"
                    >
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-6 relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400">
                      &#2547;
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={payment.amount}
                      onChange={(e) =>
                        updatePayment(payment.id, { amount: e.target.value })
                      }
                      placeholder="0.00"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-7 pr-3 py-2 font-mono text-sm font-semibold text-white outline-none focus:border-emerald-400"
                    />
                  </div>

                  <div className="col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => removePayment(payment.id)}
                      disabled={payments.length === 1}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {needsReference(payment.method) && (
                  <div className="relative">
                    <Smartphone className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
                    <input
                      type="text"
                      value={payment.reference_no}
                      onChange={(e) =>
                        updatePayment(payment.id, {
                          reference_no: e.target.value,
                        })
                      }
                      placeholder={`${payment.method} Transaction / Reference No (optional)`}
                      className="w-full rounded-lg border border-slate-800 bg-slate-900/90 pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-emerald-400"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Order Linkup & 3-Staff Audit Trail */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300">
                <UserCheck className="h-4 w-4" />
                <span>Order Reference &amp; 3-Staff Audit Trail</span>
              </span>
              {linkedFieldOrder && (
                <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                  Order: {linkedFieldOrder.order_number}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Client PO Number
                </label>
                <input
                  type="text"
                  value={poNumber}
                  onChange={(e) => setPoNumber(e.target.value)}
                  placeholder="e.g. PO-SHW-1042"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Order Taker (Sales Rep)
                </label>
                <select
                  value={orderTakerId}
                  onChange={(e) => setOrderTakerId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                >
                  <option value="">Select Order Taker...</option>
                  {staffDirectory.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.role})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Packer / Mal Namano Staff
                </label>
                <select
                  value={packerId}
                  onChange={(e) => setPackerId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                >
                  <option value="">Select Packer...</option>
                  {staffDirectory.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.role})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Delivery Person
                </label>
                <select
                  value={deliveryStaffId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setDeliveryStaffId(nextId);
                    const picked = staffDirectory.find((s) => s.id === nextId);
                    if (picked && !deliveredBy.trim()) {
                      setDeliveredBy(picked.name);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                >
                  <option value="">Select Delivery Person...</option>
                  {staffDirectory.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.role})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Collapsible Delivery / Chalan Info */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
            <button
              type="button"
              onClick={() => setDeliveryOpen((prev) => !prev)}
              className="w-full flex items-center justify-between px-4 py-3 text-xs font-semibold text-slate-200 hover:bg-slate-900/80 transition cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Truck className="h-4 w-4 text-emerald-400" />
                <span>Delivery / Chalan Details (Optional)</span>
              </span>
              {deliveryOpen ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </button>

            {deliveryOpen && (
              <div className="border-t border-slate-800 p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Delivery Status
                    </label>
                    <select
                      value={deliveryStatus}
                      onChange={(e) =>
                        setDeliveryStatus(e.target.value as DeliveryStatus)
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                    >
                      <option value="PENDING">Pending</option>
                      <option value="DISPATCHED">Dispatched</option>
                      <option value="DELIVERED">Delivered</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Delivered By
                    </label>
                    <input
                      type="text"
                      value={deliveredBy}
                      onChange={(e) => setDeliveredBy(e.target.value)}
                      placeholder="Driver / Staff name"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Vehicle No
                    </label>
                    <input
                      type="text"
                      value={vehicleNo}
                      onChange={(e) => setVehicleNo(e.target.value)}
                      placeholder="DM-TA-11-4520"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Delivery / Showroom Address
                  </label>
                  <input
                    type="text"
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="Auto-filled from selected outlet or enter address"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Order Notes */}
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              Invoice Notes (optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="PO reference, carton count, special instructions..."
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-emerald-400"
            />
          </div>

          {/* Footer Submit */}
          <div className="flex items-center justify-between border-t border-slate-800 pt-4">
            <div className="hidden sm:flex items-center gap-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Banknote className="h-3.5 w-3.5" /> Cash
              </span>
              <span className="inline-flex items-center gap-1">
                <Smartphone className="h-3.5 w-3.5" /> MFS
              </span>
              <span className="inline-flex items-center gap-1">
                <CreditCard className="h-3.5 w-3.5" /> Bank/Card
              </span>
              <span className="inline-flex items-center gap-1">
                <Wallet className="h-3.5 w-3.5" /> B2B Due
              </span>
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="rounded-xl border border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || (!customer && dueBalance > 0.009)}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 px-5 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-950/50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Processing...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {isOnline ? "Complete Sale & Print" : "Save Offline & Print"}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

"use client";

import { FormEvent, useState } from "react";
import { AxiosError } from "axios";
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  CreditCard,
  Loader2,
  Plus,
  Smartphone,
  Trash2,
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
  PaymentMethod,
  ReceiptData,
  SaleCreatePayload,
  SaleResponse,
  SaleType,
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
    method === "ROCKET"
  );
}

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  branch: BranchSummary;
  activeShift: CashRegisterShift | null;
  customer: LocalCustomer | null;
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
  const [payments, setPayments] = useState<PaymentDraft[]>(() => [
    {
      id: "pay-1",
      method: "CASH",
      amount: grandTotal.toFixed(2),
      reference_no: "",
    },
  ]);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const totalTendered = payments.reduce((acc, p) => {
    const val = Number(p.amount);
    return acc + (Number.isFinite(val) && val > 0 ? val : 0);
  }, 0);

  const dueMethodTotal = payments.reduce((acc, p) => {
    if (p.method !== "DUE") return acc;
    const val = Number(p.amount);
    return acc + (Number.isFinite(val) && val > 0 ? val : 0);
  }, 0);

  const nonDuePaid = totalTendered - dueMethodTotal;
  const remaining = Math.max(0, grandTotal - totalTendered);
  const changeDue = Math.max(0, nonDuePaid - Math.max(0, grandTotal - dueMethodTotal));

  function updatePayment(id: string, patch: Partial<PaymentDraft>) {
    setPayments((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  }

  function addSplitPayment() {
    const rem = Math.max(0, grandTotal - totalTendered);
    setPayments((prev) => [
      ...prev,
      {
        id: `pay-${Date.now()}`,
        method: "BKASH",
        amount: rem > 0 ? rem.toFixed(2) : "",
        reference_no: "",
      },
    ]);
  }

  function removePayment(id: string) {
    setPayments((prev) => (prev.length > 1 ? prev.filter((p) => p.id !== id) : prev));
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

  function buildReceipt(
    clientSaleUuid: string,
    invoiceNumber: string,
    isOffline: boolean,
    soldAt: string,
    parsedPayments: Array<{ method: PaymentMethod; amount: number; reference_no: string }>
  ): ReceiptData {
    return {
      invoice_number: invoiceNumber,
      is_offline: isOffline,
      client_sale_uuid: clientSaleUuid,
      sold_at: soldAt,
      branch_name: branch.name,
      branch_code: branch.code,
      cashier_name: cashierName,
      customer_name: customer?.name || "Walk-in Customer",
      customer_phone: customer?.phone || "",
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
      paid_amount: nonDuePaid,
      change_amount: changeDue,
      store_name: businessSetting?.company_name || "CottonKing",
      receipt_header: businessSetting?.receipt_header || "",
      receipt_footer:
        businessSetting?.receipt_footer || "Thank you for shopping at CottonKing!",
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

    if (validPayments.length === 0) {
      setError("Enter at least one valid payment amount.");
      return;
    }

    if (totalTendered + 0.009 < grandTotal) {
      setError(
        `Tendered amount is short by ${formatBDT(remaining)}. Add a split payment or select Customer Due.`
      );
      return;
    }

    if (dueMethodTotal > 0 && !customer) {
      setError("Please select a registered customer to record a DUE balance.");
      return;
    }

    const clientSaleUuid = crypto.randomUUID();
    const soldAtIso = new Date().toISOString();

    const payload: SaleCreatePayload = {
      client_sale_uuid: clientSaleUuid,
      branch: branch.id,
      shift: activeShift?.id ?? null,
      customer: customer?.id ?? null,
      sale_type: saleType,
      discount_amount: orderDiscount.toFixed(2),
      status: "COMPLETED",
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
      payments: validPayments.map((p) => ({
        method: p.method,
        amount: p.amount.toFixed(2),
        reference_no: p.reference_no,
      })),
    };

    setSubmitting(true);

    // Offline path: queue directly in IndexedDB
    if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      try {
        await queueOfflineSale(payload);
        const offlineRef = `OFF-${clientSaleUuid.slice(0, 8).toUpperCase()}`;
        const receipt = buildReceipt(
          clientSaleUuid,
          offlineRef,
          true,
          soldAtIso,
          validPayments
        );
        onSaleCompleted(receipt, true);
      } catch {
        setError("Failed to save offline sale to IndexedDB.");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Online path: POST /transactions/sales/, falling back to Dexie if network drops
    try {
      const { data } = await api.post<SaleResponse>(
        "/transactions/sales/",
        payload
      );
      const receipt = buildReceipt(
        clientSaleUuid,
        data.invoice_number,
        false,
        data.sold_at || soldAtIso,
        validPayments
      );
      onSaleCompleted(receipt, false);
    } catch (err) {
      const axiosErr = err as AxiosError<{ detail?: string }>;
      // Network failure (no HTTP response) -> queue offline seamlessly
      if (!axiosErr.response) {
        try {
          await queueOfflineSale(payload);
          const offlineRef = `OFF-${clientSaleUuid.slice(0, 8).toUpperCase()}`;
          const receipt = buildReceipt(
            clientSaleUuid,
            offlineRef,
            true,
            soldAtIso,
            validPayments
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
              Split Payment Checkout
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {items.length} line item{items.length !== 1 ? "s" : ""} &bull;{" "}
              {branch.code} &bull; {saleType}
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
          {/* Offline Notice */}
          {!isOnline && (
            <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              <WifiOff className="h-4 w-4 text-amber-400 shrink-0" />
              <span>
                You are offline. Completing checkout will save the invoice in
                IndexedDB and auto-sync when connectivity returns.
              </span>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Payable Summary Banner */}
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
                Tendered
              </p>
              <p className="mt-1 font-mono text-xl font-bold text-emerald-400">
                {formatBDT(totalTendered)}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                {remaining > 0 ? "Remaining" : "Change Due"}
              </p>
              <p
                className={`mt-1 font-mono text-xl font-bold ${
                  remaining > 0 ? "text-amber-400" : "text-sky-400"
                }`}
              >
                {formatBDT(remaining > 0 ? remaining : changeDue)}
              </p>
            </div>
          </div>

          {/* Quick Cash Denominations */}
          <div>
            <p className="text-xs font-medium text-slate-400 mb-2">
              Quick Cash Tenders
            </p>
            <div className="grid grid-cols-4 gap-2">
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
                  <div className="col-span-5 relative">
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
                      required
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
                      placeholder={`${payment.method} Transaction ID / Last 4 digits (optional)`}
                      className="w-full rounded-lg border border-slate-800 bg-slate-900/90 pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-emerald-400"
                    />
                  </div>
                )}
              </div>
            ))}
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
              placeholder="Gift pack, exchange note, etc."
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-emerald-400"
            />
          </div>

          {/* Payment method icon strip */}
          <div className="flex items-center justify-between border-t border-slate-800 pt-4">
            <div className="hidden sm:flex items-center gap-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Banknote className="h-3.5 w-3.5" /> Cash
              </span>
              <span className="inline-flex items-center gap-1">
                <Smartphone className="h-3.5 w-3.5" /> MFS
              </span>
              <span className="inline-flex items-center gap-1">
                <CreditCard className="h-3.5 w-3.5" /> Card
              </span>
              <span className="inline-flex items-center gap-1">
                <Wallet className="h-3.5 w-3.5" /> Due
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
                disabled={submitting || remaining > 0.009}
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

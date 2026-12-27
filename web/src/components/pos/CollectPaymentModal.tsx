"use client";

import { FormEvent, useEffect, useState } from "react";
import { AlertCircle, Banknote, Loader2, X } from "lucide-react";

import api, { extractApiError } from "@/lib/api";
import { formatBDT } from "@/lib/format";
import type {
  CustomerPaymentAPI,
  CustomerPaymentMethod,
  PaginatedResponse,
  SaleResponse,
} from "@/types/pos";

const COLLECTION_METHODS: Array<{ value: CustomerPaymentMethod; label: string }> = [
  { value: "CASH", label: "Cash" },
  { value: "BANK_TRANSFER", label: "Bank Transfer (BEFTN/NPSB)" },
  { value: "CHEQUE", label: "Cheque" },
  { value: "BKASH", label: "bKash" },
  { value: "NAGAD", label: "Nagad" },
  { value: "CARD", label: "Card" },
];

interface CollectPaymentModalProps {
  customerId: string;
  customerName: string;
  currentDue: number;
  preselectedSaleId?: string | null;
  preselectedAmount?: number;
  onClose: () => void;
  onSuccess: (payment: CustomerPaymentAPI) => void;
}

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
}

export default function CollectPaymentModal({
  customerId,
  customerName,
  currentDue,
  preselectedSaleId = null,
  preselectedAmount,
  onClose,
  onSuccess,
}: CollectPaymentModalProps) {
  const [unpaidSales, setUnpaidSales] = useState<SaleResponse[]>([]);
  const [saleId, setSaleId] = useState<string>(preselectedSaleId || "");
  const [amount, setAmount] = useState<string>(
    (preselectedAmount ?? (currentDue > 0 ? currentDue : 0)).toFixed(2)
  );
  const [method, setMethod] = useState<CustomerPaymentMethod>("BANK_TRANSFER");
  const [referenceNo, setReferenceNo] = useState("");
  const [paymentDate, setPaymentDate] = useState(getTodayIso);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .get<PaginatedResponse<SaleResponse>>("/transactions/sales/", {
        params: { customer: customerId, status: "COMPLETED" },
      })
      .then(({ data }) => {
        if (!active) return;
        const withDue = (data.results || []).filter(
          (s) => Number(s.due_amount) > 0 || s.id === preselectedSaleId
        );
        setUnpaidSales(withDue);
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      active = false;
    };
  }, [customerId, preselectedSaleId]);

  function handleSaleSelect(selectedId: string) {
    setSaleId(selectedId);
    const found = unpaidSales.find((s) => s.id === selectedId);
    if (found && Number(found.due_amount) > 0) {
      setAmount(Number(found.due_amount).toFixed(2));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError("Enter a valid payment amount greater than 0.");
      return;
    }

    setSaving(true);
    try {
      const { data } = await api.post<CustomerPaymentAPI>(
        "/transactions/customer-payments/",
        {
          customer: customerId,
          sale: saleId || null,
          amount: amt.toFixed(2),
          method,
          reference_no: referenceNo.trim(),
          payment_date: paymentDate,
          notes: notes.trim(),
        }
      );
      onSuccess(data);
    } catch (err) {
      setError(extractApiError(err, "Failed to record customer payment."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-white">
              Collect B2B / Due Payment
            </h2>
            <p className="text-xs text-emerald-300 mt-0.5">
              {customerName} &bull; Total Due: {formatBDT(currentDue)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Apply to Invoice (Optional)
            </label>
            <select
              value={saleId}
              onChange={(e) => handleSaleSelect(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
            >
              <option value="">General Account Payment (All Dues)</option>
              {unpaidSales.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.invoice_number}
                  {s.outlet_name ? ` (${s.outlet_name})` : ""} — Due{" "}
                  {formatBDT(s.due_amount)}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Amount Collected (&#2547;) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm font-bold text-emerald-300 outline-none focus:border-emerald-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Payment Date *
              </label>
              <input
                type="date"
                required
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Payment Method *
              </label>
              <select
                value={method}
                onChange={(e) =>
                  setMethod(e.target.value as CustomerPaymentMethod)
                }
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
              >
                {COLLECTION_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Reference / Cheque #
              </label>
              <input
                type="text"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                placeholder="BEFTN / TrxID / Chq#"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Notes
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Monthly settlement, partial installment..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Banknote className="h-3.5 w-3.5" />
              )}
              <span>Record Payment</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

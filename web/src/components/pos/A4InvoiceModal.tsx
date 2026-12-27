"use client";

import { Printer, X } from "lucide-react";

import Code128Svg from "@/components/pos/Code128Svg";
import { formatBDT } from "@/lib/format";
import type { ReceiptData } from "@/types/pos";

interface A4InvoiceModalProps {
  receipt: ReceiptData | null;
  onClose: () => void;
}

export default function A4InvoiceModal({
  receipt,
  onClose,
}: A4InvoiceModalProps) {
  if (!receipt) return null;

  const dueAmount =
    receipt.due_amount !== undefined
      ? receipt.due_amount
      : Math.max(0, receipt.total_amount - receipt.paid_amount);

  const formattedDate = new Date(receipt.sold_at).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-4xl rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        {/* Modal Chrome (not printed) */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-white">
              A4 Tax / Wholesale Invoice
            </h2>
            <p className="text-[11px] text-slate-400">
              {receipt.invoice_number}
              {receipt.chalan_number ? ` • Chalan ${receipt.chalan_number}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print A4 Invoice</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet */}
        <div className="flex-1 overflow-y-auto bg-slate-950/70 p-4 sm:p-6 flex justify-center">
          <div
            id="a4-document-print-area"
            className="w-full max-w-[794px] bg-white text-slate-950 p-8 sm:p-10 rounded-sm shadow-xl text-xs leading-relaxed"
          >
            {/* Header */}
            <div className="flex justify-between items-start border-b-2 border-slate-900 pb-5 mb-6">
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight uppercase text-slate-950">
                  {receipt.store_name}
                </h1>
                {receipt.receipt_header && (
                  <p className="text-xs text-slate-600 mt-0.5">
                    {receipt.receipt_header}
                  </p>
                )}
                <p className="text-xs text-slate-700 mt-1 font-medium">
                  Dispatch Hub: {receipt.branch_name} ({receipt.branch_code})
                </p>
                {receipt.tax_registration_no && (
                  <p className="text-xs font-mono text-slate-700 mt-0.5">
                    BIN / TIN: {receipt.tax_registration_no}
                  </p>
                )}
              </div>

              <div className="text-right flex flex-col items-end">
                <div className="inline-block border-2 border-slate-900 px-3 py-1 text-sm font-extrabold uppercase tracking-widest">
                  {receipt.sale_type === "WHOLESALE"
                    ? "B2B TAX INVOICE"
                    : "TAX INVOICE"}
                </div>
                {(receipt.chalan_number || receipt.invoice_number) && (
                  <div className="mt-2">
                    <Code128Svg
                      value={receipt.chalan_number || receipt.invoice_number}
                      height={36}
                      className="w-44 h-10"
                    />
                  </div>
                )}
                <div className="mt-1.5 space-y-0.5 font-mono text-xs">
                  <div>
                    <span className="text-slate-600">Invoice #: </span>
                    <strong>{receipt.invoice_number}</strong>
                  </div>
                  {receipt.chalan_number && (
                    <div>
                      <span className="text-slate-600">Chalan #: </span>
                      <strong>{receipt.chalan_number}</strong>
                    </div>
                  )}
                  {receipt.field_order_number && (
                    <div>
                      <span className="text-slate-600">Order #: </span>
                      <strong>{receipt.field_order_number}</strong>
                    </div>
                  )}
                  {receipt.po_number && (
                    <div>
                      <span className="text-slate-600">PO #: </span>
                      <strong>{receipt.po_number}</strong>
                    </div>
                  )}
                  <div>
                    <span className="text-slate-600">Date: </span>
                    <span>{formattedDate}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Bill To & Delivery Info */}
            <div className="grid grid-cols-2 gap-6 mb-6">
              <div className="border border-slate-300 rounded p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Bill To (Client)
                </p>
                <p className="text-sm font-bold text-slate-950">
                  {receipt.customer_name}
                </p>
                {receipt.customer_phone && (
                  <p className="font-mono text-xs text-slate-700 mt-0.5">
                    Phone: {receipt.customer_phone}
                  </p>
                )}
                {receipt.outlet_name && (
                  <p className="text-xs font-semibold text-slate-800 mt-1">
                    Showroom / Outlet: {receipt.outlet_name}
                  </p>
                )}
              </div>

              <div className="border border-slate-300 rounded p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Delivery &amp; Dispatch Details
                </p>
                <p className="text-xs text-slate-800">
                  <span className="font-semibold">Address: </span>
                  {receipt.delivery_address || "Counter Pickup"}
                </p>
                <p className="text-xs text-slate-700 mt-1">
                  <span className="font-semibold">Status: </span>
                  {receipt.delivery_status || "DELIVERED"}
                </p>
                <p className="text-xs text-slate-700 mt-0.5">
                  <span className="font-semibold">Order Taker: </span>
                  {receipt.order_taker_name || "—"} &bull;{" "}
                  <span className="font-semibold">Packer: </span>
                  {receipt.packer_name || "—"}
                </p>
                {(receipt.delivery_staff_name ||
                  receipt.delivered_by ||
                  receipt.vehicle_no) && (
                  <p className="text-xs text-slate-700 mt-0.5">
                    {receipt.delivery_staff_name || receipt.delivered_by
                      ? `Delivery: ${
                          receipt.delivery_staff_name || receipt.delivered_by
                        }`
                      : ""}
                    {(receipt.delivery_staff_name || receipt.delivered_by) &&
                    receipt.vehicle_no
                      ? " • "
                      : ""}
                    {receipt.vehicle_no ? `Vehicle: ${receipt.vehicle_no}` : ""}
                  </p>
                )}
              </div>
            </div>

            {/* Itemized Table */}
            <table className="w-full border-collapse border border-slate-900 mb-6 text-xs">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-900 text-[10px] uppercase tracking-wider">
                  <th className="border-r border-slate-300 py-2 px-2 text-center w-8">
                    #
                  </th>
                  <th className="border-r border-slate-300 py-2 px-2.5 text-left">
                    SKU
                  </th>
                  <th className="border-r border-slate-300 py-2 px-2.5 text-left">
                    Product &amp; Variant
                  </th>
                  <th className="border-r border-slate-300 py-2 px-2 text-right">
                    Qty
                  </th>
                  <th className="border-r border-slate-300 py-2 px-2 text-right">
                    Unit Price
                  </th>
                  <th className="border-r border-slate-300 py-2 px-2 text-right">
                    VAT
                  </th>
                  <th className="py-2 px-2.5 text-right">Line Total</th>
                </tr>
              </thead>
              <tbody>
                {receipt.items.map((item, idx) => (
                  <tr
                    key={`${item.sku}-${idx}`}
                    className="border-b border-slate-300"
                  >
                    <td className="border-r border-slate-300 py-2 px-2 text-center font-mono">
                      {idx + 1}
                    </td>
                    <td className="border-r border-slate-300 py-2 px-2.5 font-mono font-semibold">
                      {item.sku}
                    </td>
                    <td className="border-r border-slate-300 py-2 px-2.5">
                      <div className="font-semibold">{item.product_name}</div>
                      {item.variant_label && (
                        <div className="text-[10px] text-slate-600">
                          {item.variant_label}
                        </div>
                      )}
                    </td>
                    <td className="border-r border-slate-300 py-2 px-2 text-right font-mono font-semibold">
                      {item.quantity}
                    </td>
                    <td className="border-r border-slate-300 py-2 px-2 text-right font-mono">
                      {formatBDT(item.unit_price)}
                    </td>
                    <td className="border-r border-slate-300 py-2 px-2 text-right font-mono">
                      {formatBDT(item.vat_amount)}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono font-bold">
                      {formatBDT(item.line_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Totals & Payment Summary */}
            <div className="grid grid-cols-2 gap-6 mb-10">
              <div className="border border-slate-300 rounded p-3.5 text-xs">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Payment Breakdown
                </p>
                {receipt.payments.length === 0 ? (
                  <p className="text-slate-600">Credit / Due Invoice (Payable on terms)</p>
                ) : (
                  <div className="space-y-1">
                    {receipt.payments.map((p, idx) => (
                      <div key={`${p.method}-${idx}`} className="flex justify-between">
                        <span>
                          {p.method}
                          {p.reference_no ? ` (${p.reference_no})` : ""}
                        </span>
                        <span className="font-mono font-semibold">
                          {formatBDT(p.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <p className="mt-3 text-[10px] text-slate-600">
                  Prepared by: {receipt.cashier_name}
                </p>
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Subtotal</span>
                  <span className="font-mono">{formatBDT(receipt.subtotal)}</span>
                </div>
                {receipt.discount_amount > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">Discount</span>
                    <span className="font-mono">
                      -{formatBDT(receipt.discount_amount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-600">VAT</span>
                  <span className="font-mono">{formatBDT(receipt.vat_amount)}</span>
                </div>
                <div className="flex justify-between border-t-2 border-slate-900 pt-1.5 text-sm font-extrabold">
                  <span>Grand Total</span>
                  <span className="font-mono">
                    {formatBDT(receipt.total_amount)}
                  </span>
                </div>
                <div className="flex justify-between pt-1">
                  <span className="text-slate-700 font-semibold">Paid Amount</span>
                  <span className="font-mono font-semibold">
                    {formatBDT(receipt.paid_amount)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-dashed border-slate-400 pt-1 text-sm font-bold">
                  <span>Due Balance</span>
                  <span className="font-mono">{formatBDT(dueAmount)}</span>
                </div>
              </div>
            </div>

            {/* Signature Lines */}
            <div className="grid grid-cols-2 gap-12 pt-10 mt-8">
              <div className="text-center">
                <div className="border-t border-slate-900 pt-1.5 text-xs font-semibold">
                  Customer / Receiver&apos;s Signature
                </div>
              </div>
              <div className="text-center">
                <div className="border-t border-slate-900 pt-1.5 text-xs font-semibold">
                  Authorized Signature ({receipt.store_name})
                </div>
              </div>
            </div>

            {receipt.receipt_footer && (
              <p className="mt-8 border-t border-slate-200 pt-3 text-center text-[11px] text-slate-600">
                {receipt.receipt_footer}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

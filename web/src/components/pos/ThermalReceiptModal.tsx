"use client";

import { FileText, Printer, PlusCircle, Truck, WifiOff, X } from "lucide-react";

import type { ReceiptData } from "@/types/pos";

interface ThermalReceiptModalProps {
  receipt: ReceiptData | null;
  onNewSale: () => void;
  closeLabel?: string;
  onSwitchToA4?: () => void;
  onSwitchToChalan?: () => void;
}

function fmt(val: number): string {
  return val.toFixed(2);
}

export default function ThermalReceiptModal({
  receipt,
  onNewSale,
  closeLabel = "New Sale",
  onSwitchToA4,
  onSwitchToChalan,
}: ThermalReceiptModalProps) {
  if (!receipt) return null;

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
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        {/* Modal Header (not printed) */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-white">
              80mm Thermal Receipt
            </h2>
            {receipt.is_offline && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                <WifiOff className="h-3 w-3" />
                Offline Queued
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onNewSale}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Printable 80mm Monochrome Thermal Paper Preview */}
        <div className="flex-1 overflow-y-auto bg-slate-950/70 p-4 flex justify-center">
          <div
            id="thermal-receipt-print-area"
            className="w-full max-w-[302px] bg-white text-black font-mono text-[11px] leading-[1.4] p-4 rounded-sm shadow-lg"
          >
            {/* Store Header */}
            <div className="text-center border-b border-dashed border-black pb-2 mb-2">
              <div className="text-base font-bold tracking-wider uppercase">
                {receipt.store_name}
              </div>
              {receipt.receipt_header && (
                <div className="text-[10px] mt-0.5">
                  {receipt.receipt_header}
                </div>
              )}
              <div className="text-[10px] font-semibold mt-0.5">
                {receipt.branch_name} ({receipt.branch_code})
              </div>
              {receipt.tax_registration_no && (
                <div className="text-[10px]">
                  BIN/TIN: {receipt.tax_registration_no}
                </div>
              )}
            </div>

            {/* Metadata */}
            <div className="border-b border-dashed border-black pb-2 mb-2 space-y-0.5 text-[10px]">
              <div className="flex justify-between">
                <span>{receipt.is_offline ? "Offline Ref:" : "Invoice:"}</span>
                <span className="font-bold">{receipt.invoice_number}</span>
              </div>
              <div className="flex justify-between">
                <span>Date:</span>
                <span>{formattedDate}</span>
              </div>
              <div className="flex justify-between">
                <span>Cashier:</span>
                <span>{receipt.cashier_name}</span>
              </div>
              <div className="flex justify-between">
                <span>Customer:</span>
                <span>
                  {receipt.customer_name}
                  {receipt.customer_phone ? ` (${receipt.customer_phone})` : ""}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Type:</span>
                <span>{receipt.sale_type}</span>
              </div>
            </div>

            {/* Itemized Lines */}
            <div className="border-b border-dashed border-black pb-2 mb-2">
              <div className="flex justify-between font-bold text-[10px] border-b border-black pb-1 mb-1">
                <span>ITEM</span>
                <span>TOTAL (&#2547;)</span>
              </div>
              <div className="space-y-1.5">
                {receipt.items.map((item, idx) => (
                  <div key={`${item.sku}-${idx}`}>
                    <div className="font-semibold break-words">
                      {item.product_name}
                    </div>
                    {item.variant_label && (
                      <div className="text-[10px]">
                        [{item.variant_label}] {item.sku}
                      </div>
                    )}
                    <div className="flex justify-between text-[10px]">
                      <span>
                        {item.quantity} x {fmt(item.unit_price)}
                        {item.discount_amount > 0
                          ? ` (-${fmt(item.discount_amount)})`
                          : ""}
                      </span>
                      <span className="font-semibold">
                        {fmt(item.line_total)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Totals */}
            <div className="border-b border-dashed border-black pb-2 mb-2 space-y-0.5 text-[11px]">
              <div className="flex justify-between">
                <span>Subtotal:</span>
                <span>&#2547;{fmt(receipt.subtotal)}</span>
              </div>
              {receipt.discount_amount > 0 && (
                <div className="flex justify-between">
                  <span>Discount:</span>
                  <span>-&#2547;{fmt(receipt.discount_amount)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>VAT:</span>
                <span>&#2547;{fmt(receipt.vat_amount)}</span>
              </div>
              <div className="flex justify-between font-bold text-xs border-t border-black pt-1 mt-1">
                <span>GRAND TOTAL:</span>
                <span>&#2547;{fmt(receipt.total_amount)}</span>
              </div>
            </div>

            {/* Payment Breakdown */}
            <div className="border-b border-dashed border-black pb-2 mb-2 space-y-0.5 text-[10px]">
              <div className="font-bold uppercase">Payments</div>
              {receipt.payments.map((p, idx) => (
                <div key={`${p.method}-${idx}`} className="flex justify-between">
                  <span>
                    {p.method}
                    {p.reference_no ? ` (${p.reference_no})` : ""}
                  </span>
                  <span>&#2547;{fmt(p.amount)}</span>
                </div>
              ))}
              <div className="flex justify-between pt-0.5">
                <span>Paid:</span>
                <span>&#2547;{fmt(receipt.paid_amount)}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span>Change:</span>
                <span>&#2547;{fmt(receipt.change_amount)}</span>
              </div>
            </div>

            {/* Footer */}
            <div className="text-center text-[10px] space-y-1 pt-1">
              <div>{receipt.receipt_footer}</div>
              {receipt.is_offline && (
                <div className="font-bold">
                  * OFFLINE RECEIPT — PENDING SERVER SYNC *
                </div>
              )}
              <div className="text-[9px] pt-1">
                Powered by CottonKing POS
              </div>
            </div>
          </div>
        </div>

        {/* Modal Action Buttons (not printed) */}
        <div className="border-t border-slate-800 px-5 py-3.5 bg-slate-900 space-y-2">
          {(onSwitchToA4 || onSwitchToChalan) && (
            <div className="flex items-center gap-2">
              {onSwitchToA4 && (
                <button
                  type="button"
                  onClick={onSwitchToA4}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 px-3 py-2 text-[11px] font-semibold text-sky-300 transition cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>A4 Invoice</span>
                </button>
              )}
              {onSwitchToChalan && (
                <button
                  type="button"
                  onClick={onSwitchToChalan}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 px-3 py-2 text-[11px] font-semibold text-amber-300 transition cursor-pointer"
                >
                  <Truck className="h-3.5 w-3.5" />
                  <span>Delivery Chalan</span>
                </button>
              )}
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-4 py-2.5 text-xs font-semibold text-white transition cursor-pointer"
            >
              <Printer className="h-4 w-4 text-emerald-400" />
              <span>Print Receipt</span>
            </button>
            <button
              type="button"
              onClick={onNewSale}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-xs font-bold text-slate-950 transition cursor-pointer"
            >
              <PlusCircle className="h-4 w-4" />
              <span>{closeLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

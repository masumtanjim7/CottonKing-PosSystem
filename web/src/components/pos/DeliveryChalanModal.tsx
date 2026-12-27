"use client";

import { Printer, X } from "lucide-react";

import Code128Svg from "@/components/pos/Code128Svg";
import type { ReceiptData } from "@/types/pos";

interface DeliveryChalanModalProps {
  receipt: ReceiptData | null;
  onClose: () => void;
}

export default function DeliveryChalanModal({
  receipt,
  onClose,
}: DeliveryChalanModalProps) {
  if (!receipt) return null;

  const totalUnits = receipt.items.reduce((sum, item) => sum + item.quantity, 0);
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
        {/* Modal Chrome */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-white">
              A4 Delivery Chalan (Quantity Only)
            </h2>
            <p className="text-[11px] text-slate-400">
              {receipt.chalan_number || "Pending Chalan"} • Invoice{" "}
              {receipt.invoice_number}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print Chalan</span>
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

        {/* Printable A4 Chalan */}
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
                  Dispatched From: {receipt.branch_name} ({receipt.branch_code})
                </p>
                {receipt.tax_registration_no && (
                  <p className="text-xs font-mono text-slate-700 mt-0.5">
                    BIN / TIN: {receipt.tax_registration_no}
                  </p>
                )}
              </div>

              <div className="text-right flex flex-col items-end">
                <div className="inline-block border-2 border-slate-900 px-3 py-1 text-sm font-extrabold uppercase tracking-widest">
                  DELIVERY CHALAN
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
                    <span className="text-slate-600">Chalan #: </span>
                    <strong>{receipt.chalan_number || "N/A"}</strong>
                  </div>
                  <div>
                    <span className="text-slate-600">Invoice Ref: </span>
                    <strong>{receipt.invoice_number}</strong>
                  </div>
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

            {/* Destination & Carrier Details */}
            <div className="grid grid-cols-2 gap-6 mb-6">
              <div className="border border-slate-300 rounded p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Deliver To (Client &amp; Showroom)
                </p>
                <p className="text-sm font-bold text-slate-950">
                  {receipt.customer_name}
                </p>
                {receipt.outlet_name && (
                  <p className="text-xs font-bold text-slate-900 mt-0.5">
                    Outlet: {receipt.outlet_name}
                  </p>
                )}
                <p className="text-xs text-slate-700 mt-1">
                  {receipt.delivery_address || "Dhaka Showroom Delivery"}
                </p>
                {receipt.customer_phone && (
                  <p className="font-mono text-xs text-slate-700 mt-0.5">
                    Phone: {receipt.customer_phone}
                  </p>
                )}
              </div>

              <div className="border border-slate-300 rounded p-3.5 space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  3-Staff Audit Trail &amp; Transport
                </p>
                <p className="text-xs">
                  <span className="font-semibold">Order Taker: </span>
                  <span>{receipt.order_taker_name || "—"}</span>
                </p>
                <p className="text-xs">
                  <span className="font-semibold">Packer (Mal Namano): </span>
                  <span>{receipt.packer_name || "—"}</span>
                </p>
                <p className="text-xs">
                  <span className="font-semibold">Delivery Person: </span>
                  <span>
                    {receipt.delivery_staff_name ||
                      receipt.delivered_by ||
                      "_______________________"}
                  </span>
                </p>
                <p className="text-xs">
                  <span className="font-semibold">Vehicle No: </span>
                  <span className="font-mono">
                    {receipt.vehicle_no || "_______________________"}
                  </span>
                  <span className="ml-2 font-mono font-bold">
                    [{receipt.delivery_status || "PENDING"}]
                  </span>
                </p>
              </div>
            </div>

            {/* Quantity-Only Itemized Table (No Prices) */}
            <table className="w-full border-collapse border border-slate-900 mb-6 text-xs">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-900 text-[10px] uppercase tracking-wider">
                  <th className="border-r border-slate-300 py-2.5 px-2 text-center w-10">
                    SL
                  </th>
                  <th className="border-r border-slate-300 py-2.5 px-3 text-left w-40">
                    SKU
                  </th>
                  <th className="border-r border-slate-300 py-2.5 px-3 text-left">
                    Item Description (Size / Color / Pack)
                  </th>
                  <th className="border-r border-slate-300 py-2.5 px-3 text-right w-24">
                    Quantity
                  </th>
                  <th className="py-2.5 px-3 text-center w-28">Remarks</th>
                </tr>
              </thead>
              <tbody>
                {receipt.items.map((item, idx) => (
                  <tr
                    key={`${item.sku}-${idx}`}
                    className="border-b border-slate-300"
                  >
                    <td className="border-r border-slate-300 py-2.5 px-2 text-center font-mono">
                      {idx + 1}
                    </td>
                    <td className="border-r border-slate-300 py-2.5 px-3 font-mono font-semibold">
                      {item.sku}
                    </td>
                    <td className="border-r border-slate-300 py-2.5 px-3">
                      <div className="font-semibold">{item.product_name}</div>
                      {item.variant_label && (
                        <div className="text-[10px] text-slate-600">
                          {item.variant_label}
                        </div>
                      )}
                    </td>
                    <td className="border-r border-slate-300 py-2.5 px-3 text-right font-mono text-sm font-bold">
                      {item.quantity}
                    </td>
                    <td className="py-2.5 px-3 text-center text-slate-400">
                      OK / Checked
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 border-t-2 border-slate-900 font-bold">
                  <td colSpan={3} className="py-2.5 px-3 text-right uppercase">
                    Total Dispatched Quantity
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-sm">
                    {totalUnits}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>

            <p className="text-[11px] text-slate-700 italic mb-10">
              Received the above-mentioned CottonKing goods in good condition and
              correct quantities.
            </p>

            {/* Signature & Stamp Boxes */}
            <div className="grid grid-cols-2 gap-10 pt-8">
              <div className="border border-slate-400 rounded p-4 h-28 flex flex-col justify-between text-center">
                <span className="text-[10px] uppercase tracking-wider text-slate-500">
                  Showroom / Client Stamp &amp; Date
                </span>
                <div className="border-t border-slate-900 pt-1 text-xs font-bold">
                  Receiver&apos;s Signature &amp; Stamp
                </div>
              </div>
              <div className="border border-slate-400 rounded p-4 h-28 flex flex-col justify-between text-center">
                <span className="text-[10px] uppercase tracking-wider text-slate-500">
                  {receipt.branch_name}
                </span>
                <div className="border-t border-slate-900 pt-1 text-xs font-bold">
                  Store Keeper&apos;s Signature
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

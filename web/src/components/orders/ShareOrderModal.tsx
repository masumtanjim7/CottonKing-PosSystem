"use client";

import { useMemo, useState } from "react";
import { Check, Copy, ExternalLink, Printer, Share2, X } from "lucide-react";

import { formatBDT } from "@/lib/format";
import type { FieldOrderAPI } from "@/types/pos";

interface ShareOrderModalProps {
  order: FieldOrderAPI | null;
  onClose: () => void;
}

export function formatFieldOrderShareText(order: FieldOrderAPI): string {
  const dt = new Date(order.created_at).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });

  const lines: string[] = [
    `*COTTONKING — FIELD ORDER COPY*`,
    `Order #: ${order.order_number}`,
    `Date: ${dt}`,
    `Client: ${order.customer_name}`,
  ];
  if (order.outlet_name) {
    lines.push(
      `Outlet / Showroom: ${order.outlet_name}${
        order.outlet_code ? ` (${order.outlet_code})` : ""
      }`
    );
  }
  if (order.outlet_address) {
    lines.push(`Address: ${order.outlet_address}`);
  }
  if (order.po_number) {
    lines.push(`Client PO #: ${order.po_number}`);
  }
  if (order.order_taker_name) {
    lines.push(`Order Taker: ${order.order_taker_name}`);
  }

  lines.push(``, `*Order Items (${order.items.length}):*`);
  order.items.forEach((item, idx) => {
    const attrs = [item.size, item.color, item.pack_size]
      .filter(Boolean)
      .join("/");
    lines.push(
      `${idx + 1}. ${item.product_name}${attrs ? ` (${attrs})` : ""} [${
        item.sku
      }]`
    );
    lines.push(
      `   Qty: ${item.quantity} × TP ৳${Number(item.trade_price).toFixed(
        2
      )} = ৳${Number(item.line_total).toFixed(2)} (MRP ৳${Number(
        item.mrp
      ).toFixed(2)})`
    );
  });

  const totalUnits = order.items.reduce((acc, i) => acc + i.quantity, 0);
  lines.push(
    ``,
    `Total Units: ${totalUnits}`,
    `*Estimated Total (TP): ৳${Number(order.total_estimated_amount).toFixed(2)}*`
  );
  if (order.notes) {
    lines.push(`Notes: ${order.notes}`);
  }
  return lines.join("\n");
}

export default function ShareOrderModal({
  order,
  onClose,
}: ShareOrderModalProps) {
  const [copied, setCopied] = useState(false);

  const shareText = useMemo(
    () => (order ? formatFieldOrderShareText(order) : ""),
    [order]
  );

  if (!order) return null;

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback textarea selection
      const el = document.createElement("textarea");
      el.value = shareText;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    }
  }

  const totalUnits = order.items.reduce((acc, i) => acc + i.quantity, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Share2 className="h-4 w-4 text-emerald-400" />
            <div>
              <h2 className="text-sm font-bold text-white">
                Share Field Order Copy — {order.order_number}
              </h2>
              <p className="text-[11px] text-slate-400">
                Ready for WhatsApp, Imo, Email, or A4 print copy
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Formatted Share Preview */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-4">
            <pre className="whitespace-pre-wrap font-mono text-xs text-slate-200 leading-relaxed">
              {shareText}
            </pre>
          </div>

          {/* Printable Clean Order Copy Sheet (hidden on screen via print-only style or clean summary) */}
          <div
            id="a4-document-print-area"
            className="hidden print:block bg-white text-black p-8 text-xs"
          >
            <div className="border-b-2 border-black pb-3 mb-4 flex justify-between items-start">
              <div>
                <h1 className="text-xl font-extrabold uppercase">CottonKing</h1>
                <p>Field Order Copy</p>
              </div>
              <div className="text-right font-mono">
                <p className="font-bold">Order #: {order.order_number}</p>
                {order.po_number && <p>PO #: {order.po_number}</p>}
                <p>Order Taker: {order.order_taker_name || "Staff"}</p>
              </div>
            </div>
            <div className="mb-4">
              <p className="font-bold">
                Client: {order.customer_name}
                {order.outlet_name ? ` — ${order.outlet_name}` : ""}
              </p>
              {order.outlet_address && <p>Address: {order.outlet_address}</p>}
            </div>
            <table className="w-full border-collapse border border-black mb-4 text-xs">
              <thead>
                <tr className="border-b border-black">
                  <th className="p-2 text-left border-r border-black">#</th>
                  <th className="p-2 text-left border-r border-black">Item</th>
                  <th className="p-2 text-right border-r border-black">Qty</th>
                  <th className="p-2 text-right border-r border-black">TP</th>
                  <th className="p-2 text-right border-r border-black">MRP</th>
                  <th className="p-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((item, idx) => (
                  <tr key={item.id} className="border-b border-black">
                    <td className="p-2 border-r border-black">{idx + 1}</td>
                    <td className="p-2 border-r border-black">
                      {item.product_name} ({item.sku})
                    </td>
                    <td className="p-2 text-right border-r border-black">
                      {item.quantity}
                    </td>
                    <td className="p-2 text-right border-r border-black">
                      {formatBDT(item.trade_price)}
                    </td>
                    <td className="p-2 text-right border-r border-black">
                      {formatBDT(item.mrp)}
                    </td>
                    <td className="p-2 text-right">
                      {formatBDT(item.line_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-bold">
                  <td colSpan={2} className="p-2 text-right">
                    Total ({totalUnits} units)
                  </td>
                  <td colSpan={4} className="p-2 text-right">
                    {formatBDT(order.total_estimated_amount)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-6 py-4 bg-slate-900">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-200 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print Copy</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-4 py-2 text-xs font-bold text-emerald-300 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Text</span>
                </>
              )}
            </button>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 transition"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Share via WhatsApp</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

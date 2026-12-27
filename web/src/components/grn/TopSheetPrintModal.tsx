"use client";

import { Printer, X } from "lucide-react";

import Code128Svg from "@/components/pos/Code128Svg";
import { formatBDT } from "@/lib/format";
import type { BusinessSetting, TopSheetAPI } from "@/types/pos";

interface TopSheetPrintModalProps {
  topSheet: TopSheetAPI | null;
  businessSetting?: BusinessSetting | null;
  onClose: () => void;
}

export default function TopSheetPrintModal({
  topSheet,
  businessSetting = null,
  onClose,
}: TopSheetPrintModalProps) {
  if (!topSheet) return null;

  const activeItems = topSheet.items.filter(
    (item) => item.status === "SUBMITTED"
  );
  const storeName = businessSetting?.company_name || "CottonKing";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-4xl rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        {/* Modal Chrome */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-white">
              A4 Bill Submission Top Sheet
            </h2>
            <p className="text-[11px] text-slate-400">
              {topSheet.top_sheet_number} • {topSheet.customer_name} •{" "}
              {activeItems.length} active chalan(s)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print A4 Top Sheet</span>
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
                  {storeName}
                </h1>
                <p className="text-xs text-slate-600 mt-0.5">
                  {businessSetting?.receipt_header ||
                    "B2B Wholesale & Retail Distribution — Main Warehouse"}
                </p>
                {businessSetting?.tax_registration_no && (
                  <p className="text-xs font-mono text-slate-700 mt-0.5">
                    BIN / TIN: {businessSetting.tax_registration_no}
                  </p>
                )}
              </div>

              <div className="text-right flex flex-col items-end">
                <div className="inline-block border-2 border-slate-900 px-3 py-1 text-sm font-extrabold uppercase tracking-widest">
                  BILL TOP SHEET
                </div>
                <div className="mt-2">
                  <Code128Svg
                    value={topSheet.top_sheet_number}
                    height={34}
                    className="w-44 h-9"
                  />
                </div>
                <div className="mt-1 space-y-0.5 font-mono text-xs">
                  <div>
                    <span className="text-slate-600">Top Sheet #: </span>
                    <strong>{topSheet.top_sheet_number}</strong>
                  </div>
                  <div>
                    <span className="text-slate-600">Submit Date: </span>
                    <strong>{topSheet.submit_date}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Client Head Office Summary */}
            <div className="grid grid-cols-2 gap-6 mb-6">
              <div className="border border-slate-300 rounded p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Submitted To (Client Head Office)
                </p>
                <p className="text-sm font-bold text-slate-950">
                  {topSheet.customer_name}
                </p>
                {topSheet.customer_phone && (
                  <p className="font-mono text-xs text-slate-700 mt-0.5">
                    Phone: {topSheet.customer_phone}
                  </p>
                )}
              </div>

              <div className="border border-slate-300 rounded p-3.5 space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Submission Summary
                </p>
                <p className="text-xs">
                  <span className="font-semibold">Total Chalans: </span>
                  <strong className="font-mono">{activeItems.length}</strong>
                </p>
                <p className="text-xs">
                  <span className="font-semibold">Status: </span>
                  <strong className="font-mono">{topSheet.status}</strong>
                </p>
                {topSheet.notes && (
                  <p className="text-xs text-slate-700">
                    <span className="font-semibold">Notes: </span>
                    {topSheet.notes}
                  </p>
                )}
              </div>
            </div>

            {/* Chalans Table */}
            <table className="w-full border-collapse border border-slate-900 mb-8 text-xs">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-900 text-[10px] uppercase tracking-wider">
                  <th className="border-r border-slate-300 py-2.5 px-2 text-center w-10">
                    SL
                  </th>
                  <th className="border-r border-slate-300 py-2.5 px-2.5 text-left">
                    Chalan #
                  </th>
                  <th className="border-r border-slate-300 py-2.5 px-2.5 text-left">
                    Outlet / Showroom
                  </th>
                  <th className="border-r border-slate-300 py-2.5 px-2.5 text-left">
                    PO #
                  </th>
                  <th className="border-r border-slate-300 py-2.5 px-2.5 text-left">
                    GRN #
                  </th>
                  <th className="border-r border-slate-300 py-2.5 px-2.5 text-right">
                    Chalan Amt
                  </th>
                  <th className="py-2.5 px-2.5 text-right">
                    Payable (GRN) Amt
                  </th>
                </tr>
              </thead>
              <tbody>
                {activeItems.map((item, idx) => (
                  <tr key={item.id} className="border-b border-slate-300">
                    <td className="border-r border-slate-300 py-2 px-2 text-center font-mono">
                      {idx + 1}
                    </td>
                    <td className="border-r border-slate-300 py-2 px-2.5 font-mono font-bold">
                      {item.chalan_number || item.invoice_number}
                    </td>
                    <td className="border-r border-slate-300 py-2 px-2.5">
                      {item.outlet_name || "Head Office"}
                    </td>
                    <td className="border-r border-slate-300 py-2 px-2.5 font-mono">
                      {item.po_number || "—"}
                    </td>
                    <td className="border-r border-slate-300 py-2 px-2.5 font-mono font-semibold">
                      {item.grn_number || "Pending"}
                    </td>
                    <td className="border-r border-slate-300 py-2 px-2.5 text-right font-mono text-slate-600">
                      {formatBDT(item.original_amount)}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono font-bold">
                      {formatBDT(item.payable_amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 border-t-2 border-slate-900 font-extrabold text-sm">
                  <td colSpan={5} className="py-3 px-3 text-right uppercase">
                    Grand Total Payable
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono text-xs text-slate-600">
                    {formatBDT(topSheet.total_chalan_amount)}
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono">
                    {formatBDT(topSheet.total_grn_amount)}
                  </td>
                </tr>
              </tfoot>
            </table>

            {/* Signature Blocks */}
            <div className="grid grid-cols-2 gap-12 pt-10">
              <div className="border border-slate-400 rounded p-4 h-28 flex flex-col justify-between text-center">
                <span className="text-[10px] uppercase tracking-wider text-slate-500">
                  {storeName} Accounts / Dispatch
                </span>
                <div className="border-t border-slate-900 pt-1 text-xs font-bold">
                  Prepared By ({topSheet.created_by_username || "Authorized"})
                </div>
              </div>
              <div className="border border-slate-400 rounded p-4 h-28 flex flex-col justify-between text-center">
                <span className="text-[10px] uppercase tracking-wider text-slate-500">
                  {topSheet.customer_name} Head Office Stamp &amp; Date
                </span>
                <div className="border-t border-slate-900 pt-1 text-xs font-bold">
                  Received By (Signature &amp; Seal)
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

import { FormEvent, useState } from "react";
import {
  AlertCircle,
  Barcode,
  Loader2,
  Plus,
  Printer,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

import type { BarcodeLabelOverride } from "@/components/products/BarcodeLabelModal";
import api, { extractApiError } from "@/lib/api";
import { formatBDT } from "@/lib/format";
import type {
  CustomerAPI,
  GenerateClientBarcodesResponse,
  ProductVariantAPI,
  VariantBarcodeAPI,
} from "@/types/pos";

interface ClientBarcodesModalProps {
  variant: ProductVariantAPI | null;
  customers: CustomerAPI[];
  onClose: () => void;
  onChanged: () => Promise<void>;
  onPrintSticker: (
    variant: ProductVariantAPI,
    override: BarcodeLabelOverride
  ) => void;
  onToast: (message: string, tone?: "success" | "error") => void;
}

export default function ClientBarcodesModal({
  variant,
  customers,
  onClose,
  onChanged,
  onPrintSticker,
  onToast,
}: ClientBarcodesModalProps) {
  const [customerId, setCustomerId] = useState("");
  const [barcode, setBarcode] = useState("");
  const [clientItemName, setClientItemName] = useState("");
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!variant) return null;

  const mappedBarcodes = variant.barcodes || [];
  const prefixedCustomers = customers.filter((c) => c.barcode_prefix?.trim());
  const displayTp =
    Number(variant.trade_price) > 0
      ? variant.trade_price
      : variant.wholesale_price;
  const displayMrp =
    Number(variant.mrp) > 0 ? variant.mrp : variant.retail_price;

  function handleCustomerChange(nextCustomerId: string) {
    setCustomerId(nextCustomerId);
    const chosen = customers.find((c) => c.id === nextCustomerId);
    if (chosen?.barcode_prefix && variant?.base_barcode && !barcode.trim()) {
      setBarcode(`${chosen.barcode_prefix.trim()}${variant.base_barcode.trim()}`);
    }
  }

  async function handleGenerateByPrefix() {
    if (!variant) return;
    setError(null);
    setGenerating(true);
    try {
      const { data } = await api.post<GenerateClientBarcodesResponse>(
        `/catalog/variants/${variant.id}/generate-client-barcodes/`,
        {}
      );
      if (data.created_count > 0) {
        onToast(
          `Generated ${data.created_count} client barcode(s)${
            data.skipped_count > 0
              ? ` (${data.skipped_count} existing skipped)`
              : ""
          }.`
        );
      } else {
        onToast(
          `All ${data.skipped_count} prefixed client barcode(s) already exist for ${variant.sku}.`
        );
      }
      await onChanged();
    } catch (err) {
      setError(
        extractApiError(err, "Failed to generate client barcodes by prefix.")
      );
    } finally {
      setGenerating(false);
    }
  }

  async function handleAddBarcode(e: FormEvent) {
    e.preventDefault();
    if (!variant) return;
    setError(null);
    if (!barcode.trim()) {
      setError("Barcode number is required.");
      return;
    }

    setSaving(true);
    try {
      await api.post("/catalog/barcodes/", {
        variant: variant.id,
        barcode: barcode.trim(),
        customer: customerId || null,
        client_item_name: clientItemName.trim(),
        is_active: true,
      });
      onToast(`Mapped barcode "${barcode.trim()}" to ${variant.sku}.`);
      setBarcode("");
      setCustomerId("");
      setClientItemName("");
      await onChanged();
    } catch (err) {
      setError(extractApiError(err, "Failed to add client barcode."));
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteBarcode(row: VariantBarcodeAPI) {
    if (!window.confirm(`Remove mapped barcode "${row.barcode}"?`)) return;
    setDeletingId(row.id);
    try {
      await api.delete(`/catalog/barcodes/${row.id}/`);
      onToast(`Removed barcode "${row.barcode}".`);
      await onChanged();
    } catch (err) {
      onToast(extractApiError(err, "Failed to delete barcode."), "error");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl max-h-[92vh] overflow-y-auto space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Barcode className="h-4 w-4 text-emerald-400" />
              <h2 className="text-base font-bold text-white">
                Client Barcodes — {variant.sku}
              </h2>
            </div>
            <p className="text-xs text-slate-300 mt-1">
              Mother Product:{" "}
              <strong className="text-white">{variant.product_name}</strong>
              {[variant.size, variant.color, variant.pack_size]
                .filter(Boolean)
                .join(" • ") && (
                <span className="text-slate-400">
                  {" "}
                  (
                  {[variant.size, variant.color, variant.pack_size]
                    .filter(Boolean)
                    .join(" • ")}
                  )
                </span>
              )}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-mono">
              <span className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-300">
                Base Code:{" "}
                <strong className="text-emerald-300">
                  {variant.base_barcode || "Not set"}
                </strong>
              </span>
              <span className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 text-sky-300">
                TP: {formatBDT(displayTp)}
              </span>
              <span className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 text-emerald-300">
                MRP: {formatBDT(displayMrp)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* One-Click Auto-Generate Banner */}
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs">
            <p className="font-semibold text-emerald-200">
              Auto-Generate Client Barcodes by Prefix
            </p>
            <p className="text-[11px] text-emerald-200/80 mt-0.5">
              {variant.base_barcode
                ? `Combines each B2B client prefix (${prefixedCustomers
                    .map((c) => `${c.name}: ${c.barcode_prefix}`)
                    .join(", ") || "none configured"}) + Base Code "${variant.base_barcode}".`
                : "Edit this variant and set a Base Code (e.g., 10234) to enable one-click prefix generation."}
            </p>
          </div>

          <button
            type="button"
            disabled={generating || !variant.base_barcode}
            onClick={() => void handleGenerateByPrefix()}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>One-Click Generate by Client Prefix</span>
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Mapped Barcodes List */}
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Mapped Client Barcodes ({mappedBarcodes.length})
          </h3>
          {mappedBarcodes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
              No client barcodes mapped to this Mother Product yet. Use
              one-click generation or add a custom barcode below.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/70 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="py-2.5 px-3">Client</th>
                    <th className="py-2.5 px-3">Barcode Number</th>
                    <th className="py-2.5 px-3">Client Item Name</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {mappedBarcodes.map((row) => (
                    <tr
                      key={row.id}
                      className="hover:bg-slate-800/40 transition"
                    >
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-white">
                            {row.customer_name || "Generic / Unassigned"}
                          </span>
                          {row.customer_barcode_prefix && (
                            <span className="rounded bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                              {row.customer_barcode_prefix}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-emerald-300">
                        {row.barcode}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">
                        {row.client_item_name || (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onPrintSticker(variant, {
                                barcode: row.barcode,
                                customerName: row.customer_name,
                                clientItemName: row.client_item_name,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 transition cursor-pointer"
                          >
                            <Printer className="h-3 w-3" />
                            <span>Print Sticker</span>
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === row.id}
                            onClick={() => void handleDeleteBarcode(row)}
                            title="Delete Barcode Mapping"
                            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-400 disabled:opacity-50 cursor-pointer"
                          >
                            {deletingId === row.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Manual Custom Barcode Mapping Form */}
        <form
          onSubmit={handleAddBarcode}
          className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3"
        >
          <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
            Add Custom Client Barcode
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Client (Optional)
              </label>
              <select
                value={customerId}
                onChange={(e) => handleCustomerChange(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
              >
                <option value="">Generic / Any Client</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.barcode_prefix ? ` (Prefix: ${c.barcode_prefix})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Barcode Number *
              </label>
              <input
                type="text"
                required
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="e.g. 3310234"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Client Item Name (Optional)
              </label>
              <input
                type="text"
                value={clientItemName}
                onChange={(e) => setClientItemName(e.target.value)}
                placeholder="Name in buyer's ERP"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              <span>Map Barcode</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

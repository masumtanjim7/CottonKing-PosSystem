"use client";

import { useMemo, useState } from "react";
import { Printer, X } from "lucide-react";

import { formatBDT } from "@/lib/format";
import type { ProductVariantAPI } from "@/types/pos";

// Standard EAN-13 encoding tables (L, G, R parities)
const EAN_L = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
];
const EAN_G = [
  "0100111",
  "0110011",
  "0011011",
  "0100001",
  "0011101",
  "0111001",
  "0000101",
  "0010001",
  "0001001",
  "0010111",
];
const EAN_R = [
  "1110010",
  "1100110",
  "1101100",
  "1000010",
  "1011100",
  "1001110",
  "1010000",
  "1000100",
  "1001000",
  "1110100",
];
const EAN_PARITY = [
  "LLLLLL",
  "LLGLGG",
  "LLGGLG",
  "LLGGGL",
  "LGLLGG",
  "LGGLLG",
  "LGGGLL",
  "LGLGLG",
  "LGLGGL",
  "LGGLGL",
];

// Standard Code 128B patterns (indices 0..106)
const CODE128_PATTERNS = [
  "11011001100", "11001101100", "11001100110", "10010011000", "10010001100",
  "10001001100", "10011001000", "10011000100", "10001100100", "11001001000",
  "11001000100", "11000100100", "10110011100", "10011011100", "10011001110",
  "10111001100", "10011101100", "10011100110", "11001110010", "11001011100",
  "11001001110", "11011100100", "11001110100", "11101101110", "11101001100",
  "11100101100", "11100100110", "11101100100", "11100110100", "11100110010",
  "11011011000", "11011000110", "11000110110", "10100011000", "10001011000",
  "10001000110", "10110001000", "10001101000", "10001100010", "11010001000",
  "11000101000", "11000100010", "10110111000", "10110001110", "10001101110",
  "10111011000", "10111000110", "10001110110", "11101110110", "11010001110",
  "11000101110", "11011101000", "11011100010", "11011101110", "11101011000",
  "11101000110", "11100010110", "11101101000", "11101100010", "11100011010",
  "11101111010", "11001000010", "11110001010", "10100110000", "10100001100",
  "10010110000", "10010000110", "10000101100", "10000100110", "10110010000",
  "10110000100", "10011010000", "10011000010", "10000110100", "10000110010",
  "11000010010", "11001010000", "11110111010", "11000010100", "10001111010",
  "10100111100", "10010111100", "10010011110", "10111100100", "10011110100",
  "10011110010", "11110100100", "11110010100", "11110010010", "11011011110",
  "11011110110", "11110110110", "10101111000", "10100011110", "10001011110",
  "10111101000", "10111100010", "11110101000", "11110100010", "10111011110",
  "10111101110", "11101011110", "11110101110", "11010000100", "11010010000",
  "11010011100", "1100011101011",
];

function encodeBarcodeBits(value: string): { bits: string; format: "EAN-13" | "CODE 128" } {
  const clean = value.trim();
  if (/^\d{13}$/.test(clean)) {
    const first = Number(clean[0]);
    const parity = EAN_PARITY[first];
    let bits = "101";
    for (let i = 1; i <= 6; i += 1) {
      const digit = Number(clean[i]);
      bits += parity[i - 1] === "L" ? EAN_L[digit] : EAN_G[digit];
    }
    bits += "01010";
    for (let i = 7; i <= 12; i += 1) {
      bits += EAN_R[Number(clean[i])];
    }
    bits += "101";
    return { bits, format: "EAN-13" };
  }

  // Fallback to real Code 128B encoding
  const startCode = 104;
  let checksum = startCode;
  let bits = CODE128_PATTERNS[startCode];
  for (let i = 0; i < clean.length; i += 1) {
    const code = Math.max(0, Math.min(94, clean.charCodeAt(i) - 32));
    checksum += code * (i + 1);
    bits += CODE128_PATTERNS[code];
  }
  bits += CODE128_PATTERNS[checksum % 103];
  bits += CODE128_PATTERNS[106];
  return { bits, format: "CODE 128" };
}

/** Generate a valid 13-digit EAN-13 barcode with Bangladesh GS1 prefix 894. */
export function generateEAN13Barcode(): string {
  let body = "894";
  for (let i = 0; i < 9; i += 1) {
    body += Math.floor(Math.random() * 10).toString();
  }
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(body[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return `${body}${checkDigit}`;
}

export interface BarcodeLabelOverride {
  barcode: string;
  customerName?: string | null;
  clientItemName?: string;
}

interface BarcodeLabelModalProps {
  variant: ProductVariantAPI | null;
  override?: BarcodeLabelOverride | null;
  onClose: () => void;
}

const STICKER_PRESETS = [1, 5, 10, 25, 50];

export default function BarcodeLabelModal({
  variant,
  override = null,
  onClose,
}: BarcodeLabelModalProps) {
  const [stickerCount, setStickerCount] = useState(1);

  const codeValue =
    override?.barcode?.trim() || variant?.barcode || variant?.sku || "";

  const encoded = useMemo(() => {
    if (!codeValue) return null;
    return encodeBarcodeBits(codeValue);
  }, [codeValue]);

  if (!variant || !encoded) return null;

  const variantAttrs = [variant.size, variant.color, variant.pack_size]
    .filter(Boolean)
    .join(" • ");

  const displayMrp =
    Number(variant.mrp) > 0 ? variant.mrp : variant.retail_price;

  const quietZone = 8;
  const totalWidth = encoded.bits.length + quietZone * 2;
  const safeCount = Math.max(1, Math.min(200, stickerCount || 1));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Print Barcode Sticker
            </h2>
            <p className="text-[11px] text-slate-400">
              {override?.customerName
                ? `${override.customerName} Client Barcode • ${encoded.format}`
                : `${encoded.format} sticker preview (58mm / 80mm compatible)`}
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

        {/* Sticker Quantity Controls */}
        <div className="border-b border-slate-800 bg-slate-900/90 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <label
              htmlFor="sticker-print-qty"
              className="text-xs font-medium text-slate-300"
            >
              Print Qty:
            </label>
            <input
              id="sticker-print-qty"
              type="number"
              min={1}
              max={200}
              value={stickerCount}
              onChange={(e) =>
                setStickerCount(
                  Math.max(1, Math.min(200, parseInt(e.target.value, 10) || 1))
                )
              }
              className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-center font-mono text-xs font-bold text-white outline-none focus:border-emerald-400"
            />
          </div>
          <div className="flex items-center gap-1">
            {STICKER_PRESETS.map((qty) => (
              <button
                key={qty}
                type="button"
                onClick={() => setStickerCount(qty)}
                className={`rounded-md border px-2 py-1 font-mono text-[11px] font-semibold transition cursor-pointer ${
                  safeCount === qty
                    ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-300"
                    : "border-slate-700 bg-slate-950 text-slate-400 hover:text-white"
                }`}
              >
                {qty}x
              </button>
            ))}
          </div>
        </div>

        {/* Printable Sticker Area */}
        <div className="bg-slate-950/80 p-6 flex flex-col items-center">
          <div id="barcode-label-print-area" className="w-full max-w-[260px]">
            {Array.from({ length: safeCount }).map((_, copyIdx) => (
              <div
                key={copyIdx}
                className={`barcode-sticker-card w-full rounded-md border border-slate-300 bg-white p-3.5 text-center text-black shadow-lg ${
                  copyIdx > 0 ? "barcode-sticker-extra" : ""
                }`}
              >
                <p className="text-[10px] font-bold uppercase tracking-widest">
                  {variant.product_brand || "COTTONKING"}
                  {override?.customerName ? ` • ${override.customerName}` : ""}
                </p>
                <p className="mt-0.5 text-xs font-bold leading-tight">
                  {variant.product_name}
                </p>
                {override?.clientItemName && (
                  <p className="mt-0.5 text-[9px] font-medium opacity-80">
                    {override.clientItemName}
                  </p>
                )}
                {variantAttrs && (
                  <p className="mt-0.5 text-[10px] font-medium">
                    {variantAttrs}
                  </p>
                )}

                <div className="my-2 flex justify-center">
                  <svg
                    viewBox={`0 0 ${totalWidth} 48`}
                    className="w-full max-w-[220px] h-14"
                    preserveAspectRatio="none"
                    role="img"
                    aria-label={`Barcode ${codeValue}`}
                  >
                    <rect
                      x="0"
                      y="0"
                      width={totalWidth}
                      height="48"
                      fill="#ffffff"
                    />
                    {encoded.bits.split("").map((bit, idx) =>
                      bit === "1" ? (
                        <rect
                          key={idx}
                          x={quietZone + idx}
                          y={2}
                          width={1}
                          height={44}
                          fill="#000000"
                        />
                      ) : null
                    )}
                  </svg>
                </div>

                <p className="font-mono text-[11px] font-bold tracking-[0.16em]">
                  {codeValue}
                </p>
                <div className="mt-1.5 flex items-center justify-between border-t border-dashed border-black pt-1 text-[10px]">
                  <span className="font-mono">{variant.sku}</span>
                  <span className="font-mono text-xs font-extrabold">
                    MRP {formatBDT(displayMrp)}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {safeCount > 1 && (
            <p className="mt-3 text-[11px] text-emerald-300 font-medium">
              Previewing 1 of {safeCount} stickers — all {safeCount} labels will
              print sequentially.
            </p>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-800 px-5 py-3.5 bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 transition cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            <span>
              Print {safeCount > 1 ? `${safeCount} Stickers` : "Label"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

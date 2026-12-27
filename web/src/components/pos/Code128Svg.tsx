"use client";

import { useMemo } from "react";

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
  "10111101000", "10111100010", "11110101000", "11110100010", "11110111100",
  "11110111000", "11101011110", "11110101110", "11010000100", "11010010000",
  "11010011100", "1100011101011",
];

function encodeCode128B(value: string): string {
  const clean = value.trim();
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
  return bits;
}

interface Code128SvgProps {
  value: string;
  height?: number;
  className?: string;
  showText?: boolean;
}

export default function Code128Svg({
  value,
  height = 42,
  className = "w-48 h-11",
  showText = true,
}: Code128SvgProps) {
  const clean = value.trim();
  const bits = useMemo(() => (clean ? encodeCode128B(clean) : ""), [clean]);

  if (!clean || !bits) return null;

  const quietZone = 8;
  const totalWidth = bits.length + quietZone * 2;

  return (
    <div className="inline-flex flex-col items-center">
      <svg
        viewBox={`0 0 ${totalWidth} ${height}`}
        className={className}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Code128 Barcode ${clean}`}
      >
        <rect x="0" y="0" width={totalWidth} height={height} fill="#ffffff" />
        {bits.split("").map((bit, idx) =>
          bit === "1" ? (
            <rect
              key={idx}
              x={quietZone + idx}
              y={1}
              width={1}
              height={height - 2}
              fill="#000000"
            />
          ) : null
        )}
      </svg>
      {showText && (
        <span className="mt-0.5 font-mono text-[10px] font-bold tracking-[0.14em] text-slate-900">
          {clean}
        </span>
      )}
    </div>
  );
}

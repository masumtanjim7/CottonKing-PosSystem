"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  KeyRound,
  MessageCircle,
  ShieldCheck,
  X,
} from "lucide-react";

import type { StaffRole } from "@/types/pos";

export interface ShareableCredentials {
  full_name: string;
  role: StaffRole;
  username: string;
  phone: string;
  temp_password: string;
  isReset?: boolean;
}

interface CredentialShareModalProps {
  credentials: ShareableCredentials | null;
  onClose: () => void;
}

function normalizeWhatsAppPhone(rawPhone: string): string {
  const digits = (rawPhone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0") && digits.length === 11) {
    return `88${digits}`;
  }
  return digits;
}

export default function CredentialShareModal({
  credentials,
  onClose,
}: CredentialShareModalProps) {
  const [copied, setCopied] = useState(false);

  if (!credentials) return null;

  const loginUrl =
    typeof window !== "undefined" ? `${window.location.origin}/login` : "/login";

  const formattedMessage = [
    `CottonKing Login Credentials`,
    `-------------------------`,
    `Name: ${credentials.full_name}`,
    `Role: ${credentials.role}`,
    `Login URL: ${loginUrl}`,
    `Username: ${credentials.username}`,
    ...(credentials.phone ? [`Phone: ${credentials.phone}`] : []),
    `Temporary Password: ${credentials.temp_password}`,
    ``,
    `Note: You will be prompted to set a new personal password on your first sign-in.`,
  ].join("\n");

  const waPhone = normalizeWhatsAppPhone(credentials.phone);
  const whatsappUrl = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(formattedMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(formattedMessage)}`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(formattedMessage);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // fallback ignored
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-emerald-500/35 bg-[#0f172a] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-emerald-500/10 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15">
              <KeyRound className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                {credentials.isReset
                  ? "Password Reset Successful"
                  : "Staff Account Created"}
              </h2>
              <p className="text-[11px] text-emerald-300">
                Share these one-time credentials securely with the staff member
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

        {/* Credential Details */}
        <div className="p-6 space-y-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Login URL</span>
              <span className="font-mono text-emerald-300 truncate max-w-[280px]">
                {loginUrl}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Staff Name</span>
              <span className="font-semibold text-white">
                {credentials.full_name}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Role</span>
              <span className="rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                {credentials.role}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Username</span>
              <span className="font-mono font-semibold text-white">
                {credentials.username}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Phone</span>
              <span className="font-mono text-slate-200">
                {credentials.phone || "Not set"}
              </span>
            </div>
            <div className="border-t border-slate-800 pt-2.5 flex items-center justify-between gap-2">
              <span className="text-slate-400 font-medium">
                Temporary Password
              </span>
              <span className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1 font-mono text-sm font-bold tracking-wider text-amber-300">
                {credentials.temp_password}
              </span>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5 text-[11px] text-slate-300">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              This temporary password is shown only once. The staff member will
              be forced to create their own password upon first login.
            </span>
          </div>

          {/* Share Action Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-4 py-2.5 text-xs font-bold text-white transition cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-emerald-400" />
                  <span className="text-emerald-300">Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  <span>Copy Credentials</span>
                </>
              )}
            </button>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-xs font-bold text-slate-950 transition"
            >
              <MessageCircle className="h-4 w-4" />
              <span>Share on WhatsApp</span>
            </a>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-800 bg-slate-950/60 px-6 py-3 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white transition cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

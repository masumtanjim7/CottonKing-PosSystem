"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Edit3,
  Loader2,
  Plus,
  Receipt,
  Save,
  Settings,
  Store,
  Warehouse,
  X,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import api, { extractApiError, fetchAllPages } from "@/lib/api";
import { setCachedBusinessSetting } from "@/lib/offlineDb";
import { useAuthStore } from "@/store/authStore";
import type { Branch, BranchType, BusinessSetting } from "@/types/pos";

type SettingsTab = "business" | "branches";

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "error";
}

export default function SettingsPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const refreshGlobalBranches = useAuthStore((s) => s.fetchBranches);

  const [activeTab, setActiveTab] = useState<SettingsTab>("business");

  // Business Settings form state
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [companyName, setCompanyName] = useState("CottonKing");
  const [currencySymbol, setCurrencySymbol] = useState("৳");
  const [defaultVatRate, setDefaultVatRate] = useState("0.00");
  const [taxRegNo, setTaxRegNo] = useState("");
  const [receiptHeader, setReceiptHeader] = useState("");
  const [receiptFooter, setReceiptFooter] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);

  // Branches state
  const [branchList, setBranchList] = useState<Branch[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(false);

  // Branch Modal
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [bName, setBName] = useState("");
  const [bCode, setBCode] = useState("");
  const [bType, setBType] = useState<BranchType>("OUTLET");
  const [bPhone, setBPhone] = useState("");
  const [bEmail, setBEmail] = useState("");
  const [bAddress, setBAddress] = useState("");
  const [bActive, setBActive] = useState(true);
  const [bSaving, setBSaving] = useState(false);
  const [bError, setBError] = useState<string | null>(null);

  // Toast
  const [toast, setToast] = useState<ToastState | null>(null);
  const showToast = useCallback(
    (message: string, tone: "success" | "error" = "success") => {
      const id = Date.now();
      setToast({ id, message, tone });
      window.setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, 4500);
    },
    []
  );

  const loadBranches = useCallback(async () => {
    const list = await fetchAllPages<Branch>("/core/branches/");
    setBranchList(list);
  }, []);

  useEffect(() => {
    if (!hasHydrated || !accessToken) return;
    let active = true;

    api
      .get<BusinessSetting>("/core/settings/")
      .then(({ data }) => {
        if (!active) return;
        setCompanyName(data.company_name);
        setCurrencySymbol(data.currency_symbol);
        setDefaultVatRate(data.default_vat_rate);
        setTaxRegNo(data.tax_registration_no || "");
        setReceiptHeader(data.receipt_header || "");
        setReceiptFooter(data.receipt_footer || "");
        setCachedBusinessSetting(data);
      })
      .catch((err) => {
        if (active) {
          showToast(
            extractApiError(err, "Failed to load business settings."),
            "error"
          );
        }
      })
      .finally(() => {
        if (active) setLoadingSettings(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, showToast]);

  useEffect(() => {
    if (!hasHydrated || !accessToken || activeTab !== "branches") return;
    let active = true;

    fetchAllPages<Branch>("/core/branches/")
      .then((list) => {
        if (active) setBranchList(list);
      })
      .catch((err) => {
        if (active) {
          showToast(extractApiError(err, "Failed to load branches."), "error");
        }
      })
      .finally(() => {
        if (active) setBranchesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, activeTab, showToast]);

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    const vatNum = Number(defaultVatRate);
    if (!companyName.trim()) {
      showToast("Company name is required.", "error");
      return;
    }
    if (!Number.isFinite(vatNum) || vatNum < 0 || vatNum > 100) {
      showToast("Default VAT rate must be between 0 and 100.", "error");
      return;
    }

    setSavingSettings(true);
    try {
      const { data } = await api.patch<BusinessSetting>("/core/settings/", {
        company_name: companyName.trim(),
        currency_symbol: currencySymbol.trim() || "৳",
        default_vat_rate: vatNum.toFixed(2),
        tax_registration_no: taxRegNo.trim(),
        receipt_header: receiptHeader.trim(),
        receipt_footer: receiptFooter.trim(),
      });
      setCachedBusinessSetting(data);
      showToast("Business & receipt settings saved successfully.");
    } catch (err) {
      showToast(extractApiError(err, "Failed to save settings."), "error");
    } finally {
      setSavingSettings(false);
    }
  }

  function openCreateBranch() {
    setEditingBranch(null);
    setBName("");
    setBCode("");
    setBType("OUTLET");
    setBPhone("");
    setBEmail("");
    setBAddress("");
    setBActive(true);
    setBError(null);
    setBranchModalOpen(true);
  }

  function openEditBranch(branch: Branch) {
    setEditingBranch(branch);
    setBName(branch.name);
    setBCode(branch.code);
    setBType(branch.branch_type);
    setBPhone(branch.phone || "");
    setBEmail(branch.email || "");
    setBAddress(branch.address || "");
    setBActive(branch.is_active);
    setBError(null);
    setBranchModalOpen(true);
  }

  async function handleSaveBranch(e: FormEvent) {
    e.preventDefault();
    setBError(null);
    if (!bName.trim() || !bCode.trim()) {
      setBError("Branch name and unique code are required.");
      return;
    }

    setBSaving(true);
    const payload = {
      name: bName.trim(),
      code: bCode.trim().toUpperCase(),
      branch_type: bType,
      phone: bPhone.trim(),
      email: bEmail.trim(),
      address: bAddress.trim(),
      is_active: bActive,
    };
    try {
      if (editingBranch) {
        await api.patch(`/core/branches/${editingBranch.id}/`, payload);
        showToast(`Updated branch ${payload.code} — ${payload.name}.`);
      } else {
        await api.post("/core/branches/", payload);
        showToast(`Created branch ${payload.code} — ${payload.name}.`);
      }
      setBranchModalOpen(false);
      await Promise.all([loadBranches(), refreshGlobalBranches()]);
    } catch (err) {
      setBError(extractApiError(err, "Failed to save branch."));
    } finally {
      setBSaving(false);
    }
  }

  const previewVatRate = Number(defaultVatRate) || 0;
  const sampleSubtotal = 320;
  const sampleVat = (sampleSubtotal * previewVatRate) / 100;
  const sampleTotal = sampleSubtotal + sampleVat;

  return (
    <AppShell
      title="Settings"
      subtitle="Company profile, thermal receipt branding, tax configuration, and branches/warehouses"
    >
      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed top-20 right-5 z-50 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium shadow-2xl backdrop-blur-xl max-w-md ${
            toast.tone === "success"
              ? "border-emerald-500/40 bg-emerald-950/95 text-emerald-100"
              : "border-rose-500/40 bg-rose-950/95 text-rose-100"
          }`}
        >
          {toast.tone === "success" ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Tabs & Action */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-2xl border border-slate-800 bg-slate-900/80 p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab("business")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "business"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
            <span>Business &amp; Receipt Settings</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setBranchesLoading(true);
              setActiveTab("branches");
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "branches"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            <span>Branches &amp; Warehouses</span>
          </button>
        </div>

        {activeTab === "branches" && (
          <button
            type="button"
            onClick={openCreateBranch}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer self-start sm:self-auto"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Branch</span>
          </button>
        )}
      </div>

      {/* TAB 1: BUSINESS & RECEIPT SETTINGS */}
      {activeTab === "business" && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveSettings}
            className="xl:col-span-7 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-6 space-y-4"
          >
            <div className="border-b border-slate-800 pb-3">
              <h2 className="text-base font-bold text-white">
                Store Identity &amp; Tax Profile
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Applied across POS invoices, thermal receipts, and financial
                statements
              </p>
            </div>

            {loadingSettings ? (
              <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Loading settings...</span>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Company Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Currency Symbol
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      value={currencySymbol}
                      onChange={(e) => setCurrencySymbol(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-emerald-300 outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Default VAT Rate (%)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      value={defaultVatRate}
                      onChange={(e) => setDefaultVatRate(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Tax Registration No (BIN / TIN)
                    </label>
                    <input
                      type="text"
                      value={taxRegNo}
                      onChange={(e) => setTaxRegNo(e.target.value)}
                      placeholder="BIN-004812937-0102"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-xs text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Receipt Header
                  </label>
                  <textarea
                    rows={2}
                    value={receiptHeader}
                    onChange={(e) => setReceiptHeader(e.target.value)}
                    placeholder="CottonKing — Premium Everyday Essentials"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Receipt Footer
                  </label>
                  <textarea
                    rows={3}
                    value={receiptFooter}
                    onChange={(e) => setReceiptFooter(e.target.value)}
                    placeholder="Thank you for shopping at CottonKing! Exchange within 7 days with receipt."
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-5 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-950/40 disabled:opacity-60 cursor-pointer"
                  >
                    {savingSettings ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    <span>Save Settings</span>
                  </button>
                </div>
              </>
            )}
          </form>

          {/* LIVE MINI THERMAL RECEIPT PREVIEW */}
          <div className="xl:col-span-5 rounded-2xl border border-slate-800/90 bg-slate-900/70 p-6">
            <div className="mb-4 flex items-center gap-2">
              <Receipt className="h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-bold text-white">
                Live Thermal Receipt Preview
              </h2>
            </div>

            <div className="rounded-xl bg-slate-950/80 p-5 flex justify-center">
              <div className="w-full max-w-[270px] rounded-sm bg-white p-4 font-mono text-[11px] leading-[1.4] text-black shadow-xl">
                <div className="text-center border-b border-dashed border-black pb-2 mb-2">
                  <div className="text-sm font-bold uppercase tracking-wider">
                    {companyName || "CottonKing"}
                  </div>
                  {receiptHeader && (
                    <div className="text-[10px] mt-0.5 whitespace-pre-wrap">
                      {receiptHeader}
                    </div>
                  )}
                  <div className="text-[10px] font-semibold mt-0.5">
                    Mirpur Flagship Outlet (BR-01)
                  </div>
                  {taxRegNo && (
                    <div className="text-[10px]">BIN/TIN: {taxRegNo}</div>
                  )}
                </div>

                <div className="border-b border-dashed border-black pb-2 mb-2 text-[10px]">
                  <div className="flex justify-between">
                    <span>Invoice:</span>
                    <span className="font-bold">CK-20261227-0001</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Customer:</span>
                    <span>Walk-in Customer</span>
                  </div>
                </div>

                <div className="border-b border-dashed border-black pb-2 mb-2 text-[10px]">
                  <div className="font-semibold">
                    CottonKing Classic Stretch Boxer
                  </div>
                  <div className="flex justify-between">
                    <span>1 x {sampleSubtotal.toFixed(2)}</span>
                    <span>{sampleSubtotal.toFixed(2)}</span>
                  </div>
                </div>

                <div className="border-b border-dashed border-black pb-2 mb-2 space-y-0.5 text-[10px]">
                  <div className="flex justify-between">
                    <span>Subtotal:</span>
                    <span>
                      {currencySymbol || "৳"}
                      {sampleSubtotal.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>VAT ({previewVatRate.toFixed(2)}%):</span>
                    <span>
                      {currencySymbol || "৳"}
                      {sampleVat.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-xs border-t border-black pt-1">
                    <span>TOTAL:</span>
                    <span>
                      {currencySymbol || "৳"}
                      {sampleTotal.toFixed(2)}
                    </span>
                  </div>
                </div>

                <div className="text-center text-[10px] whitespace-pre-wrap">
                  {receiptFooter || "Thank you for shopping at CottonKing!"}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BRANCHES & WAREHOUSES */}
      {activeTab === "branches" && (
        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
          {branchesLoading ? (
            <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
              <span>Loading branches...</span>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4">Branch / Warehouse Name</th>
                    <th className="py-3 px-3">Type</th>
                    <th className="py-3 px-3">Contact</th>
                    <th className="py-3 px-3">Address</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-xs">
                  {branchList.map((branch) => (
                    <tr
                      key={branch.id}
                      className="hover:bg-slate-800/40 transition"
                    >
                      <td className="py-3.5 px-4 font-mono font-bold text-emerald-300">
                        {branch.code}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-white">
                        {branch.name}
                      </td>
                      <td className="py-3.5 px-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                            branch.branch_type === "WAREHOUSE"
                              ? "border-indigo-500/35 bg-indigo-500/15 text-indigo-300"
                              : "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                          }`}
                        >
                          {branch.branch_type === "WAREHOUSE" ? (
                            <Warehouse className="h-3 w-3" />
                          ) : (
                            <Store className="h-3 w-3" />
                          )}
                          {branch.branch_type}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-slate-300">
                        <div>{branch.phone || "—"}</div>
                        {branch.email && (
                          <div className="text-[10px] text-slate-400">
                            {branch.email}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-slate-400 max-w-[240px] truncate">
                        {branch.address || "—"}
                      </td>
                      <td className="py-3.5 px-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            branch.is_active
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-rose-500/15 text-rose-300"
                          }`}
                        >
                          {branch.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openEditBranch(branch)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 cursor-pointer"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ADD / EDIT BRANCH MODAL */}
      {branchModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editingBranch
                  ? `Edit Branch (${editingBranch.code})`
                  : "Add Branch / Warehouse"}
              </h2>
              <button
                type="button"
                onClick={() => setBranchModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {bError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{bError}</span>
              </div>
            )}

            <form onSubmit={handleSaveBranch} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Branch Code *
                  </label>
                  <input
                    type="text"
                    required
                    value={bCode}
                    onChange={(e) => setBCode(e.target.value)}
                    placeholder="BR-02 or WH-02"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs uppercase text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Branch Type *
                  </label>
                  <select
                    value={bType}
                    onChange={(e) => setBType(e.target.value as BranchType)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  >
                    <option value="OUTLET">Outlet</option>
                    <option value="WAREHOUSE">Warehouse</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Branch Name *
                </label>
                <input
                  type="text"
                  required
                  value={bName}
                  onChange={(e) => setBName(e.target.value)}
                  placeholder="e.g. Dhanmondi Flagship Outlet"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Phone
                  </label>
                  <input
                    type="text"
                    value={bPhone}
                    onChange={(e) => setBPhone(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={bEmail}
                    onChange={(e) => setBEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Address
                </label>
                <textarea
                  rows={2}
                  value={bAddress}
                  onChange={(e) => setBAddress(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bActive}
                  onChange={(e) => setBActive(e.target.checked)}
                />
                <span>Active location</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBranchModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {bSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Branch</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}

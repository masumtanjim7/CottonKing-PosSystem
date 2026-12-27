"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Banknote,
  Building2,
  CheckCircle2,
  Download,
  Edit3,
  Loader2,
  MapPin,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Store,
  Tag,
  Trash2,
  Users,
  X,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import CollectPaymentModal from "@/components/pos/CollectPaymentModal";
import api, { extractApiError, fetchAllPages } from "@/lib/api";
import { exportToCsv } from "@/lib/exportCsv";
import { formatBDT } from "@/lib/format";
import { useAuthStore } from "@/store/authStore";
import type {
  CustomerAPI,
  CustomerGroupAPI,
  CustomerOutletAPI,
  CustomerPaymentAPI,
  VendorAPI,
  VendorGroupAPI,
} from "@/types/pos";

type PartiesTab =
  | "customers"
  | "payments"
  | "customer-groups"
  | "vendors"
  | "vendor-groups";

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "error";
}

export default function PartiesPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);

  const [activeTab, setActiveTab] = useState<PartiesTab>("customers");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [customers, setCustomers] = useState<CustomerAPI[]>([]);
  const [customerGroups, setCustomerGroups] = useState<CustomerGroupAPI[]>([]);
  const [vendors, setVendors] = useState<VendorAPI[]>([]);
  const [vendorGroups, setVendorGroups] = useState<VendorGroupAPI[]>([]);
  const [payments, setPayments] = useState<CustomerPaymentAPI[]>([]);

  const [customerSearch, setCustomerSearch] = useState("");
  const [vendorSearch, setVendorSearch] = useState("");

  // Customer Modal
  const [custModalOpen, setCustModalOpen] = useState(false);
  const [editingCust, setEditingCust] = useState<CustomerAPI | null>(null);
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custEmail, setCustEmail] = useState("");
  const [custAddress, setCustAddress] = useState("");
  const [custBarcodePrefix, setCustBarcodePrefix] = useState("");
  const [custGroup, setCustGroup] = useState("");
  const [custPoints, setCustPoints] = useState("0");
  const [custActive, setCustActive] = useState(true);
  const [custSaving, setCustSaving] = useState(false);
  const [custError, setCustError] = useState<string | null>(null);

  // Manage Outlets Modal (B2B Showrooms)
  const [outletsModalCustomer, setOutletsModalCustomer] =
    useState<CustomerAPI | null>(null);
  const [editingOutlet, setEditingOutlet] = useState<CustomerOutletAPI | null>(
    null
  );
  const [oName, setOName] = useState("");
  const [oCode, setOCode] = useState("");
  const [oContact, setOContact] = useState("");
  const [oPhone, setOPhone] = useState("");
  const [oAddress, setOAddress] = useState("");
  const [oSaving, setOSaving] = useState(false);
  const [oError, setOError] = useState<string | null>(null);

  // Collect Payment Modal
  const [collectCustomer, setCollectCustomer] = useState<CustomerAPI | null>(
    null
  );

  // Customer Group Modal
  const [cgModalOpen, setCgModalOpen] = useState(false);
  const [editingCg, setEditingCg] = useState<CustomerGroupAPI | null>(null);
  const [cgName, setCgName] = useState("");
  const [cgDiscount, setCgDiscount] = useState("0.00");
  const [cgActive, setCgActive] = useState(true);
  const [cgSaving, setCgSaving] = useState(false);
  const [cgError, setCgError] = useState<string | null>(null);

  // Vendor Modal
  const [vendModalOpen, setVendModalOpen] = useState(false);
  const [editingVend, setEditingVend] = useState<VendorAPI | null>(null);
  const [vendName, setVendName] = useState("");
  const [vendCompany, setVendCompany] = useState("");
  const [vendPhone, setVendPhone] = useState("");
  const [vendEmail, setVendEmail] = useState("");
  const [vendAddress, setVendAddress] = useState("");
  const [vendGroup, setVendGroup] = useState("");
  const [vendActive, setVendActive] = useState(true);
  const [vendSaving, setVendSaving] = useState(false);
  const [vendError, setVendError] = useState<string | null>(null);

  // Vendor Group Modal
  const [vgModalOpen, setVgModalOpen] = useState(false);
  const [editingVg, setEditingVg] = useState<VendorGroupAPI | null>(null);
  const [vgName, setVgName] = useState("");
  const [vgActive, setVgActive] = useState(true);
  const [vgSaving, setVgSaving] = useState(false);
  const [vgError, setVgError] = useState<string | null>(null);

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

  const loadAllParties = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);
      try {
        const [custList, cgList, vendList, vgList, payList] = await Promise.all(
          [
            fetchAllPages<CustomerAPI>("/parties/customers/"),
            fetchAllPages<CustomerGroupAPI>("/parties/customer-groups/"),
            fetchAllPages<VendorAPI>("/parties/vendors/"),
            fetchAllPages<VendorGroupAPI>("/parties/vendor-groups/"),
            fetchAllPages<CustomerPaymentAPI>(
              "/transactions/customer-payments/"
            ),
          ]
        );
        setCustomers(custList);
        setCustomerGroups(cgList);
        setVendors(vendList);
        setVendorGroups(vgList);
        setPayments(payList);

        setOutletsModalCustomer((prev) =>
          prev ? custList.find((c) => c.id === prev.id) ?? null : null
        );
      } catch (err) {
        showToast(extractApiError(err, "Failed to load parties data."), "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!hasHydrated || !accessToken) return;
    let active = true;

    Promise.all([
      fetchAllPages<CustomerAPI>("/parties/customers/"),
      fetchAllPages<CustomerGroupAPI>("/parties/customer-groups/"),
      fetchAllPages<VendorAPI>("/parties/vendors/"),
      fetchAllPages<VendorGroupAPI>("/parties/vendor-groups/"),
      fetchAllPages<CustomerPaymentAPI>("/transactions/customer-payments/"),
    ])
      .then(([custList, cgList, vendList, vgList, payList]) => {
        if (!active) return;
        setCustomers(custList);
        setCustomerGroups(cgList);
        setVendors(vendList);
        setVendorGroups(vgList);
        setPayments(payList);
      })
      .catch((err) => {
        if (active) {
          showToast(extractApiError(err, "Failed to load parties."), "error");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, showToast]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.barcode_prefix && c.barcode_prefix.toLowerCase().includes(q)) ||
        (c.email && c.email.toLowerCase().includes(q)) ||
        (c.group_name && c.group_name.toLowerCase().includes(q))
    );
  }, [customers, customerSearch]);

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    if (!q) return vendors;
    return vendors.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.company_name.toLowerCase().includes(q) ||
        v.phone.toLowerCase().includes(q) ||
        (v.group_name && v.group_name.toLowerCase().includes(q))
    );
  }, [vendors, vendorSearch]);

  // ---- Customer CRUD ----
  function openCreateCustomer() {
    setEditingCust(null);
    setCustName("");
    setCustPhone("");
    setCustEmail("");
    setCustAddress("");
    setCustBarcodePrefix("");
    setCustGroup(customerGroups[0]?.id || "");
    setCustPoints("0");
    setCustActive(true);
    setCustError(null);
    setCustModalOpen(true);
  }

  function openEditCustomer(c: CustomerAPI) {
    setEditingCust(c);
    setCustName(c.name);
    setCustPhone(c.phone);
    setCustEmail(c.email || "");
    setCustAddress(c.address || "");
    setCustBarcodePrefix(c.barcode_prefix || "");
    setCustGroup(c.group || "");
    setCustPoints(String(c.loyalty_points));
    setCustActive(c.is_active);
    setCustError(null);
    setCustModalOpen(true);
  }

  async function handleSaveCustomer(e: FormEvent) {
    e.preventDefault();
    setCustError(null);
    if (!custName.trim() || !custPhone.trim()) {
      setCustError("Customer name and phone number are required.");
      return;
    }
    setCustSaving(true);
    const payload = {
      name: custName.trim(),
      phone: custPhone.trim(),
      email: custEmail.trim(),
      address: custAddress.trim(),
      barcode_prefix: custBarcodePrefix.trim(),
      group: custGroup || null,
      loyalty_points: Math.max(0, parseInt(custPoints, 10) || 0),
      is_active: custActive,
    };
    try {
      if (editingCust) {
        await api.patch(`/parties/customers/${editingCust.id}/`, payload);
        showToast(`Updated customer "${payload.name}".`);
      } else {
        await api.post("/parties/customers/", payload);
        showToast(`Added customer "${payload.name}".`);
      }
      setCustModalOpen(false);
      await loadAllParties(true);
    } catch (err) {
      setCustError(extractApiError(err, "Failed to save customer."));
    } finally {
      setCustSaving(false);
    }
  }

  // ---- Customer Outlets CRUD ----
  function openOutletsModal(customer: CustomerAPI) {
    setOutletsModalCustomer(customer);
    setEditingOutlet(null);
    setOName("");
    setOCode("");
    setOContact("");
    setOPhone("");
    setOAddress("");
    setOError(null);
  }

  function startEditOutlet(outlet: CustomerOutletAPI) {
    setEditingOutlet(outlet);
    setOName(outlet.name);
    setOCode(outlet.outlet_code || "");
    setOContact(outlet.contact_person || "");
    setOPhone(outlet.phone || "");
    setOAddress(outlet.address || "");
    setOError(null);
  }

  async function handleSaveOutlet(e: FormEvent) {
    e.preventDefault();
    if (!outletsModalCustomer) return;
    setOError(null);
    if (!oName.trim()) {
      setOError("Outlet / Showroom name is required.");
      return;
    }

    setOSaving(true);
    const payload = {
      customer: outletsModalCustomer.id,
      name: oName.trim(),
      outlet_code: oCode.trim().toUpperCase(),
      contact_person: oContact.trim(),
      phone: oPhone.trim(),
      address: oAddress.trim(),
      is_active: true,
    };
    try {
      if (editingOutlet) {
        await api.patch(
          `/parties/customer-outlets/${editingOutlet.id}/`,
          payload
        );
        showToast(`Updated outlet "${payload.name}".`);
      } else {
        await api.post("/parties/customer-outlets/", payload);
        showToast(`Added outlet "${payload.name}".`);
      }
      setEditingOutlet(null);
      setOName("");
      setOCode("");
      setOContact("");
      setOPhone("");
      setOAddress("");
      await loadAllParties(true);
    } catch (err) {
      setOError(extractApiError(err, "Failed to save customer outlet."));
    } finally {
      setOSaving(false);
    }
  }

  async function handleDeleteOutlet(outlet: CustomerOutletAPI) {
    if (!window.confirm(`Remove outlet "${outlet.name}"?`)) return;
    try {
      await api.delete(`/parties/customer-outlets/${outlet.id}/`);
      showToast(`Removed outlet "${outlet.name}".`);
      await loadAllParties(true);
    } catch (err) {
      showToast(extractApiError(err, "Failed to remove outlet."), "error");
    }
  }

  // ---- Customer Group CRUD ----
  function openCreateCg() {
    setEditingCg(null);
    setCgName("");
    setCgDiscount("0.00");
    setCgActive(true);
    setCgError(null);
    setCgModalOpen(true);
  }

  function openEditCg(g: CustomerGroupAPI) {
    setEditingCg(g);
    setCgName(g.name);
    setCgDiscount(g.default_discount_percent);
    setCgActive(g.is_active);
    setCgError(null);
    setCgModalOpen(true);
  }

  async function handleSaveCg(e: FormEvent) {
    e.preventDefault();
    setCgError(null);
    if (!cgName.trim()) {
      setCgError("Group name is required.");
      return;
    }
    const disc = Number(cgDiscount);
    if (!Number.isFinite(disc) || disc < 0 || disc > 100) {
      setCgError("Discount percent must be between 0 and 100.");
      return;
    }
    setCgSaving(true);
    const payload = {
      name: cgName.trim(),
      default_discount_percent: disc.toFixed(2),
      is_active: cgActive,
    };
    try {
      if (editingCg) {
        await api.patch(`/parties/customer-groups/${editingCg.id}/`, payload);
        showToast(`Updated customer group "${payload.name}".`);
      } else {
        await api.post("/parties/customer-groups/", payload);
        showToast(`Created customer group "${payload.name}".`);
      }
      setCgModalOpen(false);
      await loadAllParties(true);
    } catch (err) {
      setCgError(extractApiError(err, "Failed to save customer group."));
    } finally {
      setCgSaving(false);
    }
  }

  async function handleDeleteCg(g: CustomerGroupAPI) {
    if (!window.confirm(`Delete customer group "${g.name}"?`)) return;
    try {
      await api.delete(`/parties/customer-groups/${g.id}/`);
      showToast(`Deleted customer group "${g.name}".`);
      await loadAllParties(true);
    } catch (err) {
      showToast(
        extractApiError(err, "Failed to delete customer group."),
        "error"
      );
    }
  }

  // ---- Vendor CRUD ----
  function openCreateVendor() {
    setEditingVend(null);
    setVendName("");
    setVendCompany("");
    setVendPhone("");
    setVendEmail("");
    setVendAddress("");
    setVendGroup(vendorGroups[0]?.id || "");
    setVendActive(true);
    setVendError(null);
    setVendModalOpen(true);
  }

  function openEditVendor(v: VendorAPI) {
    setEditingVend(v);
    setVendName(v.name);
    setVendCompany(v.company_name || "");
    setVendPhone(v.phone);
    setVendEmail(v.email || "");
    setVendAddress(v.address || "");
    setVendGroup(v.group || "");
    setVendActive(v.is_active);
    setVendError(null);
    setVendModalOpen(true);
  }

  async function handleSaveVendor(e: FormEvent) {
    e.preventDefault();
    setVendError(null);
    if (!vendName.trim() || !vendPhone.trim()) {
      setVendError("Vendor name and phone number are required.");
      return;
    }
    setVendSaving(true);
    const payload = {
      name: vendName.trim(),
      company_name: vendCompany.trim(),
      phone: vendPhone.trim(),
      email: vendEmail.trim(),
      address: vendAddress.trim(),
      group: vendGroup || null,
      is_active: vendActive,
    };
    try {
      if (editingVend) {
        await api.patch(`/parties/vendors/${editingVend.id}/`, payload);
        showToast(`Updated vendor "${payload.name}".`);
      } else {
        await api.post("/parties/vendors/", payload);
        showToast(`Added vendor "${payload.name}".`);
      }
      setVendModalOpen(false);
      await loadAllParties(true);
    } catch (err) {
      setVendError(extractApiError(err, "Failed to save vendor."));
    } finally {
      setVendSaving(false);
    }
  }

  // ---- Vendor Group CRUD ----
  function openCreateVg() {
    setEditingVg(null);
    setVgName("");
    setVgActive(true);
    setVgError(null);
    setVgModalOpen(true);
  }

  function openEditVg(g: VendorGroupAPI) {
    setEditingVg(g);
    setVgName(g.name);
    setVgActive(g.is_active);
    setVgError(null);
    setVgModalOpen(true);
  }

  async function handleSaveVg(e: FormEvent) {
    e.preventDefault();
    setVgError(null);
    if (!vgName.trim()) {
      setVgError("Vendor group name is required.");
      return;
    }
    setVgSaving(true);
    const payload = {
      name: vgName.trim(),
      is_active: vgActive,
    };
    try {
      if (editingVg) {
        await api.patch(`/parties/vendor-groups/${editingVg.id}/`, payload);
        showToast(`Updated vendor group "${payload.name}".`);
      } else {
        await api.post("/parties/vendor-groups/", payload);
        showToast(`Created vendor group "${payload.name}".`);
      }
      setVgModalOpen(false);
      await loadAllParties(true);
    } catch (err) {
      setVgError(extractApiError(err, "Failed to save vendor group."));
    } finally {
      setVgSaving(false);
    }
  }

  async function handleDeleteVg(g: VendorGroupAPI) {
    if (!window.confirm(`Delete vendor group "${g.name}"?`)) return;
    try {
      await api.delete(`/parties/vendor-groups/${g.id}/`);
      showToast(`Deleted vendor group "${g.name}".`);
      await loadAllParties(true);
    } catch (err) {
      showToast(extractApiError(err, "Failed to delete vendor group."), "error");
    }
  }

  return (
    <AppShell
      title="Customers & Vendors"
      subtitle="B2B wholesale clients (Shwapno, Meena Bazar, Arogga), Dhaka showrooms, due collection, and mills"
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

      {/* Tabs & Primary CTA */}
      <div className="mb-6 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-2xl border border-slate-800 bg-slate-900/80 p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab("customers")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "customers"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Customers ({customers.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("payments")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "payments"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Receipt className="h-3.5 w-3.5" />
            <span>Payment Collections ({payments.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("customer-groups")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "customer-groups"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            <span>Customer Groups</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("vendors")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "vendors"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            <span>Vendors ({vendors.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("vendor-groups")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "vendor-groups"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            <span>Vendor Groups</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAllParties(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-emerald-400 ${
                refreshing ? "animate-spin" : ""
              }`}
            />
            <span>Refresh</span>
          </button>

          {activeTab === "customers" && (
            <>
              <button
                type="button"
                disabled={filteredCustomers.length === 0}
                onClick={() =>
                  exportToCsv(
                    "cottonking-customer-due-ledger.csv",
                    [
                      "Customer Name",
                      "Barcode Prefix",
                      "Phone",
                      "Email",
                      "Group",
                      "Outlets Count",
                      "Loyalty Points",
                      "Total Due Balance (৳)",
                      "Status",
                    ],
                    filteredCustomers.map((c) => [
                      c.name,
                      c.barcode_prefix || "",
                      c.phone,
                      c.email || "",
                      c.group_name || "",
                      c.outlets?.length ?? 0,
                      c.loyalty_points,
                      c.credit_balance,
                      c.is_active ? "Active" : "Inactive",
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3.5 py-2 text-xs font-semibold text-emerald-300 disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export Excel (CSV)</span>
              </button>
              <button
                type="button"
                onClick={openCreateCustomer}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Customer</span>
              </button>
            </>
          )}
          {activeTab === "customer-groups" && (
            <button
              type="button"
              onClick={openCreateCg}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Customer Group</span>
            </button>
          )}
          {activeTab === "vendors" && (
            <button
              type="button"
              onClick={openCreateVendor}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Vendor</span>
            </button>
          )}
          {activeTab === "vendor-groups" && (
            <button
              type="button"
              onClick={openCreateVg}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Vendor Group</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: B2B & RETAIL CUSTOMERS */}
      {activeTab === "customers" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4">
            <div className="relative max-w-md">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Search B2B clients or customers by name, phone, or group..."
                className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-4 py-2.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            {loading ? (
              <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Loading B2B clients &amp; customers...</span>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-3 px-4">Client / Customer</th>
                      <th className="py-3 px-3">Phone</th>
                      <th className="py-3 px-3">Group</th>
                      <th className="py-3 px-3 text-center">Outlets</th>
                      <th className="py-3 px-3 text-right">Total Due (&#2547;)</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {filteredCustomers.map((c) => {
                      const outletCount = c.outlets?.length ?? 0;
                      const dueAmount = Number(c.credit_balance) || 0;

                      return (
                        <tr
                          key={c.id}
                          className="hover:bg-slate-800/40 transition"
                        >
                          <td className="py-3.5 px-4">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="font-semibold text-white">
                                {c.name}
                              </p>
                              {c.barcode_prefix && (
                                <span
                                  title="Client Barcode Prefix"
                                  className="rounded-md border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300"
                                >
                                  Prefix: {c.barcode_prefix}
                                </span>
                              )}
                            </div>
                            {c.email && (
                              <p className="text-[11px] text-slate-400">
                                {c.email}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-3 font-mono text-slate-200">
                            {c.phone}
                          </td>
                          <td className="py-3.5 px-3">
                            {c.group_name ? (
                              <span className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-emerald-300">
                                {c.group_name}
                                {c.group_discount_percent &&
                                Number(c.group_discount_percent) > 0
                                  ? ` (${c.group_discount_percent}%)`
                                  : ""}
                              </span>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                          <td className="py-3.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => openOutletsModal(c)}
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-bold transition cursor-pointer ${
                                outletCount > 0
                                  ? "border-sky-500/35 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25"
                                  : "border-slate-700 bg-slate-800 text-slate-400 hover:text-white"
                              }`}
                            >
                              <Store className="h-3 w-3" />
                              <span>{outletCount}</span>
                            </button>
                          </td>
                          <td className="py-3.5 px-3 text-right">
                            <span
                              className={`inline-flex rounded-lg border px-2.5 py-0.5 font-mono font-bold ${
                                dueAmount > 0
                                  ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                                  : "border-slate-800 bg-slate-900 text-slate-400"
                              }`}
                            >
                              {formatBDT(dueAmount)}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openOutletsModal(c)}
                                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-sky-300 cursor-pointer"
                              >
                                <MapPin className="h-3 w-3" />
                                <span>Manage Outlets</span>
                              </button>

                              {dueAmount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setCollectCustomer(c)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 cursor-pointer"
                                >
                                  <Banknote className="h-3 w-3" />
                                  <span>Collect Payment</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => openEditCustomer(c)}
                                className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 p-1.5 text-slate-300 hover:text-white cursor-pointer"
                                title="Edit Customer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PAYMENT COLLECTIONS */}
      {activeTab === "payments" && (
        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
          {payments.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <Banknote className="mx-auto h-9 w-9 text-slate-600 mb-2" />
              <p className="text-sm font-medium text-slate-300">
                No B2B due payment receipts collected yet
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Collect installments from customers with due balances on the
                Customers tab or Sales History.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">Receipt #</th>
                    <th className="py-3 px-3">Customer</th>
                    <th className="py-3 px-3">Invoice Ref</th>
                    <th className="py-3 px-3">Method &amp; Ref</th>
                    <th className="py-3 px-3 text-right">Amount</th>
                    <th className="py-3 px-4">Date &amp; By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-xs">
                  {payments.map((pay) => (
                    <tr
                      key={pay.id}
                      className="hover:bg-slate-800/40 transition"
                    >
                      <td className="py-3.5 px-4 font-mono font-bold text-emerald-300">
                        {pay.receipt_number}
                      </td>
                      <td className="py-3.5 px-3">
                        <p className="font-semibold text-white">
                          {pay.customer_name}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400">
                          {pay.customer_phone}
                        </p>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-sky-300">
                        {pay.sale_invoice_number || "General Account"}
                      </td>
                      <td className="py-3.5 px-3">
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-200">
                          {pay.method}
                        </span>
                        {pay.reference_no && (
                          <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                            {pay.reference_no}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-bold text-emerald-400">
                        {formatBDT(pay.amount)}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-400 whitespace-nowrap">
                        {pay.payment_date}
                        {pay.received_by_username
                          ? ` • ${pay.received_by_username}`
                          : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CUSTOMER GROUPS */}
      {activeTab === "customer-groups" && (
        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">Group Name</th>
                  <th className="py-3 px-4 text-right">Default Discount %</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-xs">
                {customerGroups.map((g) => (
                  <tr key={g.id} className="hover:bg-slate-800/40 transition">
                    <td className="py-3.5 px-4 font-semibold text-white">
                      {g.name}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-semibold text-emerald-300">
                      {g.default_discount_percent}%
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          g.is_active
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {g.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditCg(g)}
                          className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteCg(g)}
                          className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: VENDORS */}
      {activeTab === "vendors" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4">
            <div className="relative max-w-md">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={vendorSearch}
                onChange={(e) => setVendorSearch(e.target.value)}
                placeholder="Search vendors by name, company, or phone..."
                className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-4 py-2.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">Vendor Name</th>
                    <th className="py-3 px-4">Company</th>
                    <th className="py-3 px-4">Phone</th>
                    <th className="py-3 px-4">Group</th>
                    <th className="py-3 px-4 text-right">Payable Balance</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-xs">
                  {filteredVendors.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-800/40 transition">
                      <td className="py-3.5 px-4 font-semibold text-white">
                        {v.name}
                      </td>
                      <td className="py-3.5 px-4 text-slate-300">
                        {v.company_name || "—"}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-200">
                        {v.phone}
                      </td>
                      <td className="py-3.5 px-4">
                        {v.group_name ? (
                          <span className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-sky-300">
                            {v.group_name}
                          </span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td
                        className={`py-3.5 px-4 text-right font-mono font-bold ${
                          Number(v.payable_balance) > 0
                            ? "text-rose-300"
                            : "text-emerald-300"
                        }`}
                      >
                        {formatBDT(v.payable_balance)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openEditVendor(v)}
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
          </div>
        </div>
      )}

      {/* TAB 5: VENDOR GROUPS */}
      {activeTab === "vendor-groups" && (
        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">Vendor Group Name</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-xs">
                {vendorGroups.map((g) => (
                  <tr key={g.id} className="hover:bg-slate-800/40 transition">
                    <td className="py-3.5 px-4 font-semibold text-white">
                      {g.name}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          g.is_active
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {g.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditVg(g)}
                          className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteVg(g)}
                          className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MANAGE CLIENT OUTLETS / SHOWROOMS MODAL */}
      {outletsModalCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl max-h-[92vh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-white">
                  Showrooms &amp; Outlets — {outletsModalCustomer.name}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Manage delivery destinations used for B2B wholesale billing
                  &amp; Delivery Chalans
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOutletsModalCustomer(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Existing Outlets List */}
            <div className="space-y-2">
              {!outletsModalCustomer.outlets ||
              outletsModalCustomer.outlets.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-800 p-5 text-center text-xs text-slate-500">
                  No showrooms/outlets registered for {outletsModalCustomer.name}{" "}
                  yet. Add one below.
                </p>
              ) : (
                outletsModalCustomer.outlets.map((outlet) => (
                  <div
                    key={outlet.id}
                    className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 text-xs">
                      <p className="font-semibold text-white">
                        {outlet.name}
                        {outlet.outlet_code && (
                          <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                            {outlet.outlet_code}
                          </span>
                        )}
                      </p>
                      <p className="text-slate-400 mt-0.5">
                        {outlet.address || "No address set"}
                      </p>
                      {(outlet.contact_person || outlet.phone) && (
                        <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                          {outlet.contact_person}
                          {outlet.contact_person && outlet.phone ? " • " : ""}
                          {outlet.phone}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditOutlet(outlet)}
                        className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteOutlet(outlet)}
                        className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Add / Edit Outlet Form */}
            <form
              onSubmit={handleSaveOutlet}
              className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  {editingOutlet
                    ? `Editing: ${editingOutlet.name}`
                    : "Add New Showroom / Outlet"}
                </h3>
                {editingOutlet && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingOutlet(null);
                      setOName("");
                      setOCode("");
                      setOContact("");
                      setOPhone("");
                      setOAddress("");
                    }}
                    className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                  >
                    Reset to Add
                  </button>
                )}
              </div>

              {oError && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{oError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Outlet Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={oName}
                    onChange={(e) => setOName(e.target.value)}
                    placeholder="e.g. Shwapno Mirpur 10"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Outlet Code
                  </label>
                  <input
                    type="text"
                    value={oCode}
                    onChange={(e) => setOCode(e.target.value)}
                    placeholder="SHW-MRP10"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs uppercase text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Contact Person
                  </label>
                  <input
                    type="text"
                    value={oContact}
                    onChange={(e) => setOContact(e.target.value)}
                    placeholder="Branch Manager name"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Phone
                  </label>
                  <input
                    type="text"
                    value={oPhone}
                    onChange={(e) => setOPhone(e.target.value)}
                    placeholder="+88017..."
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Delivery Address *
                </label>
                <input
                  type="text"
                  required
                  value={oAddress}
                  onChange={(e) => setOAddress(e.target.value)}
                  placeholder="Full showroom street address in Dhaka"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={oSaving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {oSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{editingOutlet ? "Update Outlet" : "Add Outlet"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* COLLECT B2B PAYMENT MODAL */}
      {collectCustomer && (
        <CollectPaymentModal
          customerId={collectCustomer.id}
          customerName={collectCustomer.name}
          currentDue={Number(collectCustomer.credit_balance) || 0}
          onClose={() => setCollectCustomer(null)}
          onSuccess={(payment) => {
            setCollectCustomer(null);
            showToast(
              `Recorded payment ${payment.receipt_number} (${formatBDT(payment.amount)}) and posted to accounting.`
            );
            void loadAllParties(true);
          }}
        />
      )}

      {/* CUSTOMER MODAL */}
      {custModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editingCust ? "Edit Customer" : "Add Customer"}
              </h2>
              <button
                type="button"
                onClick={() => setCustModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {custError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{custError}</span>
              </div>
            )}
            <form onSubmit={handleSaveCustomer} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Name *
                </label>
                <input
                  type="text"
                  required
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Phone *
                  </label>
                  <input
                    type="text"
                    required
                    value={custPhone}
                    onChange={(e) => setCustPhone(e.target.value)}
                    placeholder="+88017..."
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={custEmail}
                    onChange={(e) => setCustEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Customer Group
                  </label>
                  <select
                    value={custGroup}
                    onChange={(e) => setCustGroup(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  >
                    <option value="">None</option>
                    {customerGroups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Barcode Prefix
                  </label>
                  <input
                    type="text"
                    maxLength={10}
                    value={custBarcodePrefix}
                    onChange={(e) => setCustBarcodePrefix(e.target.value)}
                    placeholder="e.g. 33, 55, 77"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-emerald-300 placeholder:text-slate-600 outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Loyalty Points
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={custPoints}
                    onChange={(e) => setCustPoints(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Head Office Address
                </label>
                <input
                  type="text"
                  value={custAddress}
                  onChange={(e) => setCustAddress(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={custActive}
                  onChange={(e) => setCustActive(e.target.checked)}
                />
                <span>Active</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCustModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={custSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {custSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Customer</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CUSTOMER GROUP MODAL */}
      {cgModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editingCg ? "Edit Customer Group" : "Add Customer Group"}
              </h2>
              <button
                type="button"
                onClick={() => setCgModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {cgError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{cgError}</span>
              </div>
            )}
            <form onSubmit={handleSaveCg} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Group Name *
                </label>
                <input
                  type="text"
                  required
                  value={cgName}
                  onChange={(e) => setCgName(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Default Discount (%)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={cgDiscount}
                  onChange={(e) => setCgDiscount(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cgActive}
                  onChange={(e) => setCgActive(e.target.checked)}
                />
                <span>Active</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCgModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={cgSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {cgSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Group</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VENDOR MODAL */}
      {vendModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editingVend ? "Edit Vendor" : "Add Vendor"}
              </h2>
              <button
                type="button"
                onClick={() => setVendModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {vendError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{vendError}</span>
              </div>
            )}
            <form onSubmit={handleSaveVendor} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Contact Name *
                </label>
                <input
                  type="text"
                  required
                  value={vendName}
                  onChange={(e) => setVendName(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Company Name
                </label>
                <input
                  type="text"
                  value={vendCompany}
                  onChange={(e) => setVendCompany(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Phone *
                  </label>
                  <input
                    type="text"
                    required
                    value={vendPhone}
                    onChange={(e) => setVendPhone(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={vendEmail}
                    onChange={(e) => setVendEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Vendor Group
                </label>
                <select
                  value={vendGroup}
                  onChange={(e) => setVendGroup(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                >
                  <option value="">None</option>
                  {vendorGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Address
                </label>
                <input
                  type="text"
                  value={vendAddress}
                  onChange={(e) => setVendAddress(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={vendActive}
                  onChange={(e) => setVendActive(e.target.checked)}
                />
                <span>Active</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVendModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={vendSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {vendSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Vendor</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VENDOR GROUP MODAL */}
      {vgModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editingVg ? "Edit Vendor Group" : "Add Vendor Group"}
              </h2>
              <button
                type="button"
                onClick={() => setVgModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {vgError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{vgError}</span>
              </div>
            )}
            <form onSubmit={handleSaveVg} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Group Name *
                </label>
                <input
                  type="text"
                  required
                  value={vgName}
                  onChange={(e) => setVgName(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={vgActive}
                  onChange={(e) => setVgActive(e.target.checked)}
                />
                <span>Active</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVgModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={vgSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {vgSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Group</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}

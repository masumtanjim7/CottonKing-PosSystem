"use client";

import { FormEvent, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  KeyRound,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  UserCog,
  X,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import CredentialShareModal, {
  type ShareableCredentials,
} from "@/components/staff/CredentialShareModal";
import api, { extractApiError, fetchAllPages } from "@/lib/api";
import { isSuperAdmin, useAuthStore } from "@/store/authStore";
import type {
  AttendanceSheetResponse,
  AttendanceStatus,
  StaffMemberAPI,
  StaffResetPasswordResponse,
  StaffRole,
} from "@/types/pos";

type StaffTab = "directory" | "attendance-sheet";

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "error";
}

interface BulkAttendanceRow {
  staff_id: string;
  staff_name: string;
  role: StaffRole;
  status: AttendanceStatus;
  check_in_time: string;
  check_out_time: string;
  notes: string;
}

const STAFF_ROLES: StaffRole[] = [
  "SUPERADMIN",
  "ADMIN",
  "MANAGER",
  "ACCOUNTANT",
  "CASHIER",
];

const ROLE_STYLES: Record<StaffRole, string> = {
  SUPERADMIN: "border-purple-500/35 bg-purple-500/15 text-purple-300",
  ADMIN: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
  MANAGER: "border-sky-500/35 bg-sky-500/15 text-sky-300",
  ACCOUNTANT: "border-amber-500/35 bg-amber-500/15 text-amber-300",
  CASHIER: "border-slate-600/60 bg-slate-800 text-slate-200",
};

const ATT_STATUS_META: Record<
  AttendanceStatus,
  { short: string; label: string; pill: string }
> = {
  PRESENT: {
    short: "P",
    label: "Present",
    pill: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
  },
  ABSENT: {
    short: "A",
    label: "Absent",
    pill: "bg-rose-500/20 text-rose-300 border-rose-500/40",
  },
  LATE: {
    short: "L",
    label: "Late",
    pill: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  },
  HALF_DAY: {
    short: "H",
    label: "Half Day",
    pill: "bg-sky-500/20 text-sky-300 border-sky-500/40",
  },
  LEAVE: {
    short: "LV",
    label: "Leave",
    pill: "bg-purple-500/20 text-purple-300 border-purple-500/40",
  },
};

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const emptySubscribe = () => () => {};
function getClientToday(): string {
  return todayIso();
}
function getServerToday(): string {
  return "";
}

function extractTimeHHMM(isoDt: string | null | undefined): string {
  if (!isoDt) return "";
  const dt = new Date(isoDt);
  if (Number.isNaN(dt.getTime())) return "";
  return `${String(dt.getHours()).padStart(2, "0")}:${String(
    dt.getMinutes()
  ).padStart(2, "0")}`;
}

function combineDateAndTime(dateStr: string, timeStr: string): string | null {
  if (!timeStr.trim()) return null;
  const dt = new Date(`${dateStr}T${timeStr}:00`);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

export default function StaffPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const user = useAuthStore((s) => s.user);
  const staffProfile = useAuthStore((s) => s.staffProfile);
  const selectedBranch = useAuthStore((s) => s.selectedBranch);

  const superAdmin = isSuperAdmin(user, staffProfile);

  const clientToday = useSyncExternalStore(
    emptySubscribe,
    getClientToday,
    getServerToday
  );

  const [activeTab, setActiveTab] = useState<StaffTab>("directory");
  const [refreshing, setRefreshing] = useState(false);

  // Staff Directory state
  const [staffList, setStaffList] = useState<StaffMemberAPI[]>([]);
  const [staffLoading, setStaffLoading] = useState(true);
  const [staffAccessDenied, setStaffAccessDenied] = useState(false);

  // SuperAdmin Monthly Attendance Sheet state
  const [customMonth, setCustomMonth] = useState<string | null>(null);
  const selectedMonth =
    customMonth ?? (clientToday ? clientToday.slice(0, 7) : "");
  const [sheet, setSheet] = useState<AttendanceSheetResponse | null>(null);
  const [sheetLoading, setSheetLoading] = useState(false);

  // Bulk Mark Daily Attendance Modal
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkDate, setBulkDate] = useState("");
  const [bulkRows, setBulkRows] = useState<BulkAttendanceRow[]>([]);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);

  // Add / Edit Staff Modal
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMemberAPI | null>(null);
  const [fUsername, setFUsername] = useState("");
  const [fPassword, setFPassword] = useState("");
  const [fShowPasswordText, setFShowPasswordText] = useState(false);
  const [fMustChangePassword, setFMustChangePassword] = useState(false);
  const [fFirstName, setFFirstName] = useState("");
  const [fLastName, setFLastName] = useState("");
  const [fEmail, setFEmail] = useState("");
  const [fRole, setFRole] = useState<StaffRole>("CASHIER");
  const [fPhone, setFPhone] = useState("");
  const [fEmpCode, setFEmpCode] = useState("");
  const [fPosPin, setFPosPin] = useState("");
  const [fActive, setFActive] = useState(true);
  const [fSaving, setFSaving] = useState(false);
  const [fError, setFError] = useState<string | null>(null);

  // SuperAdmin Credential Share & Row Action State
  const [shareCreds, setShareCreds] = useState<ShareableCredentials | null>(
    null
  );
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);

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

  const loadStaff = useCallback(async () => {
    try {
      const list = await fetchAllPages<StaffMemberAPI>("/core/staff/");
      setStaffList(list);
      setStaffAccessDenied(false);
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response
        ?.status;
      if (status === 403) {
        setStaffAccessDenied(true);
      } else {
        showToast(extractApiError(err, "Failed to load staff directory."), "error");
      }
    }
  }, [showToast]);

  const loadAttendanceSheet = useCallback(async () => {
    if (!superAdmin || !selectedMonth) return;
    const { data } = await api.get<AttendanceSheetResponse>(
      "/core/attendance/sheet/",
      { params: { month: selectedMonth } }
    );
    setSheet(data);
  }, [superAdmin, selectedMonth]);

  useEffect(() => {
    if (!hasHydrated || !accessToken) return;
    let active = true;

    fetchAllPages<StaffMemberAPI>("/core/staff/")
      .then((list) => {
        if (!active) return;
        setStaffList(list);
        setStaffAccessDenied(false);
      })
      .catch((err) => {
        if (!active) return;
        const status = (err as { response?: { status?: number } })?.response
          ?.status;
        if (status === 403) {
          setStaffAccessDenied(true);
        } else {
          showToast(
            extractApiError(err, "Failed to load staff directory."),
            "error"
          );
        }
      })
      .finally(() => {
        if (active) setStaffLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, showToast]);

  useEffect(() => {
    if (
      !hasHydrated ||
      !accessToken ||
      !superAdmin ||
      activeTab !== "attendance-sheet" ||
      !selectedMonth
    ) {
      return;
    }
    let active = true;

    api
      .get<AttendanceSheetResponse>("/core/attendance/sheet/", {
        params: { month: selectedMonth },
      })
      .then(({ data }) => {
        if (active) setSheet(data);
      })
      .catch((err) => {
        if (active) {
          showToast(
            extractApiError(err, "Failed to load monthly attendance sheet."),
            "error"
          );
        }
      })
      .finally(() => {
        if (active) setSheetLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, superAdmin, activeTab, selectedMonth, showToast]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      if (activeTab === "directory") await loadStaff();
      if (activeTab === "attendance-sheet") await loadAttendanceSheet();
    } catch (err) {
      showToast(extractApiError(err, "Refresh failed."), "error");
    } finally {
      setRefreshing(false);
    }
  }

  function openBulkMarkModal(targetDate?: string) {
    const dateToMark = targetDate || clientToday || todayIso();
    setBulkDate(dateToMark);
    setBulkError(null);

    const employeesSource = sheet?.employees || [];
    const rows: BulkAttendanceRow[] =
      employeesSource.length > 0
        ? employeesSource.map((emp) => {
            const existing = emp.days[dateToMark];
            return {
              staff_id: emp.staff_id,
              staff_name: emp.staff_name,
              role: emp.role,
              status: existing?.status || "PRESENT",
              check_in_time: extractTimeHHMM(existing?.check_in) || "09:30",
              check_out_time: extractTimeHHMM(existing?.check_out) || "",
              notes: existing?.notes || "",
            };
          })
        : staffList
            .filter((s) => s.is_active)
            .map((s) => ({
              staff_id: s.id,
              staff_name:
                `${s.user.first_name} ${s.user.last_name}`.trim() ||
                s.user.username,
              role: s.role,
              status: "PRESENT",
              check_in_time: "09:30",
              check_out_time: "",
              notes: "",
            }));

    setBulkRows(rows);
    setBulkModalOpen(true);
  }

  function updateBulkRow(
    staffId: string,
    patch: Partial<BulkAttendanceRow>
  ) {
    setBulkRows((prev) =>
      prev.map((row) =>
        row.staff_id === staffId ? { ...row, ...patch } : row
      )
    );
  }

  async function handleBulkSubmit(e: FormEvent) {
    e.preventDefault();
    if (!bulkDate || bulkRows.length === 0) return;
    setBulkError(null);
    setBulkSaving(true);

    try {
      const entries = bulkRows.map((row) => {
        const isAbsentOrLeave =
          row.status === "ABSENT" || row.status === "LEAVE";
        return {
          staff: row.staff_id,
          status: row.status,
          check_in: isAbsentOrLeave
            ? null
            : combineDateAndTime(bulkDate, row.check_in_time),
          check_out: isAbsentOrLeave
            ? null
            : combineDateAndTime(bulkDate, row.check_out_time),
          notes: row.notes.trim(),
        };
      });

      const { data } = await api.post<{ updated_count: number }>(
        "/core/attendance/bulk-mark/",
        {
          date: bulkDate,
          branch: selectedBranch?.id || null,
          entries,
        }
      );

      setBulkModalOpen(false);
      showToast(
        `Saved attendance for ${data.updated_count} employee(s) on ${bulkDate}.`
      );
      if (bulkDate.slice(0, 7) !== selectedMonth) {
        setCustomMonth(bulkDate.slice(0, 7));
      } else {
        await loadAttendanceSheet();
      }
    } catch (err) {
      setBulkError(extractApiError(err, "Failed to submit daily attendance."));
    } finally {
      setBulkSaving(false);
    }
  }

  function openCreateStaffModal() {
    setEditingStaff(null);
    setFUsername("");
    setFPassword("");
    setFShowPasswordText(false);
    setFMustChangePassword(false);
    setFFirstName("");
    setFLastName("");
    setFEmail("");
    setFRole("CASHIER");
    setFPhone("");
    setFEmpCode("");
    setFPosPin("");
    setFActive(true);
    setFError(null);
    setStaffModalOpen(true);
  }

  function handleGenerateTempPassword() {
    const num = Math.floor(1000 + Math.random() * 9000);
    setFPassword(`CK@${num}`);
    setFShowPasswordText(true);
    setFMustChangePassword(true);
  }

  function openEditStaffModal(member: StaffMemberAPI) {
    setEditingStaff(member);
    setFUsername(member.user.username);
    setFPassword("");
    setFShowPasswordText(false);
    setFMustChangePassword(Boolean(member.must_change_password));
    setFFirstName(member.user.first_name || "");
    setFLastName(member.user.last_name || "");
    setFEmail(member.user.email || "");
    setFRole(member.role);
    setFPhone(member.phone || "");
    setFEmpCode(member.employee_code || "");
    setFPosPin("");
    setFActive(member.is_active);
    setFError(null);
    setStaffModalOpen(true);
  }

  async function handleResetStaffPassword(member: StaffMemberAPI) {
    const displayName =
      member.full_name ||
      `${member.user.first_name} ${member.user.last_name}`.trim() ||
      member.user.username;
    if (
      !window.confirm(
        `Reset password for ${displayName} (@${member.user.username})? A new temporary password will be generated and they will be forced to change it on next login.`
      )
    ) {
      return;
    }

    setRowBusyId(member.id);
    try {
      const { data } = await api.post<StaffResetPasswordResponse>(
        `/core/staff/${member.id}/reset-password/`
      );
      setShareCreds({
        full_name: data.full_name,
        role: data.role,
        username: data.username,
        phone: data.phone,
        temp_password: data.temp_password,
        isReset: true,
      });
      await loadStaff();
      window.dispatchEvent(new Event("cottonking:notifications-changed"));
    } catch (err) {
      showToast(extractApiError(err, "Failed to reset staff password."), "error");
    } finally {
      setRowBusyId(null);
    }
  }

  async function handleToggleStaffActive(member: StaffMemberAPI) {
    if (member.user.id === user?.id) return;
    const displayName =
      member.full_name ||
      `${member.user.first_name} ${member.user.last_name}`.trim() ||
      member.user.username;
    const actionWord = member.is_active ? "deactivate" : "reactivate";
    if (
      !window.confirm(
        `Are you sure you want to ${actionWord} ${displayName} (@${member.user.username})?`
      )
    ) {
      return;
    }

    setRowBusyId(member.id);
    try {
      const { data } = await api.post<StaffMemberAPI>(
        `/core/staff/${member.id}/toggle-active/`
      );
      showToast(
        `${displayName} is now ${data.is_active ? "Active" : "Inactive"}.`
      );
      await loadStaff();
    } catch (err) {
      showToast(
        extractApiError(err, "Failed to update staff active status."),
        "error"
      );
    } finally {
      setRowBusyId(null);
    }
  }

  async function handleSaveStaff(e: FormEvent) {
    e.preventDefault();
    setFError(null);

    if (!fUsername.trim()) {
      setFError("Username is required.");
      return;
    }
    if (!editingStaff && fPassword.length < 6) {
      setFError("Password must be at least 6 characters when creating a staff user.");
      return;
    }
    if (fPosPin.trim() && !/^\d{4,6}$/.test(fPosPin.trim())) {
      setFError("POS PIN must be 4 to 6 numeric digits.");
      return;
    }

    setFSaving(true);
    const payload: Record<string, unknown> = {
      username: fUsername.trim(),
      first_name: fFirstName.trim(),
      last_name: fLastName.trim(),
      email: fEmail.trim(),
      role: fRole,
      branch: editingStaff?.branch ?? selectedBranch?.id ?? null,
      phone: fPhone.trim(),
      employee_code: fEmpCode.trim() || null,
      must_change_password: fMustChangePassword,
      is_active: fActive,
    };
    if (fPassword) payload.password = fPassword;
    if (fPosPin.trim()) payload.pos_pin = fPosPin.trim();

    try {
      if (editingStaff) {
        await api.patch(`/core/staff/${editingStaff.id}/`, payload);
        showToast(`Updated staff profile for "${fUsername.trim()}".`);
      } else {
        const { data } = await api.post<StaffMemberAPI>("/core/staff/", payload);
        showToast(`Created staff account "${fUsername.trim()}" (${fRole}).`);
        const fullName =
          data.full_name ||
          `${fFirstName.trim()} ${fLastName.trim()}`.trim() ||
          fUsername.trim();
        setShareCreds({
          full_name: fullName,
          role: data.role,
          username: data.user.username,
          phone: data.phone || fPhone.trim(),
          temp_password: data.temp_password || fPassword,
          isReset: false,
        });
      }
      setStaffModalOpen(false);
      await loadStaff();
    } catch (err) {
      setFError(extractApiError(err, "Failed to save staff member."));
    } finally {
      setFSaving(false);
    }
  }

  return (
    <AppShell
      title={superAdmin ? "Staff & Attendance Sheet" : "Staff Directory"}
      subtitle={
        superAdmin
          ? "Role-based staff accounts and SuperAdmin-only monthly attendance matrix"
          : "CottonKing staff accounts and POS PIN management"
      }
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

      {/* Tabs & Actions */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-2xl border border-slate-800 bg-slate-900/80 p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab("directory")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "directory"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <UserCog className="h-3.5 w-3.5" />
            <span>Staff Directory</span>
          </button>

          {/* Attendance Sheet tab strictly visible to SUPERADMIN only */}
          {superAdmin && (
            <button
              type="button"
              onClick={() => {
                setSheetLoading(true);
                setActiveTab("attendance-sheet");
              }}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
                activeTab === "attendance-sheet"
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                  : "text-slate-400 hover:text-slate-100 border border-transparent"
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              <span>Monthly Attendance Sheet</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRefresh()}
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

          {activeTab === "directory" && !staffAccessDenied && (
            <button
              type="button"
              onClick={openCreateStaffModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Staff</span>
            </button>
          )}

          {activeTab === "attendance-sheet" && superAdmin && (
            <button
              type="button"
              onClick={() => openBulkMarkModal()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              <span>Mark Daily Attendance</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: STAFF DIRECTORY */}
      {activeTab === "directory" && (
        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
          {staffLoading ? (
            <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
              <span>Loading staff directory...</span>
            </div>
          ) : staffAccessDenied ? (
            <div className="p-12 text-center text-slate-400">
              <ShieldAlert className="mx-auto h-9 w-9 text-amber-400 mb-2" />
              <p className="text-sm font-semibold text-slate-200">
                Admin Access Required
              </p>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                Only Admins and Super Admins can view or manage the CottonKing
                staff directory.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">Staff Member</th>
                    <th className="py-3 px-3">Role</th>
                    <th className="py-3 px-3">Warehouse / Hub</th>
                    <th className="py-3 px-3">Phone / Emp Code</th>
                    <th className="py-3 px-3">POS PIN</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-xs">
                  {staffList.map((member) => {
                    const fullName =
                      `${member.user.first_name} ${member.user.last_name}`.trim() ||
                      member.user.username;
                    return (
                      <tr
                        key={member.id}
                        className="hover:bg-slate-800/40 transition"
                      >
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-white">{fullName}</p>
                          <p className="font-mono text-[11px] text-slate-400">
                            @{member.user.username}
                            {member.user.email ? ` • ${member.user.email}` : ""}
                          </p>
                        </td>
                        <td className="py-3.5 px-3">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              ROLE_STYLES[member.role]
                            }`}
                          >
                            {member.role}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-slate-200">
                          {member.branch_detail ? (
                            <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px]">
                              {member.branch_detail.code} —{" "}
                              {member.branch_detail.name}
                            </span>
                          ) : (
                            <span className="text-slate-500">
                              Main Warehouse
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 font-mono text-slate-300">
                          <div>{member.phone || "—"}</div>
                          {member.employee_code && (
                            <div className="text-[10px] text-emerald-300">
                              {member.employee_code}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3">
                          {member.has_pos_pin ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              <KeyRound className="h-3 w-3" />
                              Set
                            </span>
                          ) : (
                            <span className="text-slate-500">Not set</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                member.is_active
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : "bg-rose-500/15 text-rose-300"
                              }`}
                            >
                              {member.is_active ? "Active" : "Inactive"}
                            </span>
                            {member.must_change_password && (
                              <span className="rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                                Temp PW
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {superAdmin && (
                              <button
                                type="button"
                                disabled={rowBusyId === member.id}
                                onClick={() =>
                                  void handleResetStaffPassword(member)
                                }
                                title="Generate temporary password & clear lockout"
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 disabled:opacity-50 cursor-pointer"
                              >
                                {rowBusyId === member.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <RotateCcw className="h-3 w-3" />
                                )}
                                <span>Reset Password</span>
                              </button>
                            )}

                            {superAdmin && member.user.id !== user?.id && (
                              <button
                                type="button"
                                disabled={rowBusyId === member.id}
                                onClick={() =>
                                  void handleToggleStaffActive(member)
                                }
                                title={
                                  member.is_active
                                    ? "Deactivate staff account & revoke sessions"
                                    : "Reactivate staff account"
                                }
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold disabled:opacity-50 cursor-pointer ${
                                  member.is_active
                                    ? "border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300"
                                    : "border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300"
                                }`}
                              >
                                <Power className="h-3 w-3" />
                                <span>
                                  {member.is_active ? "Deactivate" : "Activate"}
                                </span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => openEditStaffModal(member)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 cursor-pointer"
                            >
                              <Edit3 className="h-3 w-3" />
                              <span>Edit</span>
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
      )}

      {/* TAB 2: SUPERADMIN-ONLY MONTHLY ATTENDANCE SHEET */}
      {activeTab === "attendance-sheet" && !superAdmin && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-10 text-center">
          <ShieldAlert className="mx-auto h-9 w-9 text-rose-400 mb-2" />
          <p className="text-sm font-bold text-white">
            SuperAdmin Access Restricted
          </p>
          <p className="text-xs text-rose-200 mt-1">
            The company Monthly Attendance Sheet is restricted exclusively to
            SuperAdmin users.
          </p>
        </div>
      )}

      {activeTab === "attendance-sheet" && superAdmin && (
        <div className="space-y-4">
          {/* Month Selector & Legend */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4">
            <div className="flex items-center gap-3">
              <label className="text-xs font-semibold text-slate-300">
                Month:
              </label>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => {
                  setSheetLoading(true);
                  setCustomMonth(e.target.value);
                }}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white outline-none focus:border-emerald-400"
              />
              <span className="text-[11px] text-slate-400 hidden sm:inline">
                Click any day header to bulk-mark that date
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {(Object.keys(ATT_STATUS_META) as AttendanceStatus[]).map(
                (st) => (
                  <span
                    key={st}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-semibold ${ATT_STATUS_META[st].pill}`}
                  >
                    <span className="font-mono">{ATT_STATUS_META[st].short}</span>
                    <span>{ATT_STATUS_META[st].label}</span>
                  </span>
                )
              )}
            </div>
          </div>

          {/* Monthly Matrix Table */}
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            {sheetLoading && !sheet ? (
              <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Loading monthly attendance matrix...</span>
              </div>
            ) : !sheet || sheet.employees.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <CalendarDays className="mx-auto h-9 w-9 text-slate-600 mb-2" />
                <p className="text-sm font-medium text-slate-300">
                  No active employees found for {selectedMonth}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/80 text-[10px] font-semibold uppercase text-slate-400">
                      <th className="sticky left-0 z-20 bg-slate-950 py-3 px-3 min-w-[170px] border-r border-slate-800">
                        Employee
                      </th>
                      {sheet.dates.map((isoDate, idx) => (
                        <th
                          key={isoDate}
                          className="py-2 px-1 text-center min-w-[30px]"
                        >
                          <button
                            type="button"
                            onClick={() => openBulkMarkModal(isoDate)}
                            title={`Mark attendance for ${isoDate}`}
                            className="w-6 h-6 rounded hover:bg-emerald-500/20 hover:text-emerald-300 font-mono transition cursor-pointer"
                          >
                            {idx + 1}
                          </button>
                        </th>
                      ))}
                      <th className="py-3 px-2 text-center border-l border-slate-800 text-emerald-400">
                        P
                      </th>
                      <th className="py-3 px-2 text-center text-rose-400">A</th>
                      <th className="py-3 px-2 text-center text-amber-400">L</th>
                      <th className="py-3 px-2 text-center text-purple-400">
                        LV
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {sheet.employees.map((emp) => (
                      <tr
                        key={emp.staff_id}
                        className="hover:bg-slate-800/35 transition"
                      >
                        <td className="sticky left-0 z-10 bg-slate-900 py-2.5 px-3 border-r border-slate-800">
                          <p className="font-semibold text-white truncate max-w-[160px]">
                            {emp.staff_name}
                          </p>
                          <p className="text-[10px] font-mono text-slate-400">
                            {emp.role}
                            {emp.employee_code ? ` • ${emp.employee_code}` : ""}
                          </p>
                        </td>
                        {sheet.dates.map((isoDate) => {
                          const cell = emp.days[isoDate];
                          const meta = cell
                            ? ATT_STATUS_META[cell.status]
                            : null;
                          return (
                            <td key={isoDate} className="py-2 px-0.5 text-center">
                              {meta ? (
                                <button
                                  type="button"
                                  onClick={() => openBulkMarkModal(isoDate)}
                                  title={`${emp.staff_name} (${isoDate}): ${meta.label}${
                                    cell.notes ? ` — ${cell.notes}` : ""
                                  }`}
                                  className={`inline-flex h-6 min-w-6 items-center justify-center rounded border px-1 font-mono text-[10px] font-bold cursor-pointer ${meta.pill}`}
                                >
                                  {meta.short}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openBulkMarkModal(isoDate)}
                                  title={`Mark ${isoDate}`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-700 hover:bg-slate-800 hover:text-slate-400 cursor-pointer"
                                >
                                  &middot;
                                </button>
                              )}
                            </td>
                          );
                        })}
                        <td className="py-2 px-2 text-center font-mono font-bold text-emerald-400 border-l border-slate-800">
                          {emp.summary.present}
                        </td>
                        <td className="py-2 px-2 text-center font-mono font-bold text-rose-400">
                          {emp.summary.absent}
                        </td>
                        <td className="py-2 px-2 text-center font-mono font-bold text-amber-400">
                          {emp.summary.late}
                        </td>
                        <td className="py-2 px-2 text-center font-mono font-bold text-purple-400">
                          {emp.summary.leave}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* BULK MARK DAILY ATTENDANCE MODAL (SUPERADMIN) */}
      {bulkModalOpen && superAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-4xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl max-h-[92vh] overflow-hidden flex flex-col">
            <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-white">
                  Mark Daily Attendance (Bulk)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Update attendance status, check-in/out times, and notes for
                  all CottonKing employees
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {bulkError && (
              <div className="mb-3 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{bulkError}</span>
              </div>
            )}

            <form
              onSubmit={handleBulkSubmit}
              className="flex-1 overflow-hidden flex flex-col space-y-4"
            >
              <div className="flex items-center gap-3">
                <label className="text-xs font-semibold text-slate-300">
                  Attendance Date:
                </label>
                <input
                  type="date"
                  required
                  value={bulkDate}
                  onChange={(e) => setBulkDate(e.target.value)}
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div className="flex-1 overflow-y-auto rounded-xl border border-slate-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-950 border-b border-slate-800 text-[10px] uppercase text-slate-400">
                    <tr>
                      <th className="py-2.5 px-3">Employee</th>
                      <th className="py-2.5 px-2 w-36">Status</th>
                      <th className="py-2.5 px-2 w-28">Check-In</th>
                      <th className="py-2.5 px-2 w-28">Check-Out</th>
                      <th className="py-2.5 px-3">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {bulkRows.map((row) => {
                      const disableTimes =
                        row.status === "ABSENT" || row.status === "LEAVE";
                      return (
                        <tr key={row.staff_id} className="bg-slate-900/60">
                          <td className="py-2.5 px-3">
                            <p className="font-semibold text-white">
                              {row.staff_name}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {row.role}
                            </p>
                          </td>
                          <td className="py-2.5 px-2">
                            <select
                              value={row.status}
                              onChange={(e) =>
                                updateBulkRow(row.staff_id, {
                                  status: e.target.value as AttendanceStatus,
                                })
                              }
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs font-semibold text-white outline-none focus:border-emerald-400"
                            >
                              <option value="PRESENT">Present</option>
                              <option value="ABSENT">Absent</option>
                              <option value="LATE">Late</option>
                              <option value="HALF_DAY">Half Day</option>
                              <option value="LEAVE">Leave</option>
                            </select>
                          </td>
                          <td className="py-2.5 px-2">
                            <input
                              type="time"
                              disabled={disableTimes}
                              value={disableTimes ? "" : row.check_in_time}
                              onChange={(e) =>
                                updateBulkRow(row.staff_id, {
                                  check_in_time: e.target.value,
                                })
                              }
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs text-white disabled:opacity-35"
                            />
                          </td>
                          <td className="py-2.5 px-2">
                            <input
                              type="time"
                              disabled={disableTimes}
                              value={disableTimes ? "" : row.check_out_time}
                              onChange={(e) =>
                                updateBulkRow(row.staff_id, {
                                  check_out_time: e.target.value,
                                })
                              }
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs text-white disabled:opacity-35"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="text"
                              value={row.notes}
                              onChange={(e) =>
                                updateBulkRow(row.staff_id, {
                                  notes: e.target.value,
                                })
                              }
                              placeholder="Optional remarks"
                              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-emerald-400"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setBulkModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bulkSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-5 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {bulkSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Attendance ({bulkRows.length})</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD / EDIT STAFF MODAL */}
      {staffModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editingStaff
                  ? `Edit Staff (${editingStaff.user.username})`
                  : "Add Staff Member"}
              </h2>
              <button
                type="button"
                onClick={() => setStaffModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {fError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{fError}</span>
              </div>
            )}

            <form onSubmit={handleSaveStaff} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Username *
                  </label>
                  <input
                    type="text"
                    required
                    value={fUsername}
                    onChange={(e) => setFUsername(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-slate-300">
                      {editingStaff ? "New Password (optional)" : "Password *"}
                    </label>
                    {!editingStaff && (
                      <button
                        type="button"
                        onClick={handleGenerateTempPassword}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>Generate Temp Password</span>
                      </button>
                    )}
                  </div>
                  <input
                    type={fShowPasswordText ? "text" : "password"}
                    required={!editingStaff}
                    minLength={6}
                    value={fPassword}
                    onChange={(e) => setFPassword(e.target.value)}
                    placeholder={
                      editingStaff ? "Leave blank to keep" : "Min 6 chars or Generate"
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    First Name
                  </label>
                  <input
                    type="text"
                    value={fFirstName}
                    onChange={(e) => setFFirstName(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Last Name
                  </label>
                  <input
                    type="text"
                    value={fLastName}
                    onChange={(e) => setFLastName(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Role *
                  </label>
                  <select
                    value={fRole}
                    onChange={(e) => setFRole(e.target.value as StaffRole)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  >
                    {STAFF_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Assigned Warehouse
                  </label>
                  <div className="w-full rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs font-medium text-emerald-300">
                    {selectedBranch
                      ? `${selectedBranch.code} — ${selectedBranch.name}`
                      : "WH-01 — CottonKing Main Warehouse"}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Phone
                  </label>
                  <input
                    type="text"
                    value={fPhone}
                    onChange={(e) => setFPhone(e.target.value)}
                    placeholder="+88017..."
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Employee Code
                  </label>
                  <input
                    type="text"
                    value={fEmpCode}
                    onChange={(e) => setFEmpCode(e.target.value)}
                    placeholder="EMP-01"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    POS PIN (4-6 digits)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={fPosPin}
                    onChange={(e) => setFPosPin(e.target.value)}
                    placeholder={editingStaff?.has_pos_pin ? "••••" : "1234"}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={fEmail}
                  onChange={(e) => setFEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fMustChangePassword}
                    onChange={(e) => setFMustChangePassword(e.target.checked)}
                  />
                  <span>Force password change on first login</span>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fActive}
                    onChange={(e) => setFActive(e.target.checked)}
                  />
                  <span>Account active (can sign in to CottonKing)</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStaffModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={fSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {fSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{editingStaff ? "Update Staff" : "Create Staff"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ONE-CLICK CREDENTIAL SHARE MODAL */}
      <CredentialShareModal
        credentials={shareCreds}
        onClose={() => setShareCreds(null)}
      />
    </AppShell>
  );
}

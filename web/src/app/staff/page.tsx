"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  ShieldAlert,
  UserCog,
  X,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import api, { extractApiError, fetchAllPages } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import type {
  AttendanceAPI,
  PaginatedResponse,
  StaffMemberAPI,
  StaffRole,
} from "@/types/pos";

type StaffTab = "directory" | "attendance";

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "error";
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

function formatDuration(checkIn: string, checkOut: string | null): string {
  if (!checkOut) return "On Duty";
  const diffMs = new Date(checkOut).getTime() - new Date(checkIn).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return "—";
  const totalMinutes = Math.floor(diffMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${hours}h ${mins}m`;
}

export default function StaffPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const branches = useAuthStore((s) => s.branches);
  const selectedBranch = useAuthStore((s) => s.selectedBranch);
  const currentStaffProfile = useAuthStore((s) => s.staffProfile);

  const [activeTab, setActiveTab] = useState<StaffTab>("directory");
  const [refreshing, setRefreshing] = useState(false);
  const clientToday = useSyncExternalStore(
    emptySubscribe,
    getClientToday,
    getServerToday
  );

  // Staff Directory state
  const [staffList, setStaffList] = useState<StaffMemberAPI[]>([]);
  const [staffLoading, setStaffLoading] = useState(true);
  const [staffAccessDenied, setStaffAccessDenied] = useState(false);

  // Attendance Logs state
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceAPI[]>([]);
  const [todayMyAttendance, setTodayMyAttendance] =
    useState<AttendanceAPI | null>(null);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attBranchFilter, setAttBranchFilter] = useState("");
  const [attDateFilter, setAttDateFilter] = useState("");
  const [checkingAction, setCheckingAction] = useState(false);

  // Add / Edit Staff Modal
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMemberAPI | null>(null);
  const [fUsername, setFUsername] = useState("");
  const [fPassword, setFPassword] = useState("");
  const [fFirstName, setFFirstName] = useState("");
  const [fLastName, setFLastName] = useState("");
  const [fEmail, setFEmail] = useState("");
  const [fRole, setFRole] = useState<StaffRole>("CASHIER");
  const [fBranch, setFBranch] = useState("");
  const [fPhone, setFPhone] = useState("");
  const [fEmpCode, setFEmpCode] = useState("");
  const [fPosPin, setFPosPin] = useState("");
  const [fActive, setFActive] = useState(true);
  const [fSaving, setFSaving] = useState(false);
  const [fError, setFError] = useState<string | null>(null);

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
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 403) {
        setStaffAccessDenied(true);
      } else {
        showToast(extractApiError(err, "Failed to load staff directory."), "error");
      }
    }
  }, [showToast]);

  const loadMyTodayAttendance = useCallback(async () => {
    if (!currentStaffProfile?.id) return;
    try {
      const { data } = await api.get<PaginatedResponse<AttendanceAPI>>(
        "/core/attendance/",
        {
          params: {
            staff: currentStaffProfile.id,
            date: todayIso(),
          },
        }
      );
      setTodayMyAttendance(data.results?.[0] ?? null);
    } catch {
      // ignore
    }
  }, [currentStaffProfile?.id]);

  const loadAttendanceLogs = useCallback(async () => {
    const params: Record<string, string> = {};
    if (attBranchFilter) params.branch = attBranchFilter;
    if (attDateFilter) params.date = attDateFilter;
    const { data } = await api.get<PaginatedResponse<AttendanceAPI>>(
      "/core/attendance/",
      { params }
    );
    setAttendanceLogs(data.results || []);
  }, [attBranchFilter, attDateFilter]);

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
        const status = (err as { response?: { status?: number } })?.response?.status;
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
    if (!hasHydrated || !accessToken || !currentStaffProfile?.id) return;
    let active = true;

    api
      .get<PaginatedResponse<AttendanceAPI>>("/core/attendance/", {
        params: { staff: currentStaffProfile.id, date: todayIso() },
      })
      .then(({ data }) => {
        if (active) setTodayMyAttendance(data.results?.[0] ?? null);
      })
      .catch(() => {
        // ignore
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, currentStaffProfile?.id]);

  useEffect(() => {
    if (!hasHydrated || !accessToken || activeTab !== "attendance") return;
    let active = true;
    const params: Record<string, string> = {};
    if (attBranchFilter) params.branch = attBranchFilter;
    if (attDateFilter) params.date = attDateFilter;

    api
      .get<PaginatedResponse<AttendanceAPI>>("/core/attendance/", { params })
      .then(({ data }) => {
        if (active) setAttendanceLogs(data.results || []);
      })
      .catch((err) => {
        if (active) {
          showToast(
            extractApiError(err, "Failed to load attendance logs."),
            "error"
          );
        }
      })
      .finally(() => {
        if (active) setAttendanceLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, activeTab, attBranchFilter, attDateFilter, showToast]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await loadMyTodayAttendance();
      if (activeTab === "directory") await loadStaff();
      if (activeTab === "attendance") await loadAttendanceLogs();
    } finally {
      setRefreshing(false);
    }
  }

  async function handleCheckIn() {
    setCheckingAction(true);
    try {
      const targetBranchId =
        currentStaffProfile?.branch?.id ||
        selectedBranch?.id ||
        branches[0]?.id ||
        undefined;
      const { data } = await api.post<AttendanceAPI>(
        "/core/attendance/check-in/",
        targetBranchId ? { branch: targetBranchId } : {}
      );
      setTodayMyAttendance(data);
      showToast(`Checked in at ${data.branch_detail.code}.`);
      if (activeTab === "attendance") await loadAttendanceLogs();
    } catch (err) {
      showToast(extractApiError(err, "Check-in failed."), "error");
    } finally {
      setCheckingAction(false);
    }
  }

  async function handleCheckOut() {
    setCheckingAction(true);
    try {
      const { data } = await api.post<AttendanceAPI>(
        "/core/attendance/check-out/",
        {}
      );
      setTodayMyAttendance(data);
      showToast(
        `Checked out. Total duration: ${formatDuration(data.check_in, data.check_out)}.`
      );
      if (activeTab === "attendance") await loadAttendanceLogs();
    } catch (err) {
      showToast(extractApiError(err, "Check-out failed."), "error");
    } finally {
      setCheckingAction(false);
    }
  }

  function openCreateStaffModal() {
    setEditingStaff(null);
    setFUsername("");
    setFPassword("");
    setFFirstName("");
    setFLastName("");
    setFEmail("");
    setFRole("CASHIER");
    setFBranch(selectedBranch?.id || branches[0]?.id || "");
    setFPhone("");
    setFEmpCode("");
    setFPosPin("");
    setFActive(true);
    setFError(null);
    setStaffModalOpen(true);
  }

  function openEditStaffModal(member: StaffMemberAPI) {
    setEditingStaff(member);
    setFUsername(member.user.username);
    setFPassword("");
    setFFirstName(member.user.first_name || "");
    setFLastName(member.user.last_name || "");
    setFEmail(member.user.email || "");
    setFRole(member.role);
    setFBranch(member.branch || "");
    setFPhone(member.phone || "");
    setFEmpCode(member.employee_code || "");
    setFPosPin("");
    setFActive(member.is_active);
    setFError(null);
    setStaffModalOpen(true);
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
      branch: fBranch || null,
      phone: fPhone.trim(),
      employee_code: fEmpCode.trim() || null,
      is_active: fActive,
    };
    if (fPassword) payload.password = fPassword;
    if (fPosPin.trim()) payload.pos_pin = fPosPin.trim();

    try {
      if (editingStaff) {
        await api.patch(`/core/staff/${editingStaff.id}/`, payload);
        showToast(`Updated staff profile for "${fUsername.trim()}".`);
      } else {
        await api.post("/core/staff/", payload);
        showToast(`Created staff account "${fUsername.trim()}" (${fRole}).`);
      }
      setStaffModalOpen(false);
      await loadStaff();
    } catch (err) {
      setFError(extractApiError(err, "Failed to save staff member."));
    } finally {
      setFSaving(false);
    }
  }

  const isCurrentlyCheckedIn = useMemo(
    () => Boolean(todayMyAttendance && !todayMyAttendance.check_out),
    [todayMyAttendance]
  );

  return (
    <AppShell
      title="Staff & Attendance"
      subtitle="Role-based staff accounts, quick POS PINs, and daily branch attendance tracking"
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

      {/* QUICK ATTENDANCE BANNER */}
      <div className="mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-2xl border border-emerald-500/25 bg-gradient-to-r from-emerald-950/40 via-slate-900/90 to-slate-900/90 p-5">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30">
            <Clock className="h-5 w-5 text-emerald-400" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              My Attendance Today {clientToday ? `(${clientToday})` : ""}
            </p>
            {todayMyAttendance ? (
              <p className="text-sm text-slate-200 mt-1">
                Checked in at{" "}
                <strong className="font-mono text-white">
                  {new Date(todayMyAttendance.check_in).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </strong>{" "}
                ({todayMyAttendance.branch_detail.code})
                {todayMyAttendance.check_out ? (
                  <>
                    {" "}
                    &bull; Checked out at{" "}
                    <strong className="font-mono text-emerald-300">
                      {new Date(todayMyAttendance.check_out).toLocaleTimeString(
                        [],
                        { hour: "2-digit", minute: "2-digit" }
                      )}
                    </strong>{" "}
                    ({formatDuration(todayMyAttendance.check_in, todayMyAttendance.check_out)})
                  </>
                ) : (
                  <span className="ml-2 inline-flex items-center rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                    ON DUTY
                  </span>
                )}
              </p>
            ) : (
              <p className="text-sm text-slate-400 mt-1">
                You have not checked in yet today. Click Check In to start your
                attendance log.
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={checkingAction || isCurrentlyCheckedIn}
            onClick={() => void handleCheckIn()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-xs font-bold text-slate-950 transition disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            {checkingAction ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LogIn className="h-3.5 w-3.5" />
            )}
            <span>Check In</span>
          </button>

          <button
            type="button"
            disabled={checkingAction || !isCurrentlyCheckedIn}
            onClick={() => void handleCheckOut()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 px-4 py-2.5 text-xs font-bold text-rose-200 transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Check Out</span>
          </button>
        </div>
      </div>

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
          <button
            type="button"
            onClick={() => {
              setAttendanceLoading(true);
              setActiveTab("attendance");
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "attendance"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <CalendarClock className="h-3.5 w-3.5" />
            <span>Attendance Logs</span>
          </button>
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
                Only Admins and Super Admins can manage the staff directory. You
                can still check in/out above and view your attendance logs.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">Staff Member</th>
                    <th className="py-3 px-3">Role</th>
                    <th className="py-3 px-3">Assigned Branch</th>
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
                            <span className="text-slate-500">All / Unassigned</span>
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
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              member.is_active
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-rose-500/15 text-rose-300"
                            }`}
                          >
                            {member.is_active ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openEditStaffModal(member)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3" />
                            <span>Edit</span>
                          </button>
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

      {/* TAB 2: ATTENDANCE LOGS */}
      {activeTab === "attendance" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4">
            <select
              aria-label="Filter attendance by branch"
              value={attBranchFilter}
              onChange={(e) => setAttBranchFilter(e.target.value)}
              className="rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-slate-200 outline-none focus:border-emerald-400"
            >
              <option value="">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>

            <input
              type="date"
              aria-label="Filter attendance by date"
              value={attDateFilter}
              onChange={(e) => setAttDateFilter(e.target.value)}
              className="rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
            />

            {attDateFilter && (
              <button
                type="button"
                onClick={() => setAttDateFilter("")}
                className="text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Clear date
              </button>
            )}
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            {attendanceLoading ? (
              <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Loading attendance logs...</span>
              </div>
            ) : attendanceLogs.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <CalendarClock className="mx-auto h-9 w-9 text-slate-600 mb-2" />
                <p className="text-sm font-medium text-slate-300">
                  No attendance records found
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-3 px-4">Staff Name</th>
                      <th className="py-3 px-3">Branch</th>
                      <th className="py-3 px-3">Date</th>
                      <th className="py-3 px-3">Check-In</th>
                      <th className="py-3 px-3">Check-Out</th>
                      <th className="py-3 px-3">Hours Worked</th>
                      <th className="py-3 px-4">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {attendanceLogs.map((log) => (
                      <tr
                        key={log.id}
                        className="hover:bg-slate-800/40 transition"
                      >
                        <td className="py-3 px-4 font-semibold text-white">
                          {log.staff_name}
                          {log.staff_employee_code && (
                            <span className="ml-1.5 font-mono text-[10px] text-emerald-300">
                              ({log.staff_employee_code})
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-300">
                          {log.branch_detail.code}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-300">
                          {log.date}
                        </td>
                        <td className="py-3 px-3 font-mono text-emerald-300">
                          {new Date(log.check_in).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-300">
                          {log.check_out
                            ? new Date(log.check_out).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "—"}
                        </td>
                        <td className="py-3 px-3 font-mono font-semibold text-white">
                          {formatDuration(log.check_in, log.check_out)}
                        </td>
                        <td className="py-3 px-4 text-slate-400 max-w-[200px] truncate">
                          {log.notes || "—"}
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
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    {editingStaff ? "New Password (optional)" : "Password *"}
                  </label>
                  <input
                    type="password"
                    required={!editingStaff}
                    minLength={6}
                    value={fPassword}
                    onChange={(e) => setFPassword(e.target.value)}
                    placeholder={editingStaff ? "Leave blank to keep" : "Min 6 chars"}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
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
                    Assigned Branch
                  </label>
                  <select
                    value={fBranch}
                    onChange={(e) => setFBranch(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  >
                    <option value="">All / Unassigned</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </select>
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

              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fActive}
                  onChange={(e) => setFActive(e.target.checked)}
                />
                <span>Account active (can sign in to POS)</span>
              </label>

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
    </AppShell>
  );
}

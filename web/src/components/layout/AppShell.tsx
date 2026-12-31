"use client";

import {
  FormEvent,
  ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  BookOpen,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Delete,
  FileCheck2,
  History,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Menu,
  Package,
  ReceiptText,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Truck,
  UserCheck,
  UserCog,
  Users,
  Warehouse,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";

import api, { extractApiError } from "@/lib/api";
import {
  canAccessRoute,
  getDefaultRouteForRole,
  resolveEffectiveRole,
} from "@/lib/permissions";
import { isSuperAdmin, useAuthStore } from "@/store/authStore";
import type {
  FieldOrderAPI,
  NotificationAPI,
  NotificationListResponse,
  NotificationType,
  PaginatedResponse,
  SaleReturnAPI,
  StaffRole,
} from "@/types/pos";

interface NavItem {
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
}

export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "POS Terminal", href: "/pos", icon: ShoppingCart },
  { label: "Field Orders", href: "/orders", icon: ClipboardList },
  { label: "Products", href: "/products", icon: Package },
  { label: "Inventory", href: "/inventory", icon: ArrowLeftRight },
  { label: "Sales & Returns", href: "/sales", icon: ReceiptText },
  { label: "Return Products", href: "/returns", icon: RotateCcw },
  { label: "GRN & Top Sheets", href: "/grn-topsheet", icon: FileCheck2 },
  { label: "Purchases", href: "/purchases", icon: ShoppingBag },
  { label: "Customers & Vendors", href: "/parties", icon: Users },
  { label: "Accounting", href: "/accounting", icon: BookOpen },
  { label: "Staff & Attendance", href: "/staff", icon: UserCog },
  { label: "Notifications", href: "/notifications", icon: Bell },
  { label: "Activity Log", href: "/activity-log", icon: History },
  { label: "Settings", href: "/settings", icon: Settings },
];

const ROLE_BADGE_STYLES: Record<StaffRole, string> = {
  SUPERADMIN: "bg-purple-500/15 text-purple-300 border-purple-500/30",
  ADMIN: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  MANAGER: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  ACCOUNTANT: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  CASHIER: "bg-slate-700/60 text-slate-200 border-slate-600/60",
};

const NOTIFICATION_TYPE_STYLE: Record<
  NotificationType,
  { icon: typeof Bell; color: string; bg: string }
> = {
  LOW_STOCK: {
    icon: AlertTriangle,
    color: "text-amber-300",
    bg: "bg-amber-500/15 border-amber-500/30",
  },
  OUT_OF_STOCK: {
    icon: AlertTriangle,
    color: "text-rose-300",
    bg: "bg-rose-500/15 border-rose-500/30",
  },
  NEW_ORDER: {
    icon: ClipboardList,
    color: "text-emerald-300",
    bg: "bg-emerald-500/15 border-emerald-500/30",
  },
  RETURN_PENDING: {
    icon: RotateCcw,
    color: "text-orange-300",
    bg: "bg-orange-500/15 border-orange-500/30",
  },
  DELIVERY_UPDATE: {
    icon: Truck,
    color: "text-sky-300",
    bg: "bg-sky-500/15 border-sky-500/30",
  },
  PASSWORD_RESET_REQUEST: {
    icon: KeyRound,
    color: "text-purple-300",
    bg: "bg-purple-500/15 border-purple-500/30",
  },
};

function subscribeOnlineStatus(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot() {
  return typeof navigator !== "undefined" ? navigator.onLine : true;
}

function getServerOnlineSnapshot() {
  return true;
}

function formatShortTimestamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface AppShellProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
}

export default function AppShell({ children, title, subtitle }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const accessToken = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);
  const staffProfile = useAuthStore((s) => s.staffProfile);
  const selectedBranch = useAuthStore((s) => s.selectedBranch);
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const fetchBranches = useAuthStore((s) => s.fetchBranches);
  const switchOperatorByPin = useAuthStore((s) => s.switchOperatorByPin);
  const logout = useAuthStore((s) => s.logout);

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);
  const [pendingReturnsCount, setPendingReturnsCount] = useState(0);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [recentNotifications, setRecentNotifications] = useState<
    NotificationAPI[]
  >([]);
  const [notifDropdownOpen, setNotifDropdownOpen] = useState(false);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  // Top-bar Profile Menu & Security Modals
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  // Switch Operator (PIN) Modal
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinValue, setPinValue] = useState("");
  const [pinSubmitting, setPinSubmitting] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  // Change Password / POS PIN Modal (Self-Service)
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [pwdCurrent, setPwdCurrent] = useState("");
  const [pwdNew, setPwdNew] = useState("");
  const [pwdConfirm, setPwdConfirm] = useState("");
  const [pwdPosPin, setPwdPosPin] = useState("");
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [shellToast, setShellToast] = useState<string | null>(null);

  // Forced First-Time Password Change Gate
  const [forcedNewPwd, setForcedNewPwd] = useState("");
  const [forcedConfirmPwd, setForcedConfirmPwd] = useState("");
  const [forcedPosPin, setForcedPosPin] = useState("");
  const [forcedSaving, setForcedSaving] = useState(false);
  const [forcedError, setForcedError] = useState<string | null>(null);

  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getServerOnlineSnapshot
  );

  const canViewNotifications = canAccessRoute(
    "/notifications",
    user,
    staffProfile
  );
  const canViewReturns = canAccessRoute("/returns", user, staffProfile);

  const showShellToast = useCallback((msg: string) => {
    setShellToast(msg);
    window.setTimeout(() => setShellToast(null), 3500);
  }, []);

  useEffect(() => {
    if (!hasHydrated) return;
    if (!isAuthenticated || !accessToken) {
      router.replace("/login");
      return;
    }
    void fetchMe();
    void fetchBranches();
  }, [hasHydrated, isAuthenticated, accessToken, fetchMe, fetchBranches, router]);

  // Close dropdowns on outside click or Escape
  useEffect(() => {
    if (!notifDropdownOpen && !profileMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        notifDropdownOpen &&
        notifContainerRef.current &&
        !notifContainerRef.current.contains(e.target as Node)
      ) {
        setNotifDropdownOpen(false);
      }
      if (
        profileMenuOpen &&
        profileMenuRef.current &&
        !profileMenuRef.current.contains(e.target as Node)
      ) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setNotifDropdownOpen(false);
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [notifDropdownOpen, profileMenuOpen]);

  // Poll live active pending field orders every 30s
  useEffect(() => {
    if (!hasHydrated || !isAuthenticated || !accessToken || !isOnline) return;
    let active = true;

    const loadPendingCount = async () => {
      try {
        const { data } = await api.get<PaginatedResponse<FieldOrderAPI>>(
          "/transactions/field-orders/",
          { params: { active_queue: true } }
        );
        if (active) {
          setPendingOrdersCount(typeof data.count === "number" ? data.count : 0);
        }
      } catch {
        // ignore transient network errors
      }
    };

    void loadPendingCount();
    const intervalId = window.setInterval(() => {
      void loadPendingCount();
    }, 30000);

    const onOrdersChanged = () => {
      void loadPendingCount();
    };
    window.addEventListener("cottonking:field-orders-changed", onOrdersChanged);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener(
        "cottonking:field-orders-changed",
        onOrdersChanged
      );
    };
  }, [hasHydrated, isAuthenticated, accessToken, isOnline]);

  // Poll live pending-inspection returns every 30s
  useEffect(() => {
    if (
      !hasHydrated ||
      !isAuthenticated ||
      !accessToken ||
      !isOnline ||
      !canViewReturns
    ) {
      return;
    }
    let active = true;

    const loadPendingReturns = async () => {
      try {
        const { data } = await api.get<PaginatedResponse<SaleReturnAPI>>(
          "/transactions/returns/",
          { params: { inspection_status: "PENDING_INSPECTION" } }
        );
        if (active) {
          setPendingReturnsCount(
            typeof data.count === "number" ? data.count : 0
          );
        }
      } catch {
        // ignore transient errors
      }
    };

    void loadPendingReturns();
    const intervalId = window.setInterval(() => {
      void loadPendingReturns();
    }, 30000);

    const onReturnsChanged = () => {
      void loadPendingReturns();
    };
    window.addEventListener("cottonking:returns-changed", onReturnsChanged);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener("cottonking:returns-changed", onReturnsChanged);
    };
  }, [hasHydrated, isAuthenticated, accessToken, isOnline, canViewReturns]);

  // Poll live notifications every 30s
  const refreshNotifications = useCallback(async () => {
    if (!canViewNotifications) return;
    try {
      const { data } = await api.get<NotificationListResponse>(
        "/core/notifications/",
        { params: { page_size: 6 } }
      );
      setUnreadNotificationsCount(
        typeof data.unread_count === "number" ? data.unread_count : 0
      );
      setRecentNotifications(
        Array.isArray(data.results) ? data.results.slice(0, 6) : []
      );
    } catch {
      // ignore transient errors
    }
  }, [canViewNotifications]);

  useEffect(() => {
    if (
      !hasHydrated ||
      !isAuthenticated ||
      !accessToken ||
      !isOnline ||
      !canViewNotifications
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      void refreshNotifications();
    }, 0);
    const intervalId = window.setInterval(() => {
      void refreshNotifications();
    }, 30000);

    const onNotifChanged = () => {
      void refreshNotifications();
    };
    window.addEventListener("cottonking:notifications-changed", onNotifChanged);

    return () => {
      window.clearTimeout(timer);
      window.clearInterval(intervalId);
      window.removeEventListener(
        "cottonking:notifications-changed",
        onNotifChanged
      );
    };
  }, [
    hasHydrated,
    isAuthenticated,
    accessToken,
    isOnline,
    canViewNotifications,
    refreshNotifications,
  ]);

  async function handleNotificationClick(item: NotificationAPI) {
    setNotifDropdownOpen(false);
    if (!item.is_read) {
      try {
        await api.post(`/core/notifications/${item.id}/mark-read/`);
        window.dispatchEvent(new Event("cottonking:notifications-changed"));
      } catch {
        // continue navigation
      }
    }
    if (item.link_url) {
      router.push(item.link_url);
    }
  }

  async function handleMarkAllRead() {
    setMarkingAllRead(true);
    try {
      await api.post("/core/notifications/mark-all-read/");
      setUnreadNotificationsCount(0);
      setRecentNotifications((prev) =>
        prev.map((n) => ({ ...n, is_read: true }))
      );
      window.dispatchEvent(new Event("cottonking:notifications-changed"));
    } catch {
      // ignore
    } finally {
      setMarkingAllRead(false);
    }
  }

  async function handleForcedPasswordSubmit(e: FormEvent) {
    e.preventDefault();
    setForcedError(null);

    if (forcedNewPwd.length < 6) {
      setForcedError("New password must be at least 6 characters.");
      return;
    }
    if (forcedNewPwd !== forcedConfirmPwd) {
      setForcedError("Passwords do not match.");
      return;
    }
    if (forcedPosPin.trim() && !/^\d{4,6}$/.test(forcedPosPin.trim())) {
      setForcedError("POS PIN must be 4 to 6 numeric digits.");
      return;
    }

    setForcedSaving(true);
    try {
      await api.post("/core/auth/change-password/", {
        new_password: forcedNewPwd,
        ...(forcedPosPin.trim() ? { pos_pin: forcedPosPin.trim() } : {}),
      });
      await fetchMe();
      setForcedNewPwd("");
      setForcedConfirmPwd("");
      setForcedPosPin("");
      showShellToast("Your new password has been set. Welcome to CottonKing!");
    } catch (err) {
      setForcedError(
        extractApiError(err, "Could not update password. Please try again.")
      );
    } finally {
      setForcedSaving(false);
    }
  }

  async function handleChangePasswordSubmit(e: FormEvent) {
    e.preventDefault();
    setPwdError(null);

    if (!pwdCurrent) {
      setPwdError("Current password is required.");
      return;
    }
    if (pwdNew.length < 6) {
      setPwdError("New password must be at least 6 characters.");
      return;
    }
    if (pwdNew !== pwdConfirm) {
      setPwdError("New password and confirmation do not match.");
      return;
    }
    if (pwdPosPin.trim() && !/^\d{4,6}$/.test(pwdPosPin.trim())) {
      setPwdError("POS PIN must be 4 to 6 numeric digits.");
      return;
    }

    setPwdSaving(true);
    try {
      await api.post("/core/auth/change-password/", {
        current_password: pwdCurrent,
        new_password: pwdNew,
        ...(pwdPosPin.trim() ? { pos_pin: pwdPosPin.trim() } : {}),
      });
      await fetchMe();
      setPwdModalOpen(false);
      setPwdCurrent("");
      setPwdNew("");
      setPwdConfirm("");
      setPwdPosPin("");
      showShellToast("Password and security settings updated.");
    } catch (err) {
      setPwdError(
        extractApiError(err, "Could not update password. Check your current password.")
      );
    } finally {
      setPwdSaving(false);
    }
  }

  async function handlePinSwitchSubmit(e: FormEvent) {
    e.preventDefault();
    setPinError(null);
    const trimmed = pinValue.trim();
    if (!/^\d{4,6}$/.test(trimmed)) {
      setPinError("Enter a valid 4 to 6 digit numeric PIN.");
      return;
    }

    setPinSubmitting(true);
    try {
      const switched = await switchOperatorByPin(trimmed);
      setPinModalOpen(false);
      setPinValue("");
      showShellToast(
        `Switched operator to ${switched.full_name || switched.user.username} (${switched.staff_profile.role}).`
      );
      const targetRoute = getDefaultRouteForRole(
        switched.user,
        switched.staff_profile
      );
      router.replace(targetRoute);
    } catch (err) {
      setPinError(
        extractApiError(err, "Invalid POS PIN or inactive staff account.")
      );
    } finally {
      setPinSubmitting(false);
    }
  }

  function handleLogout() {
    setProfileMenuOpen(false);
    logout();
    router.replace("/login");
  }

  const superAdmin = isSuperAdmin(user, staffProfile);
  const mustChangePassword = Boolean(staffProfile?.must_change_password);
  const displayName =
    user && (user.first_name || user.last_name)
      ? `${user.first_name} ${user.last_name}`.trim()
      : user?.username || "Staff";
  const role: StaffRole = resolveEffectiveRole(user, staffProfile);
  const visibleNavItems = NAV_ITEMS.filter((item) =>
    canAccessRoute(item.href, user, staffProfile)
  );
  const hasRouteAccess = canAccessRoute(pathname, user, staffProfile);
  const defaultWorkspaceHref = getDefaultRouteForRole(user, staffProfile);
  const warehouseLabel = selectedBranch
    ? `${selectedBranch.name} (${selectedBranch.code})`
    : "CottonKing Main Warehouse";

  const activeNav = NAV_ITEMS.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  );
  const pageTitle = title || activeNav?.label || "CottonKing";

  if (!hasHydrated || !isAuthenticated || !accessToken) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#0b1120] text-slate-300 gap-3">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
        <p className="text-sm text-slate-400">Verifying session...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100 flex">
      {/* Shell Toast */}
      {shellToast && (
        <div
          role="status"
          className="fixed top-20 right-5 z-[70] flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/95 px-4 py-3 text-xs font-medium text-emerald-100 shadow-2xl backdrop-blur-xl"
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{shellToast}</span>
        </div>
      )}

      {/* Mobile Sidebar Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-slate-800/90 bg-[#0f172a] transition-all duration-200 lg:static ${
          collapsed ? "w-[76px]" : "w-64"
        } ${mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}
      >
        {/* Brand Logo Header */}
        <div className="flex h-16 items-center justify-between border-b border-slate-800/80 px-4">
          <Link
            href={defaultWorkspaceHref}
            className="flex items-center gap-2.5 overflow-hidden"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 border border-emerald-500/25 overflow-hidden p-1">
              <Image
                src="/assets/cottonking_logo.png"
                alt="CottonKing"
                width={32}
                height={32}
                priority
                className="h-full w-full object-contain"
              />
            </div>
            {!collapsed && (
              <span className="truncate text-base font-bold tracking-tight text-white">
                CottonKing
              </span>
            )}
          </Link>

          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden lg:inline-flex rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition cursor-pointer"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const navLabel =
              item.href === "/staff" && !superAdmin
                ? "Staff Directory"
                : item.label;
            const isActive =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            const isOrdersItem = item.href === "/orders";
            const isReturnsItem = item.href === "/returns";
            const isNotifItem = item.href === "/notifications";

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                title={collapsed ? navLabel : undefined}
                className={`relative group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 shadow-sm"
                    : "text-slate-400 border border-transparent hover:bg-slate-800/70 hover:text-slate-100"
                }`}
              >
                <Icon
                  className={`h-[18px] w-[18px] shrink-0 transition ${
                    isActive
                      ? "text-emerald-400"
                      : "text-slate-400 group-hover:text-slate-200"
                  }`}
                />
                {!collapsed && (
                  <span className="truncate flex-1">{navLabel}</span>
                )}

                {isOrdersItem && pendingOrdersCount > 0 && !collapsed && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/50 bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300 animate-pulse">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                    {pendingOrdersCount}
                  </span>
                )}
                {isOrdersItem && pendingOrdersCount > 0 && collapsed && (
                  <span className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-amber-400 animate-pulse ring-2 ring-[#0f172a]" />
                )}

                {isReturnsItem && pendingReturnsCount > 0 && !collapsed && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-orange-500/50 bg-orange-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-orange-300">
                    {pendingReturnsCount}
                  </span>
                )}
                {isReturnsItem && pendingReturnsCount > 0 && collapsed && (
                  <span className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-orange-400 ring-2 ring-[#0f172a]" />
                )}

                {isNotifItem && unreadNotificationsCount > 0 && !collapsed && (
                  <span className="inline-flex items-center rounded-full border border-rose-500/50 bg-rose-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-300">
                    {unreadNotificationsCount > 99
                      ? "99+"
                      : unreadNotificationsCount}
                  </span>
                )}
                {isNotifItem && unreadNotificationsCount > 0 && collapsed && (
                  <span className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-rose-400 ring-2 ring-[#0f172a]" />
                )}
              </Link>
            );
          })}
        </nav>

        {/* Sidebar Footer */}
        <div className="border-t border-slate-800/80 p-3">
          <button
            type="button"
            onClick={handleLogout}
            title={collapsed ? "Logout" : undefined}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-300 hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-300 transition cursor-pointer"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-800/90 bg-[#0b1120]/90 px-4 sm:px-6 backdrop-blur-xl">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base sm:text-lg font-semibold text-white">
                {pageTitle}
              </h1>
              {subtitle && (
                <p className="hidden sm:block truncate text-xs text-slate-400">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Static Single-Warehouse Badge */}
            <div className="hidden sm:flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5">
              <Warehouse className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span className="text-xs font-semibold text-emerald-200 truncate max-w-[140px] sm:max-w-[220px]">
                {warehouseLabel}
              </span>
            </div>

            {/* Live Notification Bell Dropdown */}
            {canViewNotifications && (
              <div className="relative" ref={notifContainerRef}>
                <button
                  type="button"
                  onClick={() => {
                    const next = !notifDropdownOpen;
                    setNotifDropdownOpen(next);
                    setProfileMenuOpen(false);
                    if (next) void refreshNotifications();
                  }}
                  aria-label="Notifications"
                  className="relative inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900/90 p-2 text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300 transition cursor-pointer"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotificationsCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-rose-500 px-1 font-mono text-[10px] font-bold text-white shadow-md ring-2 ring-[#0b1120]">
                      {unreadNotificationsCount > 99
                        ? "99+"
                        : unreadNotificationsCount}
                    </span>
                  )}
                </button>

                {notifDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-slate-800 bg-[#0f172a] shadow-2xl shadow-black/70 overflow-hidden z-50">
                    <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-white">
                          Notifications
                        </span>
                        {unreadNotificationsCount > 0 && (
                          <span className="rounded-full bg-rose-500/20 border border-rose-500/35 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-300">
                            {unreadNotificationsCount} unread
                          </span>
                        )}
                      </div>
                      {unreadNotificationsCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          disabled={markingAllRead}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                          <span>Mark All Read</span>
                        </button>
                      )}
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-800/70">
                      {recentNotifications.length === 0 ? (
                        <div className="px-4 py-8 text-center text-xs text-slate-500">
                          No notifications yet.
                        </div>
                      ) : (
                        recentNotifications.map((item) => {
                          const meta =
                            NOTIFICATION_TYPE_STYLE[item.notification_type] ??
                            NOTIFICATION_TYPE_STYLE.LOW_STOCK;
                          const NIcon = meta.icon;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => void handleNotificationClick(item)}
                              className={`w-full text-left flex items-start gap-3 px-4 py-3 transition hover:bg-slate-800/60 cursor-pointer ${
                                item.is_read ? "opacity-65" : "bg-slate-900/40"
                              }`}
                            >
                              <div
                                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${meta.bg}`}
                              >
                                <NIcon className={`h-4 w-4 ${meta.color}`} />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-start justify-between gap-2">
                                  <p className="text-xs font-semibold text-white truncate">
                                    {item.title}
                                  </p>
                                  {!item.is_read && (
                                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                                  )}
                                </div>
                                <p className="mt-0.5 text-[11px] text-slate-400 line-clamp-2">
                                  {item.message}
                                </p>
                                <p className="mt-1 text-[10px] text-slate-500">
                                  {formatShortTimestamp(item.created_at)}
                                </p>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>

                    <div className="border-t border-slate-800 bg-slate-950/60 px-4 py-2.5 text-center">
                      <Link
                        href="/notifications"
                        onClick={() => setNotifDropdownOpen(false)}
                        className="text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                      >
                        View All Notifications &rarr;
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Online / Offline Badge */}
            <div
              className={`hidden md:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                isOnline
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : "border-rose-500/30 bg-rose-500/10 text-rose-300"
              }`}
            >
              {isOnline ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <Wifi className="h-3 w-3" />
                  <span>Online</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-3 w-3" />
                  <span>Offline</span>
                </>
              )}
            </div>

            {/* Interactive User Profile Dropdown Menu */}
            <div className="relative" ref={profileMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen((prev) => !prev);
                  setNotifDropdownOpen(false);
                }}
                aria-expanded={profileMenuOpen}
                className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/80 hover:border-emerald-500/40 px-3 py-1.5 transition cursor-pointer"
              >
                <div className="flex flex-col text-right leading-tight">
                  <span className="text-xs font-semibold text-white max-w-[110px] sm:max-w-[130px] truncate">
                    {displayName}
                  </span>
                </div>
                <span
                  className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${ROLE_BADGE_STYLES[role]}`}
                >
                  {role}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                    profileMenuOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {profileMenuOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-slate-800 bg-[#0f172a] shadow-2xl shadow-black/70 overflow-hidden z-50">
                  <div className="border-b border-slate-800 px-4 py-3 bg-slate-950/50">
                    <p className="text-xs font-bold text-white truncate">
                      {displayName}
                    </p>
                    <p className="text-[11px] font-mono text-slate-400 truncate">
                      @{user?.username}
                      {staffProfile?.phone ? ` • ${staffProfile.phone}` : ""}
                    </p>
                  </div>

                  <div className="p-1.5 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setPinValue("");
                        setPinError(null);
                        setPinModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-200 hover:bg-emerald-500/15 hover:text-emerald-300 transition cursor-pointer"
                    >
                      <UserCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                      <span>Switch Operator (PIN)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setPwdCurrent("");
                        setPwdNew("");
                        setPwdConfirm("");
                        setPwdPosPin("");
                        setPwdError(null);
                        setPwdModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-white transition cursor-pointer"
                    >
                      <KeyRound className="h-4 w-4 text-sky-400 shrink-0" />
                      <span>Change Password / POS PIN</span>
                    </button>

                    <div className="my-1 border-t border-slate-800" />

                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/15 transition cursor-pointer"
                    >
                      <LogOut className="h-4 w-4 shrink-0" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1600px] w-full mx-auto">
          {hasRouteAccess ? (
            children
          ) : (
            <div className="mx-auto mt-16 max-w-md rounded-2xl border border-rose-500/35 bg-slate-900/90 p-8 text-center shadow-2xl">
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/15">
                <ShieldAlert className="h-6 w-6 text-rose-400" />
              </div>
              <h2 className="text-lg font-bold text-white">
                Access Restricted
              </h2>
              <p className="mt-2 text-xs text-slate-400 leading-relaxed">
                Your current role (
                <strong className="font-mono text-rose-300">{role}</strong>)
                does not have permission to view this page. Contact a CottonKing
                SuperAdmin if you need elevated access.
              </p>
              <Link
                href={defaultWorkspaceHref}
                className="mt-6 inline-flex items-center justify-center rounded-xl bg-emerald-500 hover:bg-emerald-400 px-5 py-2.5 text-xs font-bold text-slate-950 transition"
              >
                Back to Allowed Workspace
              </Link>
            </div>
          )}
        </main>
      </div>

      {/* NON-DISMISSIBLE FORCED FIRST-TIME PASSWORD CHANGE GATE */}
      {mustChangePassword && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4 backdrop-blur-md">
          <div className="w-full max-w-md rounded-2xl border border-emerald-500/40 bg-[#0f172a] p-6 shadow-2xl">
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-emerald-500/35 bg-emerald-500/15">
                <ShieldCheck className="h-6 w-6 text-emerald-400" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">
                  Set Your New Password
                </h2>
                <p className="text-xs text-slate-400">
                  For your security, please replace your temporary password
                  before accessing CottonKing.
                </p>
              </div>
            </div>

            {forcedError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{forcedError}</span>
              </div>
            )}

            <form onSubmit={handleForcedPasswordSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  New Password * (min 6 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoFocus
                  value={forcedNewPwd}
                  onChange={(e) => setForcedNewPwd(e.target.value)}
                  placeholder="Choose a strong personal password"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Confirm New Password *
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={forcedConfirmPwd}
                  onChange={(e) => setForcedConfirmPwd(e.target.value)}
                  placeholder="Re-enter your new password"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Quick POS PIN (optional, 4–6 digits)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={forcedPosPin}
                  onChange={(e) =>
                    setForcedPosPin(e.target.value.replace(/\D/g, ""))
                  }
                  placeholder="e.g. 4821"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-xs font-medium text-slate-400 hover:text-rose-300 transition cursor-pointer"
                >
                  Sign Out
                </button>
                <button
                  type="submit"
                  disabled={forcedSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-5 py-2.5 text-xs font-bold text-slate-950 transition disabled:opacity-60 cursor-pointer"
                >
                  {forcedSaving && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>Save Password &amp; Continue</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QUICK POS PIN SWITCH MODAL */}
      {pinModalOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs rounded-2xl border border-slate-700 bg-[#0f172a] p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-bold text-white">
                  Switch Operator (PIN)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => !pinSubmitting && setPinModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {pinError && (
              <div className="mb-3 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0 mt-0.5" />
                <span>{pinError}</span>
              </div>
            )}

            <form onSubmit={handlePinSwitchSubmit} className="space-y-3">
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                value={pinValue}
                onChange={(e) =>
                  setPinValue(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="Enter 4–6 digit PIN"
                className="w-full rounded-xl border border-emerald-500/40 bg-slate-950 px-3 py-3 text-center font-mono text-xl font-bold tracking-[0.35em] text-emerald-300 placeholder:text-xs placeholder:tracking-normal placeholder:font-normal placeholder:text-slate-500 outline-none focus:border-emerald-400"
              />

              {/* Compact Numeric Keypad */}
              <div className="grid grid-cols-3 gap-2">
                {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() =>
                      setPinValue((prev) =>
                        prev.length < 6 ? prev + digit : prev
                      )
                    }
                    className="rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 py-2.5 font-mono text-sm font-bold text-white transition cursor-pointer"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setPinValue("")}
                  className="rounded-xl border border-slate-800 bg-slate-950 hover:bg-slate-800 py-2.5 text-[11px] font-semibold text-slate-400 hover:text-white transition cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPinValue((prev) => (prev.length < 6 ? prev + "0" : prev))
                  }
                  className="rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 py-2.5 font-mono text-sm font-bold text-white transition cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => setPinValue((prev) => prev.slice(0, -1))}
                  aria-label="Backspace"
                  className="flex items-center justify-center rounded-xl border border-slate-800 bg-slate-950 hover:bg-slate-800 py-2.5 text-slate-300 hover:text-white transition cursor-pointer"
                >
                  <Delete className="h-4 w-4" />
                </button>
              </div>

              <button
                type="submit"
                disabled={pinSubmitting || pinValue.length < 4}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 py-2.5 text-xs font-bold text-slate-950 transition disabled:opacity-50 cursor-pointer"
              >
                {pinSubmitting && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                <span>Switch Operator</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* SELF-SERVICE CHANGE PASSWORD / POS PIN MODAL */}
      {pwdModalOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0f172a] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-emerald-400" />
                <h2 className="text-base font-bold text-white">
                  Change Password / POS PIN
                </h2>
              </div>
              <button
                type="button"
                onClick={() => !pwdSaving && setPwdModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {pwdError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{pwdError}</span>
              </div>
            )}

            <form onSubmit={handleChangePasswordSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Current Password *
                </label>
                <input
                  type="password"
                  required
                  autoFocus
                  value={pwdCurrent}
                  onChange={(e) => setPwdCurrent(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  New Password * (min 6 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={pwdNew}
                  onChange={(e) => setPwdNew(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Confirm New Password *
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={pwdConfirm}
                  onChange={(e) => setPwdConfirm(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Update Quick POS PIN (optional, 4–6 digits)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={pwdPosPin}
                  onChange={(e) =>
                    setPwdPosPin(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="Leave blank to keep existing PIN"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={pwdSaving}
                  onClick={() => setPwdModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={pwdSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {pwdSaving && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>Update Security</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

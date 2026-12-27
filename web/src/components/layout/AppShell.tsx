"use client";

import { ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Crown,
  FileCheck2,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Package,
  ReceiptText,
  Settings,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  UserCog,
  Users,
  Warehouse,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";

import api from "@/lib/api";
import {
  canAccessRoute,
  getDefaultRouteForRole,
  resolveEffectiveRole,
} from "@/lib/permissions";
import { isSuperAdmin, useAuthStore } from "@/store/authStore";
import type { FieldOrderAPI, PaginatedResponse, StaffRole } from "@/types/pos";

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
  { label: "GRN & Top Sheets", href: "/grn-topsheet", icon: FileCheck2 },
  { label: "Purchases", href: "/purchases", icon: ShoppingBag },
  { label: "Customers & Vendors", href: "/parties", icon: Users },
  { label: "Accounting", href: "/accounting", icon: BookOpen },
  { label: "Staff & Attendance", href: "/staff", icon: UserCog },
  { label: "Settings", href: "/settings", icon: Settings },
];

const ROLE_BADGE_STYLES: Record<StaffRole, string> = {
  SUPERADMIN: "bg-purple-500/15 text-purple-300 border-purple-500/30",
  ADMIN: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  MANAGER: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  ACCOUNTANT: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  CASHIER: "bg-slate-700/60 text-slate-200 border-slate-600/60",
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
  const logout = useAuthStore((s) => s.logout);

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getServerOnlineSnapshot
  );

  useEffect(() => {
    if (!hasHydrated) return;
    if (!isAuthenticated || !accessToken) {
      router.replace("/login");
      return;
    }
    void fetchMe();
    void fetchBranches();
  }, [hasHydrated, isAuthenticated, accessToken, fetchMe, fetchBranches, router]);

  // Poll live active pending field orders every 30s for the sidebar pulsing amber badge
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

  function handleLogout() {
    logout();
    router.replace("/login");
  }

  const superAdmin = isSuperAdmin(user, staffProfile);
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
  const pageTitle = title || activeNav?.label || "CottonKing POS";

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
            href="/dashboard"
            className="flex items-center gap-2.5 overflow-hidden"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30">
              <Crown className="h-5 w-5 text-emerald-400" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold tracking-tight text-white">
                  CottonKing <span className="text-emerald-400">POS</span>
                </p>
                <p className="truncate text-[10px] font-medium uppercase tracking-widest text-slate-400">
                  Retail Suite
                </p>
              </div>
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
              item.href === "/staff" && !superAdmin ? "Staff Directory" : item.label;
            const isActive =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            const isOrdersItem = item.href === "/orders";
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
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5">
              <Warehouse className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span className="text-xs font-semibold text-emerald-200 truncate max-w-[160px] sm:max-w-[240px]">
                {warehouseLabel}
              </span>
            </div>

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

            {/* User & Role Badge */}
            <div className="hidden sm:flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-1.5">
              <div className="flex flex-col text-right leading-tight">
                <span className="text-xs font-semibold text-white max-w-[120px] truncate">
                  {displayName}
                </span>
              </div>
              <span
                className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${ROLE_BADGE_STYLES[role]}`}
              >
                {role}
              </span>
            </div>

            {/* Top Bar Logout Button */}
            <button
              type="button"
              onClick={handleLogout}
              title="Logout"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300 transition cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Logout</span>
            </button>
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
    </div>
  );
}

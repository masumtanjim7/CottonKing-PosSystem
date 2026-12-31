"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  CheckCheck,
  ClipboardList,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Truck,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import api from "@/lib/api";
import type {
  NotificationAPI,
  NotificationListResponse,
  NotificationType,
} from "@/types/pos";

type FilterTab = "ALL" | "UNREAD" | "LOW_STOCK" | "NEW_ORDER" | "RETURN_PENDING";

const FILTER_TABS: Array<{ id: FilterTab; label: string }> = [
  { id: "ALL", label: "All" },
  { id: "UNREAD", label: "Unread" },
  { id: "LOW_STOCK", label: "Low Stock" },
  { id: "NEW_ORDER", label: "New Orders" },
  { id: "RETURN_PENDING", label: "Returns" },
];

const TYPE_META: Record<
  NotificationType,
  { label: string; icon: typeof Bell; badge: string; iconBg: string }
> = {
  LOW_STOCK: {
    label: "Low Stock",
    icon: AlertTriangle,
    badge: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    iconBg: "bg-amber-500/15 border-amber-500/30 text-amber-300",
  },
  OUT_OF_STOCK: {
    label: "Out of Stock",
    icon: AlertTriangle,
    badge: "bg-rose-500/15 text-rose-300 border-rose-500/30",
    iconBg: "bg-rose-500/15 border-rose-500/30 text-rose-300",
  },
  NEW_ORDER: {
    label: "New Order",
    icon: ClipboardList,
    badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    iconBg: "bg-emerald-500/15 border-emerald-500/30 text-emerald-300",
  },
  RETURN_PENDING: {
    label: "Return Check",
    icon: RotateCcw,
    badge: "bg-orange-500/15 text-orange-300 border-orange-500/30",
    iconBg: "bg-orange-500/15 border-orange-500/30 text-orange-300",
  },
  DELIVERY_UPDATE: {
    label: "Delivery",
    icon: Truck,
    badge: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    iconBg: "bg-sky-500/15 border-sky-500/30 text-sky-300",
  },
  PASSWORD_RESET_REQUEST: {
    label: "Password Reset",
    icon: KeyRound,
    badge: "bg-purple-500/15 text-purple-300 border-purple-500/30",
    iconBg: "bg-purple-500/15 border-purple-500/30 text-purple-300",
  },
};

function formatTimestamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function NotificationsPage() {
  const router = useRouter();

  const [activeFilter, setActiveFilter] = useState<FilterTab>("ALL");
  const [notifications, setNotifications] = useState<NotificationAPI[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadNotifications = useCallback(async (filter: FilterTab) => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | boolean | number> = {
        page_size: 100,
      };
      if (filter === "UNREAD") {
        params.unread_only = true;
      } else if (filter === "NEW_ORDER") {
        params.notification_type = "NEW_ORDER";
      } else if (filter === "RETURN_PENDING") {
        params.notification_type = "RETURN_PENDING";
      }
      const { data } = await api.get<NotificationListResponse>(
        "/core/notifications/",
        { params }
      );
      setNotifications(Array.isArray(data.results) ? data.results : []);
      setUnreadCount(typeof data.unread_count === "number" ? data.unread_count : 0);
    } catch {
      setError("Failed to load notifications from the server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadNotifications(activeFilter);
    }, 0);
    return () => window.clearTimeout(t);
  }, [activeFilter, loadNotifications]);

  const displayedItems = useMemo(() => {
    if (activeFilter === "LOW_STOCK") {
      return notifications.filter(
        (n) =>
          n.notification_type === "LOW_STOCK" ||
          n.notification_type === "OUT_OF_STOCK"
      );
    }
    return notifications;
  }, [notifications, activeFilter]);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  }

  async function handleMarkRead(item: NotificationAPI) {
    if (item.is_read) return;
    setBusyId(item.id);
    try {
      await api.post(`/core/notifications/${item.id}/mark-read/`);
      setNotifications((prev) =>
        activeFilter === "UNREAD"
          ? prev.filter((n) => n.id !== item.id)
          : prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      window.dispatchEvent(new Event("cottonking:notifications-changed"));
    } catch {
      setError("Could not mark notification as read.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleOpenNotification(item: NotificationAPI) {
    if (!item.is_read) {
      await handleMarkRead(item);
    }
    if (item.link_url) {
      router.push(item.link_url);
    }
  }

  async function handleMarkAllRead() {
    setMarkingAll(true);
    setError(null);
    try {
      const { data } = await api.post<{ marked_count: number }>(
        "/core/notifications/mark-all-read/"
      );
      setUnreadCount(0);
      setNotifications((prev) =>
        activeFilter === "UNREAD"
          ? []
          : prev.map((n) => ({ ...n, is_read: true }))
      );
      window.dispatchEvent(new Event("cottonking:notifications-changed"));
      showToast(
        `Marked ${data.marked_count} notification${
          data.marked_count === 1 ? "" : "s"
        } as read.`
      );
    } catch {
      setError("Could not mark all notifications as read.");
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <AppShell
      title="Notifications"
      subtitle="Live warehouse alerts for low stock, field orders, returns & deliveries"
    >
      <div className="space-y-6">
        {/* Top Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex flex-wrap items-center gap-2">
            {FILTER_TABS.map((tab) => {
              const active = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                    active
                      ? "bg-emerald-500 text-slate-950 shadow-sm"
                      : "border border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700 hover:text-white"
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.id === "UNREAD" && unreadCount > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        active
                          ? "bg-slate-950/20 text-slate-950"
                          : "bg-rose-500/20 text-rose-300"
                      }`}
                    >
                      {unreadCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadNotifications(activeFilter)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-white transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => void handleMarkAllRead()}
              disabled={markingAll || unreadCount === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 px-3.5 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {markingAll ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCheck className="h-3.5 w-3.5" />
              )}
              <span>Mark All Read</span>
            </button>
          </div>
        </div>

        {toast && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-200">
            <Check className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-200">
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Notifications List */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 overflow-hidden">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-400 gap-2">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
              <span className="text-xs">Loading notifications...</span>
            </div>
          ) : displayedItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center px-4">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-800 bg-slate-950 text-slate-500">
                <Bell className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-white">
                All caught up!
              </p>
              <p className="mt-1 text-xs text-slate-400">
                No notifications match the selected filter right now.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {displayedItems.map((item) => {
                const meta =
                  TYPE_META[item.notification_type] ?? TYPE_META.LOW_STOCK;
                const Icon = meta.icon;
                return (
                  <div
                    key={item.id}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 transition ${
                      item.is_read
                        ? "bg-transparent hover:bg-slate-800/30"
                        : "bg-emerald-500/[0.04] hover:bg-emerald-500/[0.07]"
                    }`}
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${meta.iconBg}`}
                      >
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {!item.is_read && (
                            <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
                          )}
                          <h3 className="text-sm font-semibold text-white">
                            {item.title}
                          </h3>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${meta.badge}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                          {item.message}
                        </p>
                        <p className="mt-1.5 text-[11px] text-slate-500">
                          {formatTimestamp(item.created_at)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                      {!item.is_read && (
                        <button
                          type="button"
                          onClick={() => void handleMarkRead(item)}
                          disabled={busyId === item.id}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300 transition cursor-pointer disabled:opacity-50"
                        >
                          {busyId === item.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          <span>Mark Read</span>
                        </button>
                      )}
                      {item.link_url && (
                        <button
                          type="button"
                          onClick={() => void handleOpenNotification(item)}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/15 border border-emerald-500/35 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 transition cursor-pointer"
                        >
                          <span>Open</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}

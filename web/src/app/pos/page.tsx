"use client";

import {
  FormEvent,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Barcode,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  CreditCard,
  Loader2,
  Minus,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  ShoppingCart,
  Tag,
  Trash2,
  User,
  X,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import A4InvoiceModal from "@/components/pos/A4InvoiceModal";
import CheckoutModal, {
  type CheckoutCartLine,
} from "@/components/pos/CheckoutModal";
import DeliveryChalanModal from "@/components/pos/DeliveryChalanModal";
import ShiftBar from "@/components/pos/ShiftBar";
import ThermalReceiptModal from "@/components/pos/ThermalReceiptModal";
import api, { extractApiError, fetchAllPages } from "@/lib/api";
import { formatBDT } from "@/lib/format";
import {
  getPendingSalesCount,
  type LocalCustomer,
  type LocalVariant,
  playScanBeep,
  syncCatalogToLocal,
  syncPendingSales,
} from "@/lib/offlineDb";
import { useAuthStore } from "@/store/authStore";
import type {
  BarcodeLookupResponse,
  BusinessSetting,
  CashRegisterShift,
  FieldOrderAPI,
  MissingGrnAlertResponse,
  ReceiptData,
  SaleType,
  StaffDirectoryOption,
} from "@/types/pos";

interface CartItem {
  variant: LocalVariant;
  quantity: number;
  lineDiscount: number;
  matchedClientBarcode?: string | null;
  matchedClientName?: string | null;
}

interface ComputedPosCartLine extends CheckoutCartLine {
  matchedClientBarcode?: string | null;
  matchedClientName?: string | null;
}

interface HeldCart {
  id: string;
  heldAt: string;
  saleType: SaleType;
  customerId: string | null;
  customerLabel: string;
  orderDiscount: number;
  items: CartItem[];
}

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "warning" | "error";
}

const HELD_CARTS_KEY = "cottonking_pos_held_carts";

function loadHeldCarts(): HeldCart[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HELD_CARTS_KEY);
    return raw ? (JSON.parse(raw) as HeldCart[]) : [];
  } catch {
    return [];
  }
}

function saveHeldCarts(carts: HeldCart[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HELD_CARTS_KEY, JSON.stringify(carts));
  } catch {
    // ignore storage quota error
  }
}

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

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function PosTerminalContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryOrderId = searchParams.get("order_id");

  const user = useAuthStore((s) => s.user);
  const branches = useAuthStore((s) => s.branches);
  const selectedBranch = useAuthStore((s) => s.selectedBranch);
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);

  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getServerOnlineSnapshot
  );

  // Use CottonKing Main Warehouse by default
  const effectiveBranch = useMemo(() => {
    if (selectedBranch) return selectedBranch;
    return (
      branches.find((b) => b.branch_type === "WAREHOUSE") ?? branches[0] ?? null
    );
  }, [selectedBranch, branches]);
  const branchId = effectiveBranch?.id ?? null;

  // Catalog & offline state
  const [variants, setVariants] = useState<LocalVariant[]>([]);
  const [customers, setCustomers] = useState<LocalCustomer[]>([]);
  const [businessSetting, setBusinessSetting] =
    useState<BusinessSetting | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [isOfflineCache, setIsOfflineCache] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);

  // Shift state
  const [activeShift, setActiveShift] = useState<CashRegisterShift | null>(
    null
  );

  // Field Order linkup & 3-staff directory
  const [pendingOrders, setPendingOrders] = useState<FieldOrderAPI[]>([]);
  const [linkedFieldOrder, setLinkedFieldOrder] =
    useState<FieldOrderAPI | null>(null);
  const [staffDirectory, setStaffDirectory] = useState<StaffDirectoryOption[]>(
    []
  );
  const [orderPoQuery, setOrderPoQuery] = useState("");
  const [orderPoLoading, setOrderPoLoading] = useState(false);
  const loadedQueryOrderRef = useRef<string | null>(null);

  // Automatic Missing GRN Alert when Outlet or Wholesale Customer is selected
  const [missingGrnAlert, setMissingGrnAlert] = useState<{
    key: string;
    data: MissingGrnAlertResponse;
  } | null>(null);
  const [missingGrnExpanded, setMissingGrnExpanded] = useState(false);

  // Search, scanner & filter state
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [scanFlash, setScanFlash] = useState<"ok" | "miss" | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");

  // Cart & billing state
  const [saleType, setSaleType] = useState<SaleType>("RETAIL");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [selectedOutletId, setSelectedOutletId] = useState<string>("");
  const [customerSearch, setCustomerSearch] = useState("");
  const [orderDiscountInput, setOrderDiscountInput] = useState("0");
  const [heldCarts, setHeldCarts] = useState<HeldCart[]>(() => loadHeldCarts());
  const [heldModalOpen, setHeldModalOpen] = useState(false);

  // Checkout & printable document modal state
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<ReceiptData | null>(null);
  const [docViewMode, setDocViewMode] = useState<"thermal" | "a4" | "chalan">(
    "thermal"
  );

  // Toast feedback
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback(
    (message: string, tone: "success" | "warning" | "error" = "success") => {
      const id = Date.now();
      setToast({ id, message, tone });
      window.setTimeout(() => {
        setToast((current) => (current?.id === id ? null : current));
      }, 4200);
    },
    []
  );

  // Load catalog + branch stock into IndexedDB (with automatic offline fallback)
  const refreshCatalog = useCallback(
    async (targetBranchId: string) => {
      const [result, pendingCount] = await Promise.all([
        syncCatalogToLocal(targetBranchId),
        getPendingSalesCount(),
      ]);
      setVariants(result.variants);
      setCustomers(result.customers);
      setBusinessSetting(result.businessSetting);
      setIsOfflineCache(result.fromCache);
      setPendingSyncCount(pendingCount);
      setCatalogLoading(false);
    },
    []
  );

  useEffect(() => {
    if (!hasHydrated || !accessToken || !branchId) return;
    let active = true;

    Promise.all([syncCatalogToLocal(branchId), getPendingSalesCount()])
      .then(([result, pendingCount]) => {
        if (!active) return;
        setVariants(result.variants);
        setCustomers(result.customers);
        setBusinessSetting(result.businessSetting);
        setIsOfflineCache(result.fromCache);
        setPendingSyncCount(pendingCount);
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, branchId]);

  // Manual & auto-triggered sync of queued offline sales
  const handleSyncNow = useCallback(async () => {
    if (!branchId) return;
    setIsSyncing(true);
    try {
      const summary = await syncPendingSales();
      setPendingSyncCount(summary.remaining_count);

      await refreshCatalog(branchId);

      if (summary.attempted === 0) {
        showToast("Catalog & branch stock synced from server.", "success");
      } else if (summary.failed_count > 0) {
        showToast(
          `Synced ${summary.synced_count} sale(s); ${summary.failed_count} failed to sync.`,
          "warning"
        );
      } else if (summary.discrepancy_count > 0) {
        showToast(
          `Synced ${summary.synced_count} offline sale(s) (${summary.discrepancy_count} flagged with negative stock discrepancy).`,
          "warning"
        );
      } else {
        showToast(
          `Successfully synced ${summary.synced_count} queued offline sale(s).`,
          "success"
        );
      }
    } catch {
      showToast(
        "Unable to sync with server right now. Queued sales remain safe locally.",
        "warning"
      );
    } finally {
      setIsSyncing(false);
    }
  }, [branchId, refreshCatalog, showToast]);

  // Auto-sync queued sales whenever browser comes back online
  useEffect(() => {
    const onBrowserOnline = () => {
      void (async () => {
        const pending = await getPendingSalesCount();
        if (pending > 0) {
          await handleSyncNow();
        } else if (branchId) {
          await refreshCatalog(branchId);
        }
      })();
    };

    window.addEventListener("online", onBrowserOnline);
    return () => window.removeEventListener("online", onBrowserOnline);
  }, [branchId, handleSyncNow, refreshCatalog]);

  // Load pending field orders & staff directory for Order-to-Chalan linkup
  const refreshPendingOrders = useCallback(async () => {
    try {
      const orders = await fetchAllPages<FieldOrderAPI>(
        "/transactions/field-orders/",
        { active_queue: true }
      );
      setPendingOrders(orders);
    } catch {
      // ignore offline errors
    }
  }, []);

  useEffect(() => {
    if (!hasHydrated || !accessToken || !isOnline) return;
    let active = true;
    Promise.all([
      fetchAllPages<FieldOrderAPI>("/transactions/field-orders/", {
        active_queue: true,
      }).catch(() => [] as FieldOrderAPI[]),
      api
        .get<StaffDirectoryOption[]>("/core/staff/directory/")
        .then((r) => r.data)
        .catch(() => [] as StaffDirectoryOption[]),
    ]).then(([orders, staff]) => {
      if (!active) return;
      setPendingOrders(orders);
      setStaffDirectory(staff);
    });
    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, isOnline]);

  // Apply a FieldOrder into the POS cart (Wholesale TP mode + Customer + Outlet)
  const applyFieldOrder = useCallback(
    (order: FieldOrderAPI) => {
      setLinkedFieldOrder(order);
      setSaleType("WHOLESALE");
      setSelectedCustomerId(order.customer || "");
      setSelectedOutletId(order.outlet || "");
      setOrderDiscountInput("0");

      const nextCart: CartItem[] = order.items.map((item) => {
        const localMatch = variants.find((v) => v.id === item.variant);
        const tp = Number(item.trade_price) || 0;
        const mrpVal = Number(item.mrp) || tp;
        const variantObj: LocalVariant = localMatch
          ? {
              ...localMatch,
              trade_price: tp > 0 ? tp : localMatch.trade_price,
              wholesale_price: tp > 0 ? tp : localMatch.wholesale_price,
              mrp: mrpVal > 0 ? mrpVal : localMatch.mrp,
            }
          : {
              id: item.variant,
              product_name: item.product_name,
              sku: item.sku,
              barcode: item.scanned_barcode || null,
              base_barcode: "",
              barcodes: item.scanned_barcode ? [item.scanned_barcode] : [],
              barcode_meta: [],
              size: item.size || "",
              color: item.color || "",
              pack_size: item.pack_size || "",
              retail_price: mrpVal,
              wholesale_price: tp,
              trade_price: tp,
              mrp: mrpVal,
              vat_rate: 5,
              category_name: "Wholesale",
              branch_stock: 0,
              low_stock_threshold: 10,
              branch_id: branchId || "",
            };

        return {
          variant: variantObj,
          quantity: item.quantity,
          lineDiscount: 0,
          matchedClientBarcode: item.scanned_barcode || null,
          matchedClientName: item.scanned_barcode ? order.customer_name : null,
        };
      });

      setCart(nextCart);
      showToast(
        `Loaded Field Order ${order.order_number} (${order.outlet_name || order.customer_name}) in Wholesale TP mode.`,
        "success"
      );
    },
    [variants, branchId, showToast]
  );

  // Auto-load order when navigated via /pos?order_id=<id>
  useEffect(() => {
    if (
      !hasHydrated ||
      !accessToken ||
      !queryOrderId ||
      catalogLoading ||
      loadedQueryOrderRef.current === queryOrderId
    ) {
      return;
    }
    loadedQueryOrderRef.current = queryOrderId;

    let active = true;
    api
      .get<FieldOrderAPI>(`/transactions/field-orders/${queryOrderId}/`)
      .then(({ data }) => {
        if (active) {
          applyFieldOrder(data);
        }
      })
      .catch(() => {
        if (active) {
          showToast("Unable to load requested field order.", "error");
        }
      });

    return () => {
      active = false;
    };
  }, [
    hasHydrated,
    accessToken,
    queryOrderId,
    catalogLoading,
    applyFieldOrder,
    showToast,
  ]);

  function handleClearLinkedOrder() {
    setLinkedFieldOrder(null);
    if (queryOrderId) {
      router.replace("/pos");
    }
  }

  async function handleOrderPoLookup(e: FormEvent) {
    e.preventDefault();
    const q = orderPoQuery.trim();
    if (!q) return;

    setOrderPoLoading(true);
    try {
      const { data } = await api.get<FieldOrderAPI>(
        "/transactions/field-orders/lookup/",
        { params: { q } }
      );
      applyFieldOrder(data);
      playScanBeep(true);
      setOrderPoQuery("");
    } catch (err) {
      playScanBeep(false);
      showToast(
        extractApiError(err, `No pending order found for "${q}".`),
        "error"
      );
    } finally {
      setOrderPoLoading(false);
    }
  }

  // Auto-focus barcode scanner input on initial mount
  useEffect(() => {
    barcodeInputRef.current?.focus();
  }, []);

  // Derived categories & filtered variants
  const categories = useMemo(() => {
    const names = Array.from(
      new Set(variants.map((v) => v.category_name).filter(Boolean))
    ).sort();
    return ["ALL", ...names];
  }, [variants]);

  const filteredVariants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return variants.filter((v) => {
      if (selectedCategory !== "ALL" && v.category_name !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        v.product_name.toLowerCase().includes(q) ||
        v.sku.toLowerCase().includes(q) ||
        (v.barcode && v.barcode.toLowerCase().includes(q)) ||
        (v.base_barcode && v.base_barcode.toLowerCase().includes(q)) ||
        (v.barcodes && v.barcodes.some((bc) => bc.toLowerCase().includes(q))) ||
        v.size.toLowerCase().includes(q) ||
        v.color.toLowerCase().includes(q) ||
        v.pack_size.toLowerCase().includes(q)
      );
    });
  }, [variants, selectedCategory, searchQuery]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.group_name && c.group_name.toLowerCase().includes(q))
    );
  }, [customers, customerSearch]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId]
  );

  const customerOutlets = useMemo(
    () => (selectedCustomer?.outlets || []).filter((o) => o.is_active),
    [selectedCustomer]
  );

  const selectedOutlet = useMemo(
    () => customerOutlets.find((o) => o.id === selectedOutletId) ?? null,
    [customerOutlets, selectedOutletId]
  );

  // Automatic Missing GRN check whenever an Outlet or Wholesale Customer is selected
  const grnAlertQueryKey = selectedOutletId
    ? `outlet:${selectedOutletId}`
    : selectedCustomerId &&
      (saleType === "WHOLESALE" ||
        (selectedCustomer?.outlets?.length ?? 0) > 0 ||
        selectedCustomer?.group_name?.toLowerCase().includes("wholesale"))
    ? `customer:${selectedCustomerId}`
    : "";

  useEffect(() => {
    if (!hasHydrated || !accessToken || !isOnline || !grnAlertQueryKey) return;
    let active = true;
    const [kind, id] = grnAlertQueryKey.split(":");
    const params = kind === "outlet" ? { outlet: id } : { customer: id };

    api
      .get<MissingGrnAlertResponse>("/transactions/sales/missing-grn-alert/", {
        params,
      })
      .then(({ data }) => {
        if (active) {
          setMissingGrnAlert({ key: grnAlertQueryKey, data });
        }
      })
      .catch(() => {
        // non-blocking
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, isOnline, grnAlertQueryKey]);

  const activeMissingGrn =
    grnAlertQueryKey && missingGrnAlert?.key === grnAlertQueryKey
      ? missingGrnAlert.data
      : null;

  // Map variantId -> quantity currently in cart (for card badges)
  const cartQtyByVariant = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart) {
      map.set(item.variant.id, item.quantity);
    }
    return map;
  }, [cart]);

  // Compute unit price based on Retail (MRP) / Wholesale (TP) mode
  const getEffectivePrice = useCallback(
    (variant: LocalVariant): number => {
      if (saleType === "WHOLESALE") {
        if (variant.trade_price > 0) return variant.trade_price;
        if (variant.wholesale_price > 0) return variant.wholesale_price;
      }
      return variant.mrp > 0 ? variant.mrp : variant.retail_price;
    },
    [saleType]
  );

  // Add variant to cart (preserving client barcode attribution if scanned via VariantBarcode)
  const addToCart = useCallback(
    (
      variant: LocalVariant,
      clientMatch?: { barcode: string; customerName?: string | null }
    ) => {
      setCart((prev) => {
        const idx = prev.findIndex((item) => item.variant.id === variant.id);
        if (idx >= 0) {
          return prev.map((item, i) =>
            i === idx
              ? {
                  ...item,
                  quantity: item.quantity + 1,
                  ...(clientMatch
                    ? {
                        matchedClientBarcode: clientMatch.barcode,
                        matchedClientName: clientMatch.customerName ?? null,
                      }
                    : {}),
                }
              : item
          );
        }
        return [
          ...prev,
          {
            variant,
            quantity: 1,
            lineDiscount: 0,
            matchedClientBarcode: clientMatch?.barcode ?? null,
            matchedClientName: clientMatch?.customerName ?? null,
          },
        ];
      });
    },
    []
  );

  function updateQuantity(variantId: string, delta: number) {
    setCart((prev) =>
      prev
        .map((item) =>
          item.variant.id === variantId
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  }

  function updateLineDiscount(variantId: string, discountValue: string) {
    const num = Number(discountValue);
    const safe = Number.isFinite(num) && num >= 0 ? num : 0;
    setCart((prev) =>
      prev.map((item) =>
        item.variant.id === variantId ? { ...item, lineDiscount: safe } : item
      )
    );
  }

  function removeFromCart(variantId: string) {
    setCart((prev) => prev.filter((item) => item.variant.id !== variantId));
  }

  // Barcode scanner Enter handler (Keyboard Wedge compatible, resolves Mother & Client Barcodes)
  async function handleBarcodeSubmit(e: FormEvent) {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    const codeLower = code.toLowerCase();

    let matched: LocalVariant | undefined;
    let clientMatch:
      | { barcode: string; customerName?: string | null }
      | undefined;

    // 1. Check local Dexie-backed client barcodes first
    for (const v of variants) {
      const meta = (v.barcode_meta || []).find(
        (m) => m.barcode.toLowerCase() === codeLower
      );
      if (meta) {
        matched = v;
        clientMatch = {
          barcode: meta.barcode,
          customerName: meta.customer_name,
        };
        break;
      }
      if ((v.barcodes || []).some((bc) => bc.toLowerCase() === codeLower)) {
        matched = v;
        clientMatch = { barcode: code, customerName: null };
        break;
      }
    }

    // 2. Fall back to local Mother Product barcode, base_barcode, or SKU
    if (!matched) {
      matched = variants.find(
        (v) =>
          (v.barcode && v.barcode.toLowerCase() === codeLower) ||
          (v.base_barcode && v.base_barcode.toLowerCase() === codeLower) ||
          v.sku.toLowerCase() === codeLower
      );
    }

    // 3. Online fallback lookup via /catalog/variants/lookup/?barcode=<code>
    if (!matched && isOnline) {
      try {
        const { data } = await api.get<BarcodeLookupResponse>(
          "/catalog/variants/lookup/",
          {
            params: {
              barcode: code,
              ...(branchId ? { branch: branchId } : {}),
            },
          }
        );
        const activeBarcodes = (data.barcodes || []).filter((b) => b.is_active);
        const mrpVal = Number(data.mrp) || Number(data.retail_price) || 0;
        const tpVal =
          Number(data.trade_price) || Number(data.wholesale_price) || 0;
        matched = {
          id: data.id,
          product_name: data.product_name,
          sku: data.sku,
          barcode: data.barcode,
          base_barcode: data.base_barcode || "",
          barcodes: activeBarcodes.map((b) => b.barcode),
          barcode_meta: activeBarcodes.map((b) => ({
            barcode: b.barcode,
            customer_id: b.customer,
            customer_name: b.customer_name,
            client_item_name: b.client_item_name || "",
          })),
          size: data.size || "",
          color: data.color || "",
          pack_size: data.pack_size || "",
          retail_price: Number(data.retail_price) || mrpVal,
          wholesale_price: Number(data.wholesale_price) || tpVal,
          trade_price: tpVal,
          mrp: mrpVal,
          vat_rate: Number(data.vat_rate) || 0,
          category_name: data.category_name || "Uncategorized",
          branch_stock: data.warehouse_stock ?? 0,
          low_stock_threshold: data.low_stock_threshold ?? 10,
          branch_id: branchId || "",
        };
        if (data.matched_via === "CLIENT_BARCODE") {
          clientMatch = {
            barcode: data.matched_barcode,
            customerName: data.matched_customer?.name ?? null,
          };
        }
      } catch {
        // not found on server either
      }
    }

    if (matched) {
      addToCart(matched, clientMatch);
      playScanBeep(true);
      setScanFlash("ok");
      const priceTag =
        saleType === "WHOLESALE"
          ? `TP ${formatBDT(getEffectivePrice(matched))}`
          : `MRP ${formatBDT(getEffectivePrice(matched))}`;
      if (clientMatch) {
        showToast(
          `Client barcode ${clientMatch.barcode}${
            clientMatch.customerName ? ` (${clientMatch.customerName})` : ""
          } → ${matched.product_name} • ${priceTag}`,
          "success"
        );
      } else {
        showToast(
          `Scanned: ${matched.product_name} (${matched.sku}) • ${priceTag}`,
          "success"
        );
      }
    } else {
      playScanBeep(false);
      setScanFlash("miss");
      showToast(`No product found for barcode/SKU "${code}"`, "error");
    }

    setBarcodeInput("");
    window.setTimeout(() => setScanFlash(null), 450);
    barcodeInputRef.current?.focus();
  }

  // Cart totals computation
  const computedLines: ComputedPosCartLine[] = useMemo(() => {
    return cart.map((item) => {
      const unitPrice = getEffectivePrice(item.variant);
      const gross = round2(unitPrice * item.quantity);
      const lineDiscount = Math.min(gross, round2(item.lineDiscount));
      const taxable = Math.max(0, round2(gross - lineDiscount));
      const vatAmount = round2((taxable * (item.variant.vat_rate || 0)) / 100);
      const lineTotal = round2(taxable + vatAmount);
      return {
        variant: item.variant,
        quantity: item.quantity,
        unitPrice,
        lineDiscount,
        vatAmount,
        lineTotal,
        matchedClientBarcode: item.matchedClientBarcode ?? null,
        matchedClientName: item.matchedClientName ?? null,
      };
    });
  }, [cart, getEffectivePrice]);

  const subtotal = useMemo(
    () =>
      round2(
        computedLines.reduce(
          (sum, line) => sum + round2(line.unitPrice * line.quantity),
          0
        )
      ),
    [computedLines]
  );

  const lineDiscountsTotal = useMemo(
    () =>
      round2(computedLines.reduce((sum, line) => sum + line.lineDiscount, 0)),
    [computedLines]
  );

  const parsedOrderDiscount = Number(orderDiscountInput);
  const orderDiscount =
    Number.isFinite(parsedOrderDiscount) && parsedOrderDiscount > 0
      ? round2(parsedOrderDiscount)
      : 0;

  const totalDiscount = round2(lineDiscountsTotal + orderDiscount);

  const vatTotal = useMemo(
    () => round2(computedLines.reduce((sum, line) => sum + line.vatAmount, 0)),
    [computedLines]
  );

  const grandTotal = round2(Math.max(0, subtotal - totalDiscount + vatTotal));

  // Keyboard shortcuts: F2 -> focus barcode, F9 -> open checkout modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        barcodeInputRef.current?.focus();
        barcodeInputRef.current?.select();
      } else if (e.key === "F9") {
        e.preventDefault();
        if (cart.length > 0 && effectiveBranch && !activeReceipt) {
          setCheckoutOpen(true);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cart.length, effectiveBranch, activeReceipt]);

  // Hold / Resume cart handlers
  function handleHoldCart() {
    if (cart.length === 0) return;
    const held: HeldCart = {
      id: `hold-${Date.now()}`,
      heldAt: new Date().toISOString(),
      saleType,
      customerId: selectedCustomer?.id ?? null,
      customerLabel: selectedCustomer?.name || "Walk-in Customer",
      orderDiscount,
      items: cart,
    };
    const next = [held, ...heldCarts];
    setHeldCarts(next);
    saveHeldCarts(next);
    setCart([]);
    setSelectedCustomerId("");
    setOrderDiscountInput("0");
    showToast("Active cart placed on hold.", "success");
  }

  function handleResumeCart(held: HeldCart) {
    setCart(held.items);
    setSaleType(held.saleType);
    setSelectedCustomerId(held.customerId || "");
    setOrderDiscountInput(String(held.orderDiscount || 0));
    const remaining = heldCarts.filter((c) => c.id !== held.id);
    setHeldCarts(remaining);
    saveHeldCarts(remaining);
    setHeldModalOpen(false);
    showToast("Resumed held cart.", "success");
  }

  function handleDeleteHeldCart(id: string) {
    const remaining = heldCarts.filter((c) => c.id !== id);
    setHeldCarts(remaining);
    saveHeldCarts(remaining);
  }

  function handleSaleCompleted(receipt: ReceiptData, queuedOffline: boolean) {
    setCheckoutOpen(false);
    setDocViewMode(
      linkedFieldOrder
        ? "chalan"
        : receipt.sale_type === "WHOLESALE"
        ? "a4"
        : "thermal"
    );
    setActiveReceipt(receipt);
    setCart([]);
    setSelectedCustomerId("");
    setSelectedOutletId("");
    setLinkedFieldOrder(null);
    setOrderDiscountInput("0");
    if (queryOrderId) {
      router.replace("/pos");
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("cottonking:field-orders-changed"));
    }
    void refreshPendingOrders();

    if (queuedOffline) {
      showToast(
        `Offline mode: Sale ${receipt.invoice_number} saved to local queue & ready to print.`,
        "warning"
      );
      void getPendingSalesCount().then(setPendingSyncCount);
      // Reflect local decremented stock in UI
      if (branchId) {
        void refreshCatalog(branchId);
      }
    } else {
      showToast(
        `Sale ${receipt.invoice_number} completed (${formatBDT(receipt.total_amount)}).`,
        "success"
      );
      if (branchId) {
        void refreshCatalog(branchId);
      }
    }
  }

  function handleNewSale() {
    setActiveReceipt(null);
    window.setTimeout(() => barcodeInputRef.current?.focus(), 60);
  }

  const cashierDisplayName =
    user && (user.first_name || user.last_name)
      ? `${user.first_name} ${user.last_name}`.trim()
      : user?.username || "Cashier";

  return (
    <AppShell
      title="POS Terminal"
      subtitle={
        effectiveBranch
          ? `${effectiveBranch.code} — ${effectiveBranch.name} • F2 Scan • F9 Checkout`
          : "Select a branch to start billing"
      }
    >
      {/* Floating Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed top-20 right-5 z-50 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium shadow-2xl backdrop-blur-xl max-w-md ${
            toast.tone === "success"
              ? "border-emerald-500/40 bg-emerald-950/90 text-emerald-100"
              : toast.tone === "warning"
              ? "border-amber-500/40 bg-amber-950/90 text-amber-100"
              : "border-rose-500/40 bg-rose-950/90 text-rose-100"
          }`}
        >
          {toast.tone === "success" ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle
              className={`h-4 w-4 shrink-0 ${
                toast.tone === "warning" ? "text-amber-400" : "text-rose-400"
              }`}
            />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Shift Management & Offline Sync Strip */}
      <ShiftBar
        branch={effectiveBranch}
        activeShift={activeShift}
        onShiftChange={setActiveShift}
        pendingSyncCount={pendingSyncCount}
        isSyncing={isSyncing}
        onSyncNow={() => void handleSyncNow()}
        isOfflineCache={isOfflineCache}
        isOnline={isOnline}
        onToast={showToast}
      />

      {/* Load Pending Field Order Strip & Active Order Banner */}
      <div className="mb-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/75 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <ClipboardList className="h-4 w-4 text-amber-400 shrink-0" />
          <form
            onSubmit={handleOrderPoLookup}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              aria-label="Load Order or PO Number"
              value={orderPoQuery}
              onChange={(e) => setOrderPoQuery(e.target.value)}
              placeholder="Load Order # or PO # + Enter..."
              className="w-56 rounded-xl border border-amber-500/40 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white placeholder:text-slate-500 outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              disabled={orderPoLoading || !orderPoQuery.trim()}
              className="inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1.5 text-xs font-bold text-amber-300 disabled:opacity-45 cursor-pointer"
            >
              {orderPoLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <span>Load</span>
              )}
            </button>
          </form>

          <select
            id="load-pending-order-select"
            aria-label="Select pending field order"
            value={linkedFieldOrder?.id ?? ""}
            onChange={(e) => {
              const id = e.target.value;
              if (!id) {
                handleClearLinkedOrder();
                return;
              }
              const picked = pendingOrders.find((o) => o.id === id);
              if (picked) {
                applyFieldOrder(picked);
              }
            }}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-white outline-none focus:border-emerald-400 min-w-[230px]"
          >
            <option value="">
              {pendingOrders.length > 0
                ? `Or pick from ${pendingOrders.length} pending order(s)...`
                : "No active pending orders in queue"}
            </option>
            {pendingOrders.map((ord) => (
              <option key={ord.id} value={ord.id}>
                {ord.order_number}
                {ord.po_number ? ` [${ord.po_number}]` : ""} —{" "}
                {ord.outlet_name || ord.customer_name} (
                {ord.items.reduce((a, b) => a + b.quantity, 0)} units)
              </option>
            ))}
          </select>
        </div>

        {linkedFieldOrder && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs text-amber-200">
            <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
            <span>
              Fulfilling Order:{" "}
              <strong className="font-mono text-amber-300">
                {linkedFieldOrder.order_number}
              </strong>
              {linkedFieldOrder.po_number
                ? ` • PO: ${linkedFieldOrder.po_number}`
                : ""}
              {linkedFieldOrder.order_taker_name
                ? ` • Taker: ${linkedFieldOrder.order_taker_name}`
                : ""}
            </span>
            <button
              type="button"
              onClick={handleClearLinkedOrder}
              title="Unlink order"
              className="rounded p-0.5 text-amber-300 hover:bg-amber-500/20 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Split POS Terminal Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT PANE: Barcode Scanner, Search, Categories & Product Variants */}
        <section className="lg:col-span-7 xl:col-span-8 space-y-4">
          {/* Barcode Scanner & Search Controls */}
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              {/* Dedicated Barcode Scanner Input */}
              <form
                onSubmit={handleBarcodeSubmit}
                className="sm:col-span-6 relative"
              >
                <Barcode className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-400" />
                <input
                  ref={barcodeInputRef}
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder="Scan barcode or type SKU + Enter (F2)"
                  className={`w-full rounded-xl border bg-slate-950 pl-10 pr-16 py-2.5 font-mono text-xs text-white placeholder:text-slate-500 outline-none transition ${
                    scanFlash === "ok"
                      ? "border-emerald-400 ring-2 ring-emerald-500/40"
                      : scanFlash === "miss"
                      ? "border-rose-400 ring-2 ring-rose-500/40"
                      : "border-emerald-500/40 focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20"
                  }`}
                />
                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                  F2
                </span>
              </form>

              {/* Fast Search Input */}
              <div className="sm:col-span-6 relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search product, SKU, size, color..."
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-8 py-2.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400/70"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition cursor-pointer ${
                    selectedCategory === cat
                      ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-300"
                      : "border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                  }`}
                >
                  {cat === "ALL" ? `All (${variants.length})` : cat}
                </button>
              ))}
            </div>
          </div>

          {/* Product Variant Cards Grid */}
          {catalogLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 animate-pulse">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-36 rounded-2xl border border-slate-800 bg-slate-900/60 p-4"
                />
              ))}
            </div>
          ) : filteredVariants.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/50 p-10 text-center">
              <Search className="mx-auto h-8 w-8 text-slate-600 mb-2" />
              <p className="text-sm font-medium text-slate-300">
                No matching variants found
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Try clearing the search filter or syncing the catalog.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {filteredVariants.map((variant) => {
                const displayPrice = getEffectivePrice(variant);
                const inCartQty = cartQtyByVariant.get(variant.id) ?? 0;
                const stockClass =
                  variant.branch_stock <= 0
                    ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                    : variant.branch_stock <= variant.low_stock_threshold
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";

                return (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => addToCart(variant)}
                    className={`group relative text-left rounded-2xl border p-4 transition cursor-pointer flex flex-col justify-between min-h-[144px] ${
                      inCartQty > 0
                        ? "border-emerald-500/60 bg-emerald-950/20 shadow-md shadow-emerald-950/30"
                        : "border-slate-800/90 bg-slate-900/70 hover:border-emerald-500/40 hover:bg-slate-900"
                    }`}
                  >
                    {inCartQty > 0 && (
                      <span className="absolute -top-2 -right-2 inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-emerald-400 px-1.5 font-mono text-xs font-bold text-slate-950 shadow">
                        {inCartQty}
                      </span>
                    )}

                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-white group-hover:text-emerald-200 leading-snug line-clamp-2">
                          {variant.product_name}
                        </h3>
                      </div>

                      <p className="mt-1 font-mono text-[11px] text-slate-400">
                        {variant.sku}
                      </p>

                      {/* Size / Color / Pack Badges */}
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {variant.size && (
                          <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-200">
                            {variant.size}
                          </span>
                        )}
                        {variant.color && (
                          <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                            {variant.color}
                          </span>
                        )}
                        {variant.pack_size && (
                          <span className="rounded-md bg-sky-500/15 border border-sky-500/25 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                            {variant.pack_size}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between gap-2">
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-mono text-base font-bold text-emerald-400">
                          {formatBDT(displayPrice)}
                        </span>
                        <span className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[9px] font-semibold uppercase text-slate-400">
                          {saleType === "WHOLESALE" ? "TP" : "MRP"}
                        </span>
                      </div>
                      <span
                        className={`inline-flex items-center rounded-lg border px-2 py-0.5 font-mono text-[11px] font-semibold ${stockClass}`}
                      >
                        Stock: {variant.branch_stock}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* RIGHT PANE: Active Cart, Customer, Hold/Resume & Totals */}
        <aside className="lg:col-span-5 xl:col-span-4 rounded-2xl border border-slate-800/90 bg-slate-900/85 flex flex-col overflow-hidden lg:sticky lg:top-20 max-h-[calc(100vh-7rem)]">
          {/* Cart Header & Retail/Wholesale Toggle */}
          <div className="border-b border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-bold text-white">
                  Active Cart ({cart.reduce((a, b) => a + b.quantity, 0)})
                </h2>
              </div>

              {/* Retail / Wholesale Mode Toggle */}
              <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-0.5">
                <button
                  type="button"
                  onClick={() => setSaleType("RETAIL")}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                    saleType === "RETAIL"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Retail
                </button>
                <button
                  type="button"
                  onClick={() => setSaleType("WHOLESALE")}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                    saleType === "WHOLESALE"
                      ? "bg-sky-500/20 text-sky-300"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Wholesale
                </button>
              </div>
            </div>

            {/* Customer Picker with Quick Phone Search */}
            <div className="space-y-1.5">
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="Quick search customer by phone or name..."
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-emerald-400/60"
                />
              </div>
              <select
                aria-label="Select customer"
                value={selectedCustomerId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedCustomerId(nextId);
                  setSelectedOutletId("");
                  const cust = customers.find((c) => c.id === nextId);
                  if (cust?.group_name?.toLowerCase().includes("wholesale")) {
                    setSaleType("WHOLESALE");
                  }
                }}
                className="w-full rounded-lg border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-100 outline-none focus:border-emerald-400"
              >
                <option value="">Walk-in Customer (Default)</option>
                {filteredCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.phone}
                    {c.group_name ? ` [${c.group_name}]` : ""}
                  </option>
                ))}
              </select>

              {/* Delivery Outlet / Showroom Selector when B2B customer has outlets */}
              {customerOutlets.length > 0 && (
                <div className="pt-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-300 mb-1">
                    <Building2 className="h-3 w-3" />
                    <span>Delivery Showroom / Outlet</span>
                  </div>
                  <select
                    aria-label="Select delivery outlet"
                    value={selectedOutletId}
                    onChange={(e) => setSelectedOutletId(e.target.value)}
                    className="w-full rounded-lg border border-emerald-500/40 bg-slate-950 px-3 py-2 text-xs font-medium text-emerald-100 outline-none focus:border-emerald-400"
                  >
                    <option value="">Head Office / Select Showroom...</option>
                    {customerOutlets.map((outlet) => (
                      <option key={outlet.id} value={outlet.id}>
                        {outlet.name}
                        {outlet.outlet_code ? ` (${outlet.outlet_code})` : ""}
                      </option>
                    ))}
                  </select>
                  {selectedOutlet?.address && (
                    <p className="mt-1 text-[10px] text-slate-400 truncate">
                      Addr: {selectedOutlet.address}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Hold & Resume Controls */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleHoldCart}
                disabled={cart.length === 0}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-950/70 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <PauseCircle className="h-3.5 w-3.5 text-amber-400" />
                <span>Hold Cart</span>
              </button>
              <button
                type="button"
                onClick={() => setHeldModalOpen(true)}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border py-1.5 text-xs font-medium transition cursor-pointer ${
                  heldCarts.length > 0
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                    : "border-slate-800 bg-slate-950/60 text-slate-400 hover:bg-slate-800"
                }`}
              >
                <PlayCircle className="h-3.5 w-3.5" />
                <span>Resume ({heldCarts.length})</span>
              </button>
            </div>

            {/* Automatic Missing GRN Warning Banner */}
            {activeMissingGrn && activeMissingGrn.missing_count > 0 && (
              <div className="rounded-xl border border-amber-500/50 bg-amber-500/15 p-3 text-xs text-amber-100 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-amber-200 leading-snug">
                        Missing GRN Alert: {activeMissingGrn.missing_count}{" "}
                        previous Chalan
                        {activeMissingGrn.missing_count !== 1 ? "s" : ""} for{" "}
                        {selectedOutlet ? "this outlet" : "this client"} have no
                        GRN yet
                      </p>
                      <Link
                        href="/grn-topsheet"
                        className="text-[10px] font-semibold text-amber-300 underline hover:text-amber-100"
                      >
                        Open GRN &amp; Top Sheets →
                      </Link>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMissingGrnExpanded((prev) => !prev)}
                    aria-label="Toggle missing GRN chalans"
                    className="rounded-lg p-1 text-amber-300 hover:bg-amber-500/20 cursor-pointer shrink-0"
                  >
                    {missingGrnExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                {missingGrnExpanded && (
                  <div className="max-h-32 overflow-y-auto space-y-1 border-t border-amber-500/30 pt-2">
                    {activeMissingGrn.chalans.map((ch) => (
                      <div
                        key={ch.id}
                        className="flex items-center justify-between gap-2 text-[11px] font-mono"
                      >
                        <span className="font-bold text-amber-200 truncate">
                          {ch.chalan_number || ch.invoice_number}
                        </span>
                        <span className="text-amber-200/80 shrink-0">
                          {new Date(ch.sold_at).toLocaleDateString("en-GB", {
                            day: "2-digit",
                            month: "short",
                          })}{" "}
                          • {formatBDT(ch.total_amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Cart Items List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 min-h-[200px]">
            {computedLines.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center py-10 text-center text-slate-500">
                <ShoppingCart className="h-9 w-9 text-slate-700 mb-2" />
                <p className="text-xs font-medium text-slate-400">
                  Cart is empty
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 max-w-[210px]">
                  Scan a barcode (F2) or click any CottonKing variant card to
                  start billing.
                </p>
              </div>
            ) : (
              computedLines.map((line) => (
                <div
                  key={line.variant.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">
                        {line.variant.product_name}
                      </p>
                      <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                        {line.variant.sku}
                        {line.variant.size ? ` • ${line.variant.size}` : ""}
                        {line.variant.color ? ` • ${line.variant.color}` : ""}
                      </p>
                      {line.matchedClientBarcode && (
                        <span className="mt-1 inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                          <Barcode className="h-2.5 w-2.5 shrink-0" />
                          <span className="truncate">
                            {line.matchedClientName
                              ? `${line.matchedClientName} • ${line.matchedClientBarcode}`
                              : `Client Barcode: ${line.matchedClientBarcode}`}
                          </span>
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFromCart(line.variant.id)}
                      aria-label={`Remove ${line.variant.sku}`}
                      className="rounded-lg p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    {/* Qty Controls */}
                    <div className="inline-flex items-center rounded-lg border border-slate-700 bg-slate-900">
                      <button
                        type="button"
                        onClick={() => updateQuantity(line.variant.id, -1)}
                        className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-l-lg cursor-pointer"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-8 text-center font-mono text-xs font-bold text-white">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateQuantity(line.variant.id, 1)}
                        className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-r-lg cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>

                    {/* Line Discount Input */}
                    <div className="flex items-center gap-1">
                      <Tag className="h-3 w-3 text-slate-500" />
                      <input
                        type="number"
                        min="0"
                        step="1"
                        aria-label="Line discount"
                        value={line.lineDiscount || ""}
                        onChange={(e) =>
                          updateLineDiscount(line.variant.id, e.target.value)
                        }
                        placeholder="Disc ৳"
                        className="w-16 rounded-md border border-slate-800 bg-slate-900 px-1.5 py-1 font-mono text-[11px] text-amber-300 placeholder:text-slate-600 outline-none focus:border-emerald-400"
                      />
                    </div>

                    {/* Line Total */}
                    <div className="text-right">
                      <p className="font-mono text-xs font-bold text-emerald-400">
                        {formatBDT(line.lineTotal)}
                      </p>
                      <p className="font-mono text-[10px] text-slate-500">
                        @{formatBDT(line.unitPrice)}
                      </p>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Totals Breakdown & Checkout CTA */}
          <div className="border-t border-slate-800 bg-slate-950/90 p-4 space-y-3">
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>Subtotal</span>
                <span className="font-mono text-slate-200">
                  {formatBDT(subtotal)}
                </span>
              </div>

              <div className="flex items-center justify-between text-slate-400">
                <span>Order Discount (&#2547;)</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={orderDiscountInput}
                  onChange={(e) => setOrderDiscountInput(e.target.value)}
                  className="w-24 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-right font-mono text-xs text-amber-300 outline-none focus:border-emerald-400"
                />
              </div>

              {totalDiscount > 0 && (
                <div className="flex justify-between text-amber-300">
                  <span>Total Discount</span>
                  <span className="font-mono">-{formatBDT(totalDiscount)}</span>
                </div>
              )}

              <div className="flex justify-between text-slate-400">
                <span>VAT</span>
                <span className="font-mono text-slate-200">
                  {formatBDT(vatTotal)}
                </span>
              </div>

              <div className="flex justify-between items-baseline border-t border-slate-800 pt-2.5">
                <span className="text-sm font-bold text-white">Grand Total</span>
                <span className="font-mono text-2xl font-extrabold text-emerald-400">
                  {formatBDT(grandTotal)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  setOrderDiscountInput("0");
                }}
                disabled={cart.length === 0}
                className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-3 text-xs font-semibold text-slate-400 hover:bg-slate-800 hover:text-rose-300 disabled:opacity-40 cursor-pointer"
              >
                Clear
              </button>

              <button
                type="button"
                onClick={() => setCheckoutOpen(true)}
                disabled={cart.length === 0 || !effectiveBranch}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 px-4 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-950/50 transition disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <CreditCard className="h-4 w-4" />
                <span>Checkout</span>
                <span className="rounded bg-slate-950/20 px-1.5 py-0.5 font-mono text-[10px]">
                  F9
                </span>
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Held Carts Drawer / Modal */}
      {heldModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                Held Carts ({heldCarts.length})
              </h2>
              <button
                type="button"
                onClick={() => setHeldModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {heldCarts.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                No carts currently on hold.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto">
                {heldCarts.map((held) => (
                  <div
                    key={held.id}
                    className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">
                        {held.customerLabel} ({held.saleType})
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {held.items.reduce((a, b) => a + b.quantity, 0)} item(s)
                        &bull;{" "}
                        {new Date(held.heldAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleResumeCart(held)}
                        className="rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-xs font-semibold text-slate-950 cursor-pointer"
                      >
                        Resume
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteHeldCart(held.id)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Split Payment & B2B Checkout Modal */}
      {effectiveBranch && checkoutOpen && (
        <CheckoutModal
          key={`${linkedFieldOrder?.id ?? "direct"}-${selectedOutlet?.id ?? "no-outlet"}-${saleType}`}
          isOpen={checkoutOpen}
          onClose={() => setCheckoutOpen(false)}
          branch={effectiveBranch}
          activeShift={activeShift}
          customer={selectedCustomer}
          selectedOutlet={selectedOutlet}
          linkedFieldOrder={linkedFieldOrder}
          staffDirectory={staffDirectory}
          saleType={saleType}
          items={computedLines}
          subtotal={subtotal}
          orderDiscount={orderDiscount}
          totalDiscount={totalDiscount}
          vatTotal={vatTotal}
          grandTotal={grandTotal}
          cashierName={cashierDisplayName}
          businessSetting={businessSetting}
          isOnline={isOnline}
          onSaleCompleted={handleSaleCompleted}
        />
      )}

      {/* Printable Receipt / A4 Invoice / Delivery Chalan Modals */}
      {activeReceipt && docViewMode === "thermal" && (
        <ThermalReceiptModal
          receipt={activeReceipt}
          onNewSale={handleNewSale}
          onSwitchToA4={() => setDocViewMode("a4")}
          onSwitchToChalan={() => setDocViewMode("chalan")}
        />
      )}
      {activeReceipt && docViewMode === "a4" && (
        <A4InvoiceModal receipt={activeReceipt} onClose={handleNewSale} />
      )}
      {activeReceipt && docViewMode === "chalan" && (
        <DeliveryChalanModal receipt={activeReceipt} onClose={handleNewSale} />
      )}
    </AppShell>
  );
}

export default function PosTerminalPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#0b1120] text-slate-400 gap-2">
          <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
          <span className="text-sm">Loading POS Terminal...</span>
        </div>
      }
    >
      <PosTerminalContent />
    </Suspense>
  );
}

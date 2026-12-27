import Dexie, { type EntityTable } from "dexie";

import api from "@/lib/api";
import type {
  BranchStockAPI,
  BusinessSetting,
  CustomerAPI,
  CustomerOutletAPI,
  PaginatedResponse,
  ProductVariantAPI,
  SaleBatchSyncResponse,
  SaleCreatePayload,
} from "@/types/pos";

export interface LocalVariantBarcodeMeta {
  barcode: string;
  customer_id: string | null;
  customer_name: string | null;
  client_item_name: string;
}

export interface LocalVariant {
  id: string;
  product_name: string;
  sku: string;
  barcode: string | null;
  base_barcode: string;
  barcodes: string[];
  barcode_meta: LocalVariantBarcodeMeta[];
  size: string;
  color: string;
  pack_size: string;
  retail_price: number;
  wholesale_price: number;
  trade_price: number;
  mrp: number;
  vat_rate: number;
  category_name: string;
  branch_stock: number;
  low_stock_threshold: number;
  branch_id: string;
}

export interface LocalCustomer {
  id: string;
  name: string;
  phone: string;
  barcode_prefix: string;
  group_name: string | null;
  default_discount_percent: number;
  credit_balance: number;
  outlets: CustomerOutletAPI[];
}

export type PendingSyncStatus = "PENDING" | "FAILED";

export interface PendingSaleRecord {
  client_sale_uuid: string;
  payload: SaleCreatePayload;
  created_at: string;
  sync_status: PendingSyncStatus;
  error_message?: string;
}

class CottonKingOfflineDB extends Dexie {
  variants!: EntityTable<LocalVariant, "id">;
  customers!: EntityTable<LocalCustomer, "id">;
  pendingSales!: EntityTable<PendingSaleRecord, "client_sale_uuid">;

  constructor() {
    super("CottonKingPOSOfflineDB");
    this.version(1).stores({
      variants: "id, sku, barcode, category_name, branch_id",
      customers: "id, phone, name",
      pendingSales: "client_sale_uuid, sync_status, created_at",
    });
    this.version(2).stores({
      variants: "id, sku, barcode, base_barcode, *barcodes, category_name, branch_id",
      customers: "id, phone, name",
      pendingSales: "client_sale_uuid, sync_status, created_at",
    });
  }
}

export const offlineDb = new CottonKingOfflineDB();

const BUSINESS_SETTING_CACHE_KEY = "cottonking_business_setting";

export function getCachedBusinessSetting(): BusinessSetting | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(BUSINESS_SETTING_CACHE_KEY);
    return raw ? (JSON.parse(raw) as BusinessSetting) : null;
  } catch {
    return null;
  }
}

export function setCachedBusinessSetting(setting: BusinessSetting): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      BUSINESS_SETTING_CACHE_KEY,
      JSON.stringify(setting)
    );
  } catch {
    // ignore quota errors
  }
}

async function fetchAllPages<T>(
  endpoint: string,
  params: Record<string, string | boolean | number> = {}
): Promise<T[]> {
  const results: T[] = [];
  let page = 1;

  while (true) {
    const { data } = await api.get<PaginatedResponse<T>>(endpoint, {
      params: { ...params, page },
    });
    if (Array.isArray(data.results)) {
      results.push(...data.results);
    }
    if (!data.next) {
      break;
    }
    page += 1;
    if (page > 100) break; // safety cap
  }
  return results;
}

export interface CatalogSyncResult {
  variants: LocalVariant[];
  customers: LocalCustomer[];
  businessSetting: BusinessSetting | null;
  fromCache: boolean;
}

/**
 * Fetches variants, branch stock, customers, and business settings from the API
 * and caches them in IndexedDB. Falls back seamlessly to IndexedDB when offline.
 */
export async function syncCatalogToLocal(
  branchId: string
): Promise<CatalogSyncResult> {
  try {
    const [variantsApi, stockApi, customersApi, settingRes] = await Promise.all([
      fetchAllPages<ProductVariantAPI>("/catalog/variants/", {
        is_active: true,
      }),
      branchId
        ? fetchAllPages<BranchStockAPI>("/inventory/branch-stock/", {
            branch: branchId,
          })
        : Promise.resolve<BranchStockAPI[]>([]),
      fetchAllPages<CustomerAPI>("/parties/customers/", { is_active: true }),
      api
        .get<BusinessSetting>("/core/settings/")
        .then((res) => res.data)
        .catch(() => getCachedBusinessSetting()),
    ]);

    if (settingRes) {
      setCachedBusinessSetting(settingRes);
    }

    const stockByVariant = new Map<string, number>();
    for (const row of stockApi) {
      stockByVariant.set(row.variant, row.quantity);
    }

    const localVariants: LocalVariant[] = variantsApi.map((v) => {
      const activeBarcodes = (v.barcodes || []).filter((b) => b.is_active);
      const mrpVal = Number(v.mrp) || Number(v.retail_price) || 0;
      const tpVal = Number(v.trade_price) || Number(v.wholesale_price) || 0;
      return {
        id: v.id,
        product_name: v.product_name,
        sku: v.sku,
        barcode: v.barcode,
        base_barcode: v.base_barcode || "",
        barcodes: activeBarcodes.map((b) => b.barcode),
        barcode_meta: activeBarcodes.map((b) => ({
          barcode: b.barcode,
          customer_id: b.customer,
          customer_name: b.customer_name,
          client_item_name: b.client_item_name || "",
        })),
        size: v.size || "",
        color: v.color || "",
        pack_size: v.pack_size || "",
        retail_price: Number(v.retail_price) || mrpVal,
        wholesale_price: Number(v.wholesale_price) || tpVal,
        trade_price: tpVal,
        mrp: mrpVal,
        vat_rate: Number(v.vat_rate) || 0,
        category_name: v.category_name || "Uncategorized",
        branch_stock: stockByVariant.get(v.id) ?? 0,
        low_stock_threshold: v.low_stock_threshold ?? 10,
        branch_id: branchId,
      };
    });

    const localCustomers: LocalCustomer[] = customersApi.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      barcode_prefix: c.barcode_prefix || "",
      group_name: c.group_name,
      default_discount_percent: Number(c.group_discount_percent) || 0,
      credit_balance: Number(c.credit_balance) || 0,
      outlets: Array.isArray(c.outlets) ? c.outlets : [],
    }));

    await offlineDb.transaction(
      "rw",
      offlineDb.variants,
      offlineDb.customers,
      async () => {
        await offlineDb.variants.clear();
        await offlineDb.variants.bulkPut(localVariants);
        await offlineDb.customers.clear();
        await offlineDb.customers.bulkPut(localCustomers);
      }
    );

    return {
      variants: localVariants,
      customers: localCustomers,
      businessSetting: settingRes,
      fromCache: false,
    };
  } catch {
    const [cachedVariants, cachedCustomers] = await Promise.all([
      offlineDb.variants.toArray(),
      offlineDb.customers.toArray(),
    ]);
    return {
      variants: cachedVariants,
      customers: cachedCustomers,
      businessSetting: getCachedBusinessSetting(),
      fromCache: true,
    };
  }
}

export async function queueOfflineSale(
  payload: SaleCreatePayload
): Promise<PendingSaleRecord> {
  const clientUuid = payload.client_sale_uuid || crypto.randomUUID();
  const record: PendingSaleRecord = {
    client_sale_uuid: clientUuid,
    payload: {
      ...payload,
      client_sale_uuid: clientUuid,
      is_offline_synced: true,
    },
    created_at: new Date().toISOString(),
    sync_status: "PENDING",
  };
  await offlineDb.pendingSales.put(record);

  // Optimistically decrement local IndexedDB variant stock so cashier sees updated stock offline
  await offlineDb.transaction("rw", offlineDb.variants, async () => {
    for (const item of payload.items) {
      const existing = await offlineDb.variants.get(item.variant);
      if (existing) {
        await offlineDb.variants.update(item.variant, {
          branch_stock: existing.branch_stock - item.quantity,
        });
      }
    }
  });

  return record;
}

export async function getPendingSalesCount(): Promise<number> {
  return offlineDb.pendingSales.count();
}

export interface PendingSyncSummary {
  attempted: number;
  synced_count: number;
  discrepancy_count: number;
  failed_count: number;
  remaining_count: number;
}

/**
 * Sends all queued offline sales to POST /transactions/sales/sync/,
 * removes synced records from IndexedDB, and marks failed ones.
 */
export async function syncPendingSales(): Promise<PendingSyncSummary> {
  const queued = await offlineDb.pendingSales.orderBy("created_at").toArray();
  if (queued.length === 0) {
    return {
      attempted: 0,
      synced_count: 0,
      discrepancy_count: 0,
      failed_count: 0,
      remaining_count: 0,
    };
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return {
      attempted: 0,
      synced_count: 0,
      discrepancy_count: 0,
      failed_count: 0,
      remaining_count: queued.length,
    };
  }

  const { data } = await api.post<SaleBatchSyncResponse>(
    "/transactions/sales/sync/",
    {
      sales: queued.map((record) => ({
        ...record.payload,
        is_offline_synced: true,
      })),
    }
  );

  const syncedUuids = new Set(
    data.synced
      .map((s) => s.client_sale_uuid)
      .filter((id): id is string => Boolean(id))
  );

  const errorByUuid = new Map<string, string>();
  for (const err of data.errors) {
    if (err.client_sale_uuid) {
      errorByUuid.set(err.client_sale_uuid, err.detail);
    }
  }

  await offlineDb.transaction("rw", offlineDb.pendingSales, async () => {
    for (const record of queued) {
      if (syncedUuids.has(record.client_sale_uuid)) {
        await offlineDb.pendingSales.delete(record.client_sale_uuid);
      } else if (errorByUuid.has(record.client_sale_uuid)) {
        await offlineDb.pendingSales.update(record.client_sale_uuid, {
          sync_status: "FAILED",
          error_message: errorByUuid.get(record.client_sale_uuid),
        });
      }
    }
  });

  const remaining = await offlineDb.pendingSales.count();
  return {
    attempted: queued.length,
    synced_count: data.synced_count,
    discrepancy_count: data.discrepancy_count,
    failed_count: data.errors.length,
    remaining_count: remaining,
  };
}

/**
 * Play short Web Audio beep for barcode scanner feedback (no external audio assets needed).
 */
export function playScanBeep(success: boolean): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = success ? "sine" : "sawtooth";
    osc.frequency.setValueAtTime(success ? 1280 : 260, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (success ? 0.09 : 0.18));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (success ? 0.1 : 0.2));
  } catch {
    // ignore audio autoplay restrictions
  }
}

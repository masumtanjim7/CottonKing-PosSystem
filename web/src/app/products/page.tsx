"use client";

import { FormEvent, Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Barcode,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Edit3,
  FolderTree,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Ruler,
  Search,
  Sparkles,
  Tags,
  Trash2,
  Wand2,
  X,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import BarcodeLabelModal, {
  type BarcodeLabelOverride,
  generateEAN13Barcode,
} from "@/components/products/BarcodeLabelModal";
import ClientBarcodesModal from "@/components/products/ClientBarcodesModal";
import api, { extractApiError, fetchAllPages } from "@/lib/api";
import { formatBDT } from "@/lib/format";
import { useAuthStore } from "@/store/authStore";
import type {
  CategoryAPI,
  CustomerAPI,
  ProductAPI,
  ProductVariantAPI,
  UnitOfMeasureAPI,
} from "@/types/pos";

type CatalogTab = "products" | "categories" | "uoms";

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "error";
}

function buildSuggestedSku(
  productName: string,
  size: string,
  color: string,
  packSize: string
): string {
  const tokens = productName
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, "")
    .split(/\s+/)
    .filter((w) => w && w !== "COTTONKING")
    .slice(0, 2)
    .map((w) => w.slice(0, 3));
  const parts = ["CK", ...tokens];
  if (size.trim()) {
    parts.push(size.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4));
  }
  if (color.trim()) {
    parts.push(color.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3));
  }
  if (packSize.trim()) {
    parts.push(packSize.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4));
  }
  const suffix = Math.floor(10 + Math.random() * 90);
  return `${parts.filter(Boolean).join("-")}-${suffix}`;
}

export default function ProductsPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);

  const [activeTab, setActiveTab] = useState<CatalogTab>("products");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [products, setProducts] = useState<ProductAPI[]>([]);
  const [categories, setCategories] = useState<CategoryAPI[]>([]);
  const [uoms, setUoms] = useState<UnitOfMeasureAPI[]>([]);
  const [customers, setCustomers] = useState<CustomerAPI[]>([]);

  // Filters & expansion state
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Client Barcodes modal & Barcode print modal
  const [clientBarcodesVariantId, setClientBarcodesVariantId] = useState<
    string | null
  >(null);
  const [labelVariant, setLabelVariant] = useState<ProductVariantAPI | null>(
    null
  );
  const [labelOverride, setLabelOverride] =
    useState<BarcodeLabelOverride | null>(null);

  // Toast
  const [toast, setToast] = useState<ToastState | null>(null);
  const showToast = useCallback(
    (message: string, tone: "success" | "error" = "success") => {
      const id = Date.now();
      setToast({ id, message, tone });
      window.setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, 4200);
    },
    []
  );

  // Product modal state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductAPI | null>(null);
  const [prodName, setProdName] = useState("");
  const [prodCategory, setProdCategory] = useState("");
  const [prodBrand, setProdBrand] = useState("CottonKing");
  const [prodUom, setProdUom] = useState("");
  const [prodVatRate, setProdVatRate] = useState("5.00");
  const [prodDescription, setProdDescription] = useState("");
  const [prodActive, setProdActive] = useState(true);
  const [prodSaving, setProdSaving] = useState(false);
  const [prodError, setProdError] = useState<string | null>(null);

  // Variant modal state
  const [variantModalOpen, setVariantModalOpen] = useState(false);
  const [editingVariant, setEditingVariant] =
    useState<ProductVariantAPI | null>(null);
  const [varProductId, setVarProductId] = useState("");
  const [varSku, setVarSku] = useState("");
  const [varBarcode, setVarBarcode] = useState("");
  const [varBaseBarcode, setVarBaseBarcode] = useState("");
  const [varSize, setVarSize] = useState("");
  const [varColor, setVarColor] = useState("");
  const [varPackSize, setVarPackSize] = useState("");
  const [varCostPrice, setVarCostPrice] = useState("");
  const [varTradePrice, setVarTradePrice] = useState("0.00");
  const [varMrp, setVarMrp] = useState("");
  const [varThreshold, setVarThreshold] = useState("10");
  const [varActive, setVarActive] = useState(true);
  const [varSaving, setVarSaving] = useState(false);
  const [varError, setVarError] = useState<string | null>(null);

  // Category modal state
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryAPI | null>(
    null
  );
  const [catName, setCatName] = useState("");
  const [catSlug, setCatSlug] = useState("");
  const [catParent, setCatParent] = useState("");
  const [catActive, setCatActive] = useState(true);
  const [catSaving, setCatSaving] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);

  // UOM modal state
  const [uomModalOpen, setUomModalOpen] = useState(false);
  const [editingUom, setEditingUom] = useState<UnitOfMeasureAPI | null>(null);
  const [uomName, setUomName] = useState("");
  const [uomCode, setUomCode] = useState("");
  const [uomMultiplier, setUomMultiplier] = useState("1.00");
  const [uomSaving, setUomSaving] = useState(false);
  const [uomError, setUomError] = useState<string | null>(null);

  const loadAllCatalog = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);
      try {
        const [prods, cats, units, custs] = await Promise.all([
          fetchAllPages<ProductAPI>("/catalog/products/"),
          fetchAllPages<CategoryAPI>("/catalog/categories/"),
          fetchAllPages<UnitOfMeasureAPI>("/catalog/uoms/"),
          fetchAllPages<CustomerAPI>("/parties/customers/", { is_active: true }),
        ]);
        setProducts(prods);
        setCategories(cats);
        setUoms(units);
        setCustomers(custs);
      } catch (err) {
        showToast(extractApiError(err, "Failed to load catalog data."), "error");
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
      fetchAllPages<ProductAPI>("/catalog/products/"),
      fetchAllPages<CategoryAPI>("/catalog/categories/"),
      fetchAllPages<UnitOfMeasureAPI>("/catalog/uoms/"),
      fetchAllPages<CustomerAPI>("/parties/customers/", { is_active: true }),
    ])
      .then(([prods, cats, units, custs]) => {
        if (!active) return;
        setProducts(prods);
        setCategories(cats);
        setUoms(units);
        setCustomers(custs);
        if (prods.length > 0) {
          setExpandedIds((prev) =>
            Object.keys(prev).length === 0 ? { [prods[0].id]: true } : prev
          );
        }
      })
      .catch((err) => {
        if (active) {
          showToast(
            extractApiError(err, "Failed to load catalog data."),
            "error"
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, showToast]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter && p.category !== categoryFilter) return false;
      if (!q) return true;
      if (
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category_name.toLowerCase().includes(q)
      ) {
        return true;
      }
      return p.variants.some(
        (v) =>
          v.sku.toLowerCase().includes(q) ||
          (v.barcode && v.barcode.toLowerCase().includes(q)) ||
          (v.base_barcode && v.base_barcode.toLowerCase().includes(q)) ||
          (v.barcodes &&
            v.barcodes.some((bc) => bc.barcode.toLowerCase().includes(q))) ||
          v.size.toLowerCase().includes(q) ||
          v.color.toLowerCase().includes(q)
      );
    });
  }, [products, categoryFilter, searchQuery]);

  const activeClientBarcodesVariant = useMemo(() => {
    if (!clientBarcodesVariantId) return null;
    for (const p of products) {
      const found = p.variants.find((v) => v.id === clientBarcodesVariantId);
      if (found) return found;
    }
    return null;
  }, [products, clientBarcodesVariantId]);

  function toggleExpand(productId: string) {
    setExpandedIds((prev) => ({ ...prev, [productId]: !prev[productId] }));
  }

  // ---- Product Modal Handlers ----
  function openCreateProductModal() {
    setEditingProduct(null);
    setProdName("");
    setProdCategory(categories[0]?.id ?? "");
    setProdBrand("CottonKing");
    setProdUom(uoms[0]?.id ?? "");
    setProdVatRate("5.00");
    setProdDescription("");
    setProdActive(true);
    setProdError(null);
    setProductModalOpen(true);
  }

  function openEditProductModal(product: ProductAPI) {
    setEditingProduct(product);
    setProdName(product.name);
    setProdCategory(product.category);
    setProdBrand(product.brand);
    setProdUom(product.uom);
    setProdVatRate(product.vat_rate);
    setProdDescription(product.description || "");
    setProdActive(product.is_active);
    setProdError(null);
    setProductModalOpen(true);
  }

  async function handleSaveProduct(e: FormEvent) {
    e.preventDefault();
    setProdError(null);
    if (!prodName.trim() || !prodCategory || !prodUom) {
      setProdError("Name, category, and unit of measure are required.");
      return;
    }

    setProdSaving(true);
    const payload = {
      name: prodName.trim(),
      category: prodCategory,
      brand: prodBrand.trim() || "CottonKing",
      uom: prodUom,
      vat_rate: Number(prodVatRate || 0).toFixed(2),
      description: prodDescription.trim(),
      is_active: prodActive,
    };

    try {
      if (editingProduct) {
        await api.patch(`/catalog/products/${editingProduct.id}/`, payload);
        showToast(`Updated product "${payload.name}".`);
      } else {
        const { data } = await api.post<ProductAPI>(
          "/catalog/products/",
          payload
        );
        setExpandedIds((prev) => ({ ...prev, [data.id]: true }));
        showToast(`Created product "${payload.name}".`);
      }
      setProductModalOpen(false);
      await loadAllCatalog(true);
    } catch (err) {
      setProdError(extractApiError(err, "Failed to save product."));
    } finally {
      setProdSaving(false);
    }
  }

  // ---- Variant Modal Handlers ----
  function openCreateVariantModal(product?: ProductAPI) {
    const targetProduct = product ?? products[0];
    setEditingVariant(null);
    setVarProductId(targetProduct?.id ?? "");
    setVarSku("");
    setVarBarcode("");
    setVarBaseBarcode("");
    setVarSize("");
    setVarColor("");
    setVarPackSize("");
    setVarCostPrice("");
    setVarTradePrice("0.00");
    setVarMrp("");
    setVarThreshold("10");
    setVarActive(true);
    setVarError(null);
    setVariantModalOpen(true);
  }

  function openEditVariantModal(variant: ProductVariantAPI) {
    setEditingVariant(variant);
    setVarProductId(variant.product);
    setVarSku(variant.sku);
    setVarBarcode(variant.barcode || "");
    setVarBaseBarcode(variant.base_barcode || "");
    setVarSize(variant.size || "");
    setVarColor(variant.color || "");
    setVarPackSize(variant.pack_size || "");
    setVarCostPrice(variant.cost_price);
    setVarTradePrice(
      Number(variant.trade_price) > 0
        ? variant.trade_price
        : variant.wholesale_price
    );
    setVarMrp(
      Number(variant.mrp) > 0 ? variant.mrp : variant.retail_price
    );
    setVarThreshold(String(variant.low_stock_threshold));
    setVarActive(variant.is_active);
    setVarError(null);
    setVariantModalOpen(true);
  }

  function handleAutoSuggestSku() {
    const target = products.find((p) => p.id === varProductId);
    const suggestion = buildSuggestedSku(
      target?.name || "ITEM",
      varSize,
      varColor,
      varPackSize
    );
    setVarSku(suggestion);
  }

  async function handleSaveVariant(e: FormEvent) {
    e.preventDefault();
    setVarError(null);
    if (!varProductId || !varSku.trim()) {
      setVarError("Product and SKU are required.");
      return;
    }
    const cost = Number(varCostPrice);
    const mrpVal = Number(varMrp);
    const tpVal = Number(varTradePrice || 0);
    if (!Number.isFinite(cost) || cost < 0 || !Number.isFinite(mrpVal) || mrpVal < 0) {
      setVarError("Enter valid non-negative cost and MRP prices.");
      return;
    }

    const safeTp = Number.isFinite(tpVal) && tpVal >= 0 ? tpVal : 0;
    setVarSaving(true);
    const payload = {
      product: varProductId,
      sku: varSku.trim().toUpperCase(),
      barcode: varBarcode.trim() || null,
      base_barcode: varBaseBarcode.trim(),
      size: varSize.trim(),
      color: varColor.trim(),
      pack_size: varPackSize.trim(),
      cost_price: cost.toFixed(2),
      trade_price: safeTp.toFixed(2),
      wholesale_price: safeTp.toFixed(2),
      mrp: mrpVal.toFixed(2),
      retail_price: mrpVal.toFixed(2),
      low_stock_threshold: Math.max(0, Number(varThreshold) || 0),
      is_active: varActive,
    };

    try {
      if (editingVariant) {
        await api.patch(`/catalog/variants/${editingVariant.id}/`, payload);
        showToast(`Updated variant ${payload.sku}.`);
      } else {
        await api.post("/catalog/variants/", payload);
        setExpandedIds((prev) => ({ ...prev, [varProductId]: true }));
        showToast(`Added variant ${payload.sku}.`);
      }
      setVariantModalOpen(false);
      await loadAllCatalog(true);
    } catch (err) {
      setVarError(extractApiError(err, "Failed to save product variant."));
    } finally {
      setVarSaving(false);
    }
  }

  // ---- Category Modal Handlers ----
  function openCreateCategoryModal() {
    setEditingCategory(null);
    setCatName("");
    setCatSlug("");
    setCatParent("");
    setCatActive(true);
    setCatError(null);
    setCatModalOpen(true);
  }

  function openEditCategoryModal(cat: CategoryAPI) {
    setEditingCategory(cat);
    setCatName(cat.name);
    setCatSlug(cat.slug);
    setCatParent(cat.parent || "");
    setCatActive(cat.is_active);
    setCatError(null);
    setCatModalOpen(true);
  }

  async function handleSaveCategory(e: FormEvent) {
    e.preventDefault();
    setCatError(null);
    if (!catName.trim()) {
      setCatError("Category name is required.");
      return;
    }
    setCatSaving(true);
    const payload = {
      name: catName.trim(),
      slug: catSlug.trim(),
      parent: catParent || null,
      is_active: catActive,
    };
    try {
      if (editingCategory) {
        await api.patch(`/catalog/categories/${editingCategory.id}/`, payload);
        showToast(`Updated category "${payload.name}".`);
      } else {
        await api.post("/catalog/categories/", payload);
        showToast(`Created category "${payload.name}".`);
      }
      setCatModalOpen(false);
      await loadAllCatalog(true);
    } catch (err) {
      setCatError(extractApiError(err, "Failed to save category."));
    } finally {
      setCatSaving(false);
    }
  }

  async function handleDeleteCategory(cat: CategoryAPI) {
    if (!window.confirm(`Delete category "${cat.name}"?`)) return;
    try {
      await api.delete(`/catalog/categories/${cat.id}/`);
      showToast(`Deleted category "${cat.name}".`);
      await loadAllCatalog(true);
    } catch (err) {
      showToast(
        extractApiError(err, "Cannot delete category (it may have products)."),
        "error"
      );
    }
  }

  // ---- UOM Modal Handlers ----
  function openCreateUomModal() {
    setEditingUom(null);
    setUomName("");
    setUomCode("");
    setUomMultiplier("1.00");
    setUomError(null);
    setUomModalOpen(true);
  }

  function openEditUomModal(uom: UnitOfMeasureAPI) {
    setEditingUom(uom);
    setUomName(uom.name);
    setUomCode(uom.short_code);
    setUomMultiplier(uom.base_multiplier);
    setUomError(null);
    setUomModalOpen(true);
  }

  async function handleSaveUom(e: FormEvent) {
    e.preventDefault();
    setUomError(null);
    if (!uomName.trim() || !uomCode.trim()) {
      setUomError("Name and short code are required.");
      return;
    }
    const mult = Number(uomMultiplier);
    if (!Number.isFinite(mult) || mult <= 0) {
      setUomError("Base multiplier must be greater than 0.");
      return;
    }

    setUomSaving(true);
    const payload = {
      name: uomName.trim(),
      short_code: uomCode.trim().toUpperCase(),
      base_multiplier: mult.toFixed(2),
    };
    try {
      if (editingUom) {
        await api.patch(`/catalog/uoms/${editingUom.id}/`, payload);
        showToast(`Updated UOM "${payload.short_code}".`);
      } else {
        await api.post("/catalog/uoms/", payload);
        showToast(`Created UOM "${payload.short_code}".`);
      }
      setUomModalOpen(false);
      await loadAllCatalog(true);
    } catch (err) {
      setUomError(extractApiError(err, "Failed to save UOM."));
    } finally {
      setUomSaving(false);
    }
  }

  async function handleDeleteUom(uom: UnitOfMeasureAPI) {
    if (!window.confirm(`Delete UOM "${uom.name} (${uom.short_code})"?`)) return;
    try {
      await api.delete(`/catalog/uoms/${uom.id}/`);
      showToast(`Deleted UOM "${uom.short_code}".`);
      await loadAllCatalog(true);
    } catch (err) {
      showToast(
        extractApiError(err, "Cannot delete UOM (it may be linked to products)."),
        "error"
      );
    }
  }

  const totalVariantsCount = useMemo(
    () => products.reduce((acc, p) => acc + p.variants.length, 0),
    [products]
  );

  return (
    <AppShell
      title="Products & Variants"
      subtitle="CottonKing catalog, SKUs, EAN-13 barcode labels, categories, and units of measure"
    >
      {/* Floating Toast */}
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

      {/* Top Tabs & Action Strip */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-2xl border border-slate-800 bg-slate-900/80 p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab("products")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "products"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Package className="h-3.5 w-3.5" />
            <span>Products &amp; Variants ({totalVariantsCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("categories")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "categories"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <FolderTree className="h-3.5 w-3.5" />
            <span>Categories ({categories.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("uoms")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "uoms"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Ruler className="h-3.5 w-3.5" />
            <span>Units of Measure ({uoms.length})</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAllCatalog(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-emerald-400 ${
                refreshing ? "animate-spin" : ""
              }`}
            />
            <span>Refresh</span>
          </button>

          {activeTab === "products" && (
            <>
              <button
                type="button"
                onClick={() => openCreateVariantModal()}
                disabled={products.length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-3.5 py-2 text-xs font-semibold text-emerald-300 transition disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Variant</span>
              </button>
              <button
                type="button"
                onClick={openCreateProductModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 transition cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Product</span>
              </button>
            </>
          )}

          {activeTab === "categories" && (
            <button
              type="button"
              onClick={openCreateCategoryModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 transition cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Category</span>
            </button>
          )}

          {activeTab === "uoms" && (
            <button
              type="button"
              onClick={openCreateUomModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 transition cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add UOM</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: PRODUCTS & VARIANTS */}
      {activeTab === "products" && (
        <div className="space-y-4">
          {/* Search + Category Filter */}
          <div className="flex flex-col sm:flex-row gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search products by name, SKU, barcode, size, or color..."
                className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-8 py-2.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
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

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-xl border border-slate-700/80 bg-slate-950 px-3.5 py-2.5 text-xs font-medium text-slate-200 outline-none focus:border-emerald-400 sm:w-56"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {/* Expandable Products Table */}
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            {loading ? (
              <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Loading catalog...</span>
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <Package className="mx-auto h-9 w-9 text-slate-600 mb-2" />
                <p className="text-sm font-medium text-slate-300">
                  No products match your filter
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-3 pl-4 pr-2 w-10" />
                      <th className="py-3 px-3">Product</th>
                      <th className="py-3 px-3">Category</th>
                      <th className="py-3 px-3">Brand</th>
                      <th className="py-3 px-3">UOM</th>
                      <th className="py-3 px-3 text-right">VAT %</th>
                      <th className="py-3 px-3 text-center">Variants</th>
                      <th className="py-3 pl-3 pr-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-sm">
                    {filteredProducts.map((product) => {
                      const isExpanded = Boolean(expandedIds[product.id]);
                      return (
                        <Fragment key={product.id}>
                          <tr className="hover:bg-slate-800/40 transition">
                            <td className="py-3.5 pl-4 pr-2">
                              <button
                                type="button"
                                onClick={() => toggleExpand(product.id)}
                                aria-label={`Toggle variants for ${product.name}`}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="h-4 w-4 text-emerald-400" />
                                ) : (
                                  <ChevronRight className="h-4 w-4" />
                                )}
                              </button>
                            </td>
                            <td className="py-3.5 px-3">
                              <button
                                type="button"
                                onClick={() => toggleExpand(product.id)}
                                className="text-left font-semibold text-white hover:text-emerald-300 transition cursor-pointer"
                              >
                                {product.name}
                              </button>
                              {!product.is_active && (
                                <span className="ml-2 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                                  Inactive
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-3">
                              <span className="rounded-lg border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-xs text-slate-200">
                                {product.category_name}
                              </span>
                            </td>
                            <td className="py-3.5 px-3 text-xs text-slate-300">
                              {product.brand}
                            </td>
                            <td className="py-3.5 px-3 font-mono text-xs text-slate-300">
                              {product.uom_short_code}
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono text-xs text-slate-300">
                              {product.vat_rate}%
                            </td>
                            <td className="py-3.5 px-3 text-center">
                              <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 font-mono text-xs font-bold text-emerald-300">
                                {product.variants.length}
                              </span>
                            </td>
                            <td className="py-3.5 pl-3 pr-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openCreateVariantModal(product)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 transition cursor-pointer"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>Variant</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditProductModal(product)}
                                  className="rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 hover:bg-slate-700 hover:text-white transition cursor-pointer"
                                  title="Edit Product"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>

                          {/* Nested Variants Sub-table */}
                          {isExpanded && (
                            <tr className="bg-slate-950/60">
                              <td colSpan={8} className="p-0">
                                <div className="border-t border-slate-800/80 px-6 py-4">
                                  {product.variants.length === 0 ? (
                                    <div className="flex items-center justify-between rounded-xl border border-dashed border-slate-800 px-4 py-3 text-xs text-slate-400">
                                      <span>
                                        No variants created for this product yet.
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openCreateVariantModal(product)
                                        }
                                        className="text-emerald-400 font-semibold hover:underline cursor-pointer"
                                      >
                                        + Add first variant
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="overflow-x-auto rounded-xl border border-slate-800/90">
                                      <table className="w-full text-left border-collapse text-xs">
                                        <thead>
                                          <tr className="bg-slate-900/90 border-b border-slate-800 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                            <th className="py-2.5 px-3">SKU</th>
                                            <th className="py-2.5 px-3">Base Code / Barcode</th>
                                            <th className="py-2.5 px-3">Size / Color / Pack</th>
                                            <th className="py-2.5 px-3 text-right">Cost</th>
                                            <th className="py-2.5 px-3 text-right">TP (&#2547;)</th>
                                            <th className="py-2.5 px-3 text-right">MRP (&#2547;)</th>
                                            <th className="py-2.5 px-3 text-center">Low Alert</th>
                                            <th className="py-2.5 px-3 text-right">Actions</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-800/70">
                                          {product.variants.map((variant) => {
                                            const tpVal =
                                              Number(variant.trade_price) > 0
                                                ? variant.trade_price
                                                : variant.wholesale_price;
                                            const mrpVal =
                                              Number(variant.mrp) > 0
                                                ? variant.mrp
                                                : variant.retail_price;
                                            const clientBarcodeCount =
                                              variant.barcodes?.length ?? 0;
                                            return (
                                              <tr
                                                key={variant.id}
                                                className="hover:bg-slate-900/60 transition"
                                              >
                                                <td className="py-2.5 px-3 font-mono font-semibold text-emerald-300">
                                                  {variant.sku}
                                                </td>
                                                <td className="py-2.5 px-3 font-mono text-slate-300">
                                                  <div className="flex flex-col gap-0.5">
                                                    {variant.base_barcode ? (
                                                      <span className="text-[11px] font-bold text-emerald-300">
                                                        Base: {variant.base_barcode}
                                                      </span>
                                                    ) : (
                                                      <span className="text-[10px] text-slate-500">
                                                        No Base Code
                                                      </span>
                                                    )}
                                                    <span className="text-[10px] text-slate-400">
                                                      {variant.barcode || "—"}
                                                    </span>
                                                  </div>
                                                </td>
                                                <td className="py-2.5 px-3">
                                                  <div className="flex flex-wrap gap-1">
                                                    {variant.size && (
                                                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-200">
                                                        {variant.size}
                                                      </span>
                                                    )}
                                                    {variant.color && (
                                                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                                                        {variant.color}
                                                      </span>
                                                    )}
                                                    {variant.pack_size && (
                                                      <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300">
                                                        {variant.pack_size}
                                                      </span>
                                                    )}
                                                  </div>
                                                </td>
                                                <td className="py-2.5 px-3 text-right font-mono text-slate-400">
                                                  {formatBDT(variant.cost_price)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right font-mono font-semibold text-sky-300">
                                                  {formatBDT(tpVal)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right font-mono font-semibold text-white">
                                                  {formatBDT(mrpVal)}
                                                </td>
                                                <td className="py-2.5 px-3 text-center font-mono text-slate-300">
                                                  {variant.low_stock_threshold}
                                                </td>
                                                <td className="py-2.5 px-3 text-right">
                                                  <div className="inline-flex items-center gap-1">
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        setClientBarcodesVariantId(
                                                          variant.id
                                                        )
                                                      }
                                                      title="Manage Client Barcodes"
                                                      className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 px-2 py-1 text-[11px] font-semibold text-sky-300 transition cursor-pointer"
                                                    >
                                                      <Tags className="h-3 w-3" />
                                                      <span>Client Barcodes</span>
                                                      <span className="rounded bg-sky-500/20 px-1 font-mono text-[10px]">
                                                        {clientBarcodeCount}
                                                      </span>
                                                    </button>
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        setLabelOverride(null);
                                                        setLabelVariant(variant);
                                                      }}
                                                      title="Print Mother Barcode Label"
                                                      className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-emerald-400 hover:bg-emerald-500/15 hover:border-emerald-500/40 transition cursor-pointer"
                                                    >
                                                      <Barcode className="h-3.5 w-3.5" />
                                                    </button>
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        openEditVariantModal(variant)
                                                      }
                                                      title="Edit Variant"
                                                      className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white transition cursor-pointer"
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
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CATEGORIES */}
      {activeTab === "categories" && (
        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">Category Name</th>
                  <th className="py-3 px-4">Slug</th>
                  <th className="py-3 px-4">Parent</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-sm">
                {categories.map((cat) => (
                  <tr key={cat.id} className="hover:bg-slate-800/40 transition">
                    <td className="py-3.5 px-4 font-semibold text-white">
                      {cat.name}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-400">
                      {cat.slug}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-300">
                      {cat.parent_name || "—"}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          cat.is_active
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {cat.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditCategoryModal(cat)}
                          className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteCategory(cat)}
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

      {/* TAB 3: UNITS OF MEASURE */}
      {activeTab === "uoms" && (
        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">Unit Name</th>
                  <th className="py-3 px-4">Short Code</th>
                  <th className="py-3 px-4 text-right">Base Multiplier</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-sm">
                {uoms.map((uom) => (
                  <tr key={uom.id} className="hover:bg-slate-800/40 transition">
                    <td className="py-3.5 px-4 font-semibold text-white">
                      {uom.name}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="rounded-lg bg-slate-800 px-2 py-0.5 font-mono text-xs font-semibold text-emerald-300">
                        {uom.short_code}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-200">
                      {uom.base_multiplier}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditUomModal(uom)}
                          className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteUom(uom)}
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

      {/* MODAL: ADD / EDIT PRODUCT */}
      {productModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editingProduct ? "Edit Product" : "Add New Product"}
              </h2>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {prodError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{prodError}</span>
              </div>
            )}

            <form onSubmit={handleSaveProduct} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  placeholder="e.g. CottonKing Combed Cotton Crew Socks"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Category *
                  </label>
                  <select
                    required
                    value={prodCategory}
                    onChange={(e) => setProdCategory(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  >
                    <option value="">Select category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Unit of Measure *
                  </label>
                  <select
                    required
                    value={prodUom}
                    onChange={(e) => setProdUom(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  >
                    <option value="">Select UOM</option>
                    {uoms.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.short_code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Brand
                  </label>
                  <input
                    type="text"
                    value={prodBrand}
                    onChange={(e) => setProdBrand(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    VAT Rate (%)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={prodVatRate}
                    onChange={(e) => setProdVatRate(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={prodDescription}
                  onChange={(e) => setProdDescription(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prodActive}
                  onChange={(e) => setProdActive(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-950 text-emerald-500"
                />
                <span>Product is active</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={prodSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {prodSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{editingProduct ? "Update Product" : "Create Product"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT VARIANT */}
      {variantModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editingVariant
                  ? `Edit Variant (${editingVariant.sku})`
                  : "Add Product Variant"}
              </h2>
              <button
                type="button"
                onClick={() => setVariantModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {varError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{varError}</span>
              </div>
            )}

            <form onSubmit={handleSaveVariant} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Parent Product *
                </label>
                <select
                  required
                  value={varProductId}
                  onChange={(e) => setVarProductId(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                >
                  <option value="">Select product</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Size, Color, Pack Size */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Size
                  </label>
                  <input
                    type="text"
                    value={varSize}
                    onChange={(e) => setVarSize(e.target.value)}
                    placeholder="M, L, XL, Free Size"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Color
                  </label>
                  <input
                    type="text"
                    value={varColor}
                    onChange={(e) => setVarColor(e.target.value)}
                    placeholder="Black, White, Navy"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Pack Size
                  </label>
                  <input
                    type="text"
                    value={varPackSize}
                    onChange={(e) => setVarPackSize(e.target.value)}
                    placeholder="1pc, 3-Pack, 12-Pack"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              {/* SKU, Base Code, & Mother Barcode */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    SKU *
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      value={varSku}
                      onChange={(e) => setVarSku(e.target.value)}
                      placeholder="CK-BOX-L-BLK"
                      className="flex-1 min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                    />
                    <button
                      type="button"
                      onClick={handleAutoSuggestSku}
                      title="Auto-suggest SKU"
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-2 py-2 text-[11px] font-semibold text-emerald-300 hover:bg-slate-700 cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Base Code (for Prefixes)
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    value={varBaseBarcode}
                    onChange={(e) => setVarBaseBarcode(e.target.value)}
                    placeholder="e.g. 10234"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-emerald-300 placeholder:text-slate-600 outline-none focus:border-emerald-400"
                  />
                </div>

                {/* Barcode + Generate EAN-13 button */}
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Mother Barcode (EAN-13)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={varBarcode}
                      onChange={(e) => setVarBarcode(e.target.value)}
                      placeholder="8941001000014"
                      className="flex-1 min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                    />
                    <button
                      type="button"
                      onClick={() => setVarBarcode(generateEAN13Barcode())}
                      title="Generate 13-digit EAN barcode"
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2 py-2 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Pricing (Cost, TP, MRP) & Threshold */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Cost Price (&#2547;) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={varCostPrice}
                    onChange={(e) => setVarCostPrice(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-sky-300 mb-1">
                    TP — Trade Price (&#2547;)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={varTradePrice}
                    onChange={(e) => setVarTradePrice(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-sky-200 outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-300 mb-1">
                    MRP (&#2547;) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={varMrp}
                    onChange={(e) => setVarMrp(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Low Alert Qty
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={varThreshold}
                    onChange={(e) => setVarThreshold(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={varActive}
                  onChange={(e) => setVarActive(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-950 text-emerald-500"
                />
                <span>Variant is active for POS sale</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVariantModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={varSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {varSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>
                    {editingVariant ? "Update Variant" : "Create Variant"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT CATEGORY */}
      {catModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editingCategory ? "Edit Category" : "Add Category"}
              </h2>
              <button
                type="button"
                onClick={() => setCatModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {catError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{catError}</span>
              </div>
            )}

            <form onSubmit={handleSaveCategory} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Category Name *
                </label>
                <input
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white outline-none focus:border-emerald-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Slug (auto-generated if blank)
                </label>
                <input
                  type="text"
                  value={catSlug}
                  onChange={(e) => setCatSlug(e.target.value)}
                  placeholder="e.g. kids-socks"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Parent Category
                </label>
                <select
                  value={catParent}
                  onChange={(e) => setCatParent(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                >
                  <option value="">None (Top-level)</option>
                  {categories
                    .filter((c) => c.id !== editingCategory?.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={catActive}
                  onChange={(e) => setCatActive(e.target.checked)}
                />
                <span>Active</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCatModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={catSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {catSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Category</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT UOM */}
      {uomModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editingUom ? "Edit Unit of Measure" : "Add Unit of Measure"}
              </h2>
              <button
                type="button"
                onClick={() => setUomModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {uomError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{uomError}</span>
              </div>
            )}

            <form onSubmit={handleSaveUom} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Unit Name *
                </label>
                <input
                  type="text"
                  required
                  value={uomName}
                  onChange={(e) => setUomName(e.target.value)}
                  placeholder="e.g. Dozen, Box, Pair"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white outline-none focus:border-emerald-400"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Short Code *
                  </label>
                  <input
                    type="text"
                    required
                    value={uomCode}
                    onChange={(e) => setUomCode(e.target.value)}
                    placeholder="DOZ"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-xs uppercase text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Base Multiplier *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={uomMultiplier}
                    onChange={(e) => setUomMultiplier(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUomModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uomSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {uomSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save UOM</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CLIENT BARCODES MAPPING MODAL */}
      <ClientBarcodesModal
        variant={activeClientBarcodesVariant}
        customers={customers}
        onClose={() => setClientBarcodesVariantId(null)}
        onChanged={() => loadAllCatalog(true)}
        onPrintSticker={(variant, override) => {
          setLabelOverride(override);
          setLabelVariant(variant);
        }}
        onToast={showToast}
      />

      {/* PRINT BARCODE LABEL MODAL */}
      <BarcodeLabelModal
        key={`${labelVariant?.id ?? "none"}-${labelOverride?.barcode ?? "mother"}`}
        variant={labelVariant}
        override={labelOverride}
        onClose={() => {
          setLabelVariant(null);
          setLabelOverride(null);
        }}
      />
    </AppShell>
  );
}

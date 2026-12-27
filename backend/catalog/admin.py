from django.contrib import admin

from .models import Category, Product, ProductVariant, UnitOfMeasure, VariantBarcode


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "parent", "is_active", "created_at")
    list_filter = ("is_active", "parent")
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}
    readonly_fields = ("id", "created_at", "updated_at")


@admin.register(UnitOfMeasure)
class UnitOfMeasureAdmin(admin.ModelAdmin):
    list_display = ("name", "short_code", "base_multiplier", "created_at")
    list_filter = ("base_multiplier",)
    search_fields = ("name", "short_code")
    readonly_fields = ("id", "created_at", "updated_at")


class ProductVariantInline(admin.TabularInline):
    model = ProductVariant
    extra = 1
    fields = (
        "sku",
        "barcode",
        "base_barcode",
        "size",
        "color",
        "pack_size",
        "cost_price",
        "trade_price",
        "mrp",
        "low_stock_threshold",
        "is_active",
    )


class VariantBarcodeInline(admin.TabularInline):
    model = VariantBarcode
    extra = 1
    fields = ("barcode", "customer", "client_item_name", "is_active")
    autocomplete_fields = ("customer",)


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "category",
        "brand",
        "uom",
        "vat_rate",
        "is_active",
        "created_at",
    )
    list_filter = ("category", "brand", "uom", "is_active")
    search_fields = (
        "name",
        "brand",
        "description",
        "variants__sku",
        "variants__barcode",
        "variants__base_barcode",
        "variants__barcodes__barcode",
    )
    autocomplete_fields = ("category", "uom")
    readonly_fields = ("id", "created_at", "updated_at")
    inlines = [ProductVariantInline]


@admin.register(ProductVariant)
class ProductVariantAdmin(admin.ModelAdmin):
    list_display = (
        "sku",
        "barcode",
        "base_barcode",
        "product",
        "size",
        "color",
        "pack_size",
        "cost_price",
        "trade_price",
        "mrp",
        "low_stock_threshold",
        "is_active",
    )
    list_filter = ("is_active", "product__category", "size", "color")
    search_fields = (
        "sku",
        "barcode",
        "base_barcode",
        "barcodes__barcode",
        "product__name",
        "size",
        "color",
        "pack_size",
    )
    autocomplete_fields = ("product",)
    readonly_fields = ("id", "created_at", "updated_at")
    inlines = [VariantBarcodeInline]


@admin.register(VariantBarcode)
class VariantBarcodeAdmin(admin.ModelAdmin):
    list_display = (
        "barcode",
        "variant",
        "customer",
        "client_item_name",
        "is_active",
        "created_at",
    )
    list_filter = ("is_active", "customer")
    search_fields = (
        "barcode",
        "client_item_name",
        "variant__sku",
        "variant__product__name",
        "customer__name",
    )
    autocomplete_fields = ("variant", "customer")
    readonly_fields = ("id", "created_at", "updated_at")

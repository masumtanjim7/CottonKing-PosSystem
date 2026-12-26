from django.contrib import admin

from .models import Category, Product, ProductVariant, UnitOfMeasure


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
        "size",
        "color",
        "pack_size",
        "cost_price",
        "retail_price",
        "wholesale_price",
        "low_stock_threshold",
        "is_active",
    )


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
    search_fields = ("name", "brand", "description", "variants__sku", "variants__barcode")
    autocomplete_fields = ("category", "uom")
    readonly_fields = ("id", "created_at", "updated_at")
    inlines = [ProductVariantInline]


@admin.register(ProductVariant)
class ProductVariantAdmin(admin.ModelAdmin):
    list_display = (
        "sku",
        "barcode",
        "product",
        "size",
        "color",
        "pack_size",
        "cost_price",
        "retail_price",
        "wholesale_price",
        "low_stock_threshold",
        "is_active",
    )
    list_filter = ("is_active", "product__category", "size", "color")
    search_fields = ("sku", "barcode", "product__name", "size", "color", "pack_size")
    autocomplete_fields = ("product",)
    readonly_fields = ("id", "created_at", "updated_at")

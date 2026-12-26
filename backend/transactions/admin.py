from django.contrib import admin

from .models import (
    CashRegisterShift,
    Purchase,
    PurchaseItem,
    Sale,
    SaleItem,
    SalePayment,
    SaleReturn,
    SaleReturnItem,
)


@admin.register(CashRegisterShift)
class CashRegisterShiftAdmin(admin.ModelAdmin):
    list_display = (
        "branch",
        "cashier",
        "status",
        "opening_cash",
        "expected_cash",
        "actual_closing_cash",
        "discrepancy",
        "opened_at",
        "closed_at",
    )
    list_filter = ("status", "branch", "opened_at")
    search_fields = ("branch__code", "cashier__user__username", "notes")
    autocomplete_fields = ("branch", "cashier")
    readonly_fields = ("id", "opened_at", "created_at", "updated_at")


class PurchaseItemInline(admin.TabularInline):
    model = PurchaseItem
    extra = 1
    autocomplete_fields = ("variant",)
    fields = ("variant", "quantity", "unit_cost", "line_total")


@admin.register(Purchase)
class PurchaseAdmin(admin.ModelAdmin):
    list_display = (
        "purchase_number",
        "branch",
        "vendor",
        "status",
        "total_amount",
        "paid_amount",
        "payment_status",
        "created_at",
    )
    list_filter = ("status", "payment_status", "branch", "created_at")
    search_fields = ("purchase_number", "vendor__name", "vendor__company_name", "notes")
    autocomplete_fields = ("branch", "vendor", "created_by")
    readonly_fields = ("id", "created_at", "updated_at")
    inlines = [PurchaseItemInline]


class SaleItemInline(admin.TabularInline):
    model = SaleItem
    extra = 0
    autocomplete_fields = ("variant",)
    fields = ("variant", "quantity", "unit_price", "discount_amount", "vat_amount", "line_total")


class SalePaymentInline(admin.TabularInline):
    model = SalePayment
    extra = 0
    fields = ("method", "amount", "reference_no")


@admin.register(Sale)
class SaleAdmin(admin.ModelAdmin):
    list_display = (
        "invoice_number",
        "branch",
        "customer",
        "cashier",
        "sale_type",
        "total_amount",
        "paid_amount",
        "status",
        "is_offline_synced",
        "has_stock_discrepancy",
        "sold_at",
    )
    list_filter = (
        "status",
        "sale_type",
        "branch",
        "is_offline_synced",
        "has_stock_discrepancy",
        "sold_at",
    )
    search_fields = (
        "invoice_number",
        "client_sale_uuid",
        "customer__name",
        "customer__phone",
        "cashier__user__username",
        "notes",
    )
    date_hierarchy = "sold_at"
    autocomplete_fields = ("branch", "shift", "customer", "cashier")
    readonly_fields = ("id", "created_at", "updated_at")
    inlines = [SaleItemInline, SalePaymentInline]


class SaleReturnItemInline(admin.TabularInline):
    model = SaleReturnItem
    extra = 0
    autocomplete_fields = ("variant",)
    fields = ("variant", "quantity", "refund_amount")


@admin.register(SaleReturn)
class SaleReturnAdmin(admin.ModelAdmin):
    list_display = (
        "return_number",
        "original_sale",
        "branch",
        "processed_by",
        "return_type",
        "total_refund_amount",
        "created_at",
    )
    list_filter = ("return_type", "branch", "created_at")
    search_fields = (
        "return_number",
        "original_sale__invoice_number",
        "processed_by__user__username",
        "reason",
    )
    autocomplete_fields = ("original_sale", "branch", "processed_by")
    readonly_fields = ("id", "created_at", "updated_at")
    inlines = [SaleReturnItemInline]

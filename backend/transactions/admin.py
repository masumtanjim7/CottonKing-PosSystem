from django.contrib import admin

from .models import (
    CashRegisterShift,
    CustomerPayment,
    FieldOrder,
    FieldOrderItem,
    Purchase,
    PurchaseItem,
    Sale,
    SaleItem,
    SalePayment,
    SaleReturn,
    SaleReturnItem,
    TopSheet,
    TopSheetItem,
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


class FieldOrderItemInline(admin.TabularInline):
    model = FieldOrderItem
    extra = 1
    autocomplete_fields = ("variant",)
    fields = ("variant", "scanned_barcode", "quantity", "trade_price", "mrp", "line_total")


@admin.register(FieldOrder)
class FieldOrderAdmin(admin.ModelAdmin):
    list_display = (
        "order_number",
        "customer",
        "outlet",
        "order_taker",
        "po_number",
        "status",
        "is_dismissed_from_display",
        "total_estimated_amount",
        "created_at",
    )
    list_filter = ("status", "is_dismissed_from_display", "customer", "created_at")
    search_fields = (
        "order_number",
        "po_number",
        "customer__name",
        "outlet__name",
        "order_taker__user__username",
        "notes",
    )
    autocomplete_fields = ("customer", "outlet", "order_taker")
    readonly_fields = ("id", "created_at", "updated_at")
    inlines = [FieldOrderItemInline]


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
        "chalan_number",
        "field_order",
        "po_number",
        "branch",
        "customer",
        "outlet",
        "order_taker",
        "packer",
        "delivery_staff",
        "sale_type",
        "total_amount",
        "paid_amount",
        "due_amount",
        "status",
        "delivery_status",
        "grn_number",
        "grn_status",
        "bill_submission_status",
        "sold_at",
    )
    list_filter = (
        "status",
        "delivery_status",
        "grn_status",
        "bill_submission_status",
        "sale_type",
        "branch",
        "is_offline_synced",
        "has_stock_discrepancy",
        "sold_at",
    )
    search_fields = (
        "invoice_number",
        "chalan_number",
        "po_number",
        "grn_number",
        "field_order__order_number",
        "client_sale_uuid",
        "customer__name",
        "customer__phone",
        "outlet__name",
        "cashier__user__username",
        "notes",
    )
    date_hierarchy = "sold_at"
    autocomplete_fields = (
        "branch",
        "shift",
        "customer",
        "outlet",
        "cashier",
        "field_order",
        "order_taker",
        "packer",
        "delivery_staff",
    )
    readonly_fields = ("id", "created_at", "updated_at")
    inlines = [SaleItemInline, SalePaymentInline]


class SaleReturnItemInline(admin.TabularInline):
    model = SaleReturnItem
    extra = 0
    autocomplete_fields = ("variant",)
    fields = ("variant", "quantity", "approved_restock_qty", "damaged_qty", "refund_amount")


@admin.register(SaleReturn)
class SaleReturnAdmin(admin.ModelAdmin):
    list_display = (
        "return_number",
        "original_sale",
        "branch",
        "processed_by",
        "return_type",
        "inspection_status",
        "inspected_by",
        "total_refund_amount",
        "created_at",
    )
    list_filter = ("inspection_status", "return_type", "branch", "created_at")
    search_fields = (
        "return_number",
        "original_sale__invoice_number",
        "original_sale__chalan_number",
        "processed_by__user__username",
        "reason",
        "inspection_notes",
    )
    autocomplete_fields = ("original_sale", "branch", "processed_by", "inspected_by")
    readonly_fields = ("id", "created_at", "updated_at")
    inlines = [SaleReturnItemInline]


@admin.register(CustomerPayment)
class CustomerPaymentAdmin(admin.ModelAdmin):
    list_display = (
        "receipt_number",
        "customer",
        "sale",
        "amount",
        "method",
        "reference_no",
        "payment_date",
        "received_by",
    )
    list_filter = ("method", "payment_date")
    search_fields = (
        "receipt_number",
        "customer__name",
        "customer__phone",
        "sale__invoice_number",
        "reference_no",
        "notes",
    )
    date_hierarchy = "payment_date"
    autocomplete_fields = ("customer", "sale", "received_by")
    readonly_fields = ("id", "created_at", "updated_at")


class TopSheetItemInline(admin.TabularInline):
    model = TopSheetItem
    extra = 0
    autocomplete_fields = ("sale",)
    fields = ("sale", "status", "returned_reason", "returned_at")


@admin.register(TopSheet)
class TopSheetAdmin(admin.ModelAdmin):
    list_display = (
        "top_sheet_number",
        "customer",
        "submit_date",
        "status",
        "total_chalan_amount",
        "total_grn_amount",
        "created_by",
        "created_at",
    )
    list_filter = ("status", "customer", "submit_date")
    search_fields = (
        "top_sheet_number",
        "customer__name",
        "items__sale__chalan_number",
        "items__sale__grn_number",
        "notes",
    )
    date_hierarchy = "submit_date"
    autocomplete_fields = ("customer", "created_by")
    readonly_fields = ("id", "created_at", "updated_at")
    inlines = [TopSheetItemInline]

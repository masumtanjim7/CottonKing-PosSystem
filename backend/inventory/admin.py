from django.contrib import admin

from .models import BranchStock, StockMovement, StockTransfer, StockTransferItem


@admin.register(BranchStock)
class BranchStockAdmin(admin.ModelAdmin):
    list_display = ("branch", "variant", "quantity", "updated_at")
    list_filter = ("branch",)
    search_fields = (
        "branch__code",
        "branch__name",
        "variant__sku",
        "variant__barcode",
        "variant__product__name",
    )
    autocomplete_fields = ("branch", "variant")
    readonly_fields = ("id", "created_at", "updated_at")


@admin.register(StockMovement)
class StockMovementAdmin(admin.ModelAdmin):
    list_display = (
        "created_at",
        "branch",
        "variant",
        "movement_type",
        "quantity_change",
        "balance_after",
        "reference_id",
        "created_by",
    )
    list_filter = ("movement_type", "branch", "created_at")
    search_fields = (
        "variant__sku",
        "variant__barcode",
        "variant__product__name",
        "reference_id",
        "notes",
        "created_by__username",
    )
    date_hierarchy = "created_at"
    readonly_fields = (
        "id",
        "branch",
        "variant",
        "movement_type",
        "quantity_change",
        "balance_after",
        "reference_id",
        "notes",
        "created_by",
        "created_at",
        "updated_at",
    )

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


class StockTransferItemInline(admin.TabularInline):
    model = StockTransferItem
    extra = 1
    autocomplete_fields = ("variant",)
    fields = ("variant", "quantity")


@admin.register(StockTransfer)
class StockTransferAdmin(admin.ModelAdmin):
    list_display = (
        "transfer_number",
        "from_branch",
        "to_branch",
        "status",
        "created_by",
        "received_by",
        "created_at",
    )
    list_filter = ("status", "from_branch", "to_branch", "created_at")
    search_fields = (
        "transfer_number",
        "from_branch__code",
        "to_branch__code",
        "notes",
    )
    autocomplete_fields = ("from_branch", "to_branch", "created_by", "received_by")
    readonly_fields = ("id", "created_at", "updated_at")
    inlines = [StockTransferItemInline]

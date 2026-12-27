from django.contrib import admin

from .models import Customer, CustomerGroup, CustomerOutlet, Vendor, VendorGroup


@admin.register(CustomerGroup)
class CustomerGroupAdmin(admin.ModelAdmin):
    list_display = ("name", "default_discount_percent", "is_active", "created_at")
    list_filter = ("is_active",)
    search_fields = ("name",)
    readonly_fields = ("id", "created_at", "updated_at")


class CustomerOutletInline(admin.TabularInline):
    model = CustomerOutlet
    extra = 1
    fields = ("name", "outlet_code", "contact_person", "phone", "address", "is_active")


@admin.register(Customer)
class CustomerAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "barcode_prefix",
        "phone",
        "email",
        "group",
        "loyalty_points",
        "credit_balance",
        "is_active",
        "created_at",
    )
    list_filter = ("group", "is_active")
    search_fields = ("name", "barcode_prefix", "phone", "email", "address")
    autocomplete_fields = ("group",)
    readonly_fields = ("id", "created_at", "updated_at")
    inlines = [CustomerOutletInline]


@admin.register(CustomerOutlet)
class CustomerOutletAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "customer",
        "outlet_code",
        "contact_person",
        "phone",
        "is_active",
        "created_at",
    )
    list_filter = ("customer", "is_active")
    search_fields = ("name", "outlet_code", "contact_person", "phone", "address", "customer__name")
    autocomplete_fields = ("customer",)
    readonly_fields = ("id", "created_at", "updated_at")


@admin.register(VendorGroup)
class VendorGroupAdmin(admin.ModelAdmin):
    list_display = ("name", "is_active", "created_at")
    list_filter = ("is_active",)
    search_fields = ("name",)
    readonly_fields = ("id", "created_at", "updated_at")


@admin.register(Vendor)
class VendorAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "company_name",
        "phone",
        "email",
        "group",
        "payable_balance",
        "is_active",
        "created_at",
    )
    list_filter = ("group", "is_active")
    search_fields = ("name", "company_name", "phone", "email", "address")
    autocomplete_fields = ("group",)
    readonly_fields = ("id", "created_at", "updated_at")

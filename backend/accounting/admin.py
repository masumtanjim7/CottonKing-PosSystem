from django.contrib import admin

from .models import Account, JournalEntry, JournalLine


@admin.register(Account)
class AccountAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "account_type", "parent", "is_system", "is_active")
    list_filter = ("account_type", "is_system", "is_active")
    search_fields = ("code", "name")
    autocomplete_fields = ("parent",)
    readonly_fields = ("id", "created_at", "updated_at")


class JournalLineInline(admin.TabularInline):
    model = JournalLine
    extra = 2
    autocomplete_fields = ("account",)
    fields = ("account", "debit", "credit", "notes")


@admin.register(JournalEntry)
class JournalEntryAdmin(admin.ModelAdmin):
    list_display = (
        "entry_number",
        "date",
        "branch",
        "reference_type",
        "reference_id",
        "is_posted",
        "created_by",
        "created_at",
    )
    list_filter = ("reference_type", "is_posted", "branch", "date")
    search_fields = ("entry_number", "reference_id", "description", "created_by__username")
    date_hierarchy = "date"
    autocomplete_fields = ("branch", "created_by")
    readonly_fields = ("id", "created_at", "updated_at")
    inlines = [JournalLineInline]

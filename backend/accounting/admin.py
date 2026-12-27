from django.contrib import admin

from .models import Account, Expense, ExpenseCategory, JournalEntry, JournalLine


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


@admin.register(ExpenseCategory)
class ExpenseCategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "account", "is_active", "created_at")
    list_filter = ("is_active", "account")
    search_fields = ("name", "account__code", "account__name")
    autocomplete_fields = ("account",)
    readonly_fields = ("id", "created_at", "updated_at")


@admin.register(Expense)
class ExpenseAdmin(admin.ModelAdmin):
    list_display = (
        "expense_number",
        "category",
        "amount",
        "payment_method",
        "expense_date",
        "branch",
        "reference_no",
        "recorded_by",
    )
    list_filter = ("category", "payment_method", "branch", "expense_date")
    search_fields = ("expense_number", "category__name", "reference_no", "notes", "recorded_by__username")
    date_hierarchy = "expense_date"
    autocomplete_fields = ("branch", "category", "recorded_by")
    readonly_fields = ("id", "created_at", "updated_at")

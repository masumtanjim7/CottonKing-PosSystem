from django.contrib import admin

from .models import ActivityLog, Attendance, Branch, BusinessSetting, Notification, StaffProfile


@admin.register(Branch)
class BranchAdmin(admin.ModelAdmin):
    list_display = (
        "code",
        "name",
        "branch_type",
        "phone",
        "email",
        "is_active",
        "created_at",
    )
    list_filter = ("branch_type", "is_active")
    search_fields = ("code", "name", "phone", "email", "address")
    readonly_fields = ("id", "created_at", "updated_at")
    ordering = ("code",)


@admin.register(StaffProfile)
class StaffProfileAdmin(admin.ModelAdmin):
    list_display = (
        "user",
        "employee_code",
        "role",
        "branch",
        "phone",
        "must_change_password",
        "failed_login_attempts",
        "locked_until",
        "is_active",
        "created_at",
    )
    list_filter = ("role", "branch", "is_active", "must_change_password")
    search_fields = (
        "user__username",
        "user__first_name",
        "user__last_name",
        "user__email",
        "employee_code",
        "phone",
    )
    autocomplete_fields = ("user", "branch")
    readonly_fields = ("id", "created_at", "updated_at")


@admin.register(Attendance)
class AttendanceAdmin(admin.ModelAdmin):
    list_display = (
        "staff",
        "branch",
        "date",
        "status",
        "check_in",
        "check_out",
    )
    list_filter = ("status", "branch", "date")
    search_fields = (
        "staff__user__username",
        "staff__user__first_name",
        "staff__user__last_name",
        "staff__employee_code",
        "branch__code",
        "branch__name",
        "notes",
    )
    date_hierarchy = "date"
    autocomplete_fields = ("staff", "branch")
    readonly_fields = ("id", "created_at", "updated_at")


@admin.register(BusinessSetting)
class BusinessSettingAdmin(admin.ModelAdmin):
    list_display = (
        "company_name",
        "currency_symbol",
        "default_vat_rate",
        "tax_registration_no",
        "updated_at",
    )
    list_filter = ("currency_symbol", "updated_at")
    search_fields = ("company_name", "tax_registration_no")
    readonly_fields = ("id", "created_at", "updated_at")

    def has_add_permission(self, request):
        if BusinessSetting.objects.exists():
            return False
        return super().has_add_permission(request)

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = (
        "notification_type",
        "title",
        "reference_type",
        "reference_id",
        "is_read",
        "created_at",
    )
    list_filter = ("notification_type", "is_read", "created_at")
    search_fields = ("title", "message", "reference_id")
    readonly_fields = ("id", "created_at", "updated_at")


@admin.register(ActivityLog)
class ActivityLogAdmin(admin.ModelAdmin):
    list_display = (
        "created_at",
        "category",
        "action",
        "reference_number",
        "actor",
    )
    list_filter = ("category", "created_at")
    search_fields = ("action", "description", "reference_number", "actor__username")
    date_hierarchy = "created_at"
    readonly_fields = ("id", "created_at", "updated_at")

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    ActivityLogViewSet,
    AttendanceViewSet,
    BranchViewSet,
    BusinessSettingView,
    ChangePasswordView,
    ForgotPasswordView,
    MeView,
    NotificationViewSet,
    PinSwitchView,
    StaffProfileViewSet,
)

router = DefaultRouter()
router.register(r"branches", BranchViewSet, basename="branch")
router.register(r"staff", StaffProfileViewSet, basename="staff")
router.register(r"attendance", AttendanceViewSet, basename="attendance")
router.register(r"notifications", NotificationViewSet, basename="notification")
router.register(r"activity-logs", ActivityLogViewSet, basename="activity-log")

urlpatterns = [
    path("", include(router.urls)),
    path("me/", MeView.as_view(), name="core-me"),
    path("settings/", BusinessSettingView.as_view(), name="business-settings"),
    path("auth/forgot-password/", ForgotPasswordView.as_view(), name="core-forgot-password"),
    path("auth/change-password/", ChangePasswordView.as_view(), name="core-change-password"),
    path("auth/pin-switch/", PinSwitchView.as_view(), name="core-pin-switch"),
]

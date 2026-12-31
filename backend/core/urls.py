from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    ActivityLogViewSet,
    AttendanceViewSet,
    BranchViewSet,
    BusinessSettingView,
    NotificationViewSet,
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
    path("settings/", BusinessSettingView.as_view(), name="business-settings"),
]

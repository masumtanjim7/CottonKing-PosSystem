from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    AttendanceViewSet,
    BranchViewSet,
    BusinessSettingView,
    StaffProfileViewSet,
)

router = DefaultRouter()
router.register(r"branches", BranchViewSet, basename="branch")
router.register(r"staff", StaffProfileViewSet, basename="staff")
router.register(r"attendance", AttendanceViewSet, basename="attendance")

urlpatterns = [
    path("", include(router.urls)),
    path("settings/", BusinessSettingView.as_view(), name="business-settings"),
]

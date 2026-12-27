from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    CustomerGroupViewSet,
    CustomerOutletViewSet,
    CustomerViewSet,
    VendorGroupViewSet,
    VendorViewSet,
)

router = DefaultRouter()
router.register(r"customer-groups", CustomerGroupViewSet, basename="customer-group")
router.register(r"customers", CustomerViewSet, basename="customer")
router.register(r"customer-outlets", CustomerOutletViewSet, basename="customer-outlet")
router.register(r"vendor-groups", VendorGroupViewSet, basename="vendor-group")
router.register(r"vendors", VendorViewSet, basename="vendor")

urlpatterns = [
    path("", include(router.urls)),
]

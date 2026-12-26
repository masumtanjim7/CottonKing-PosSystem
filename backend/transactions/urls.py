from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    CashRegisterShiftViewSet,
    PurchaseViewSet,
    SaleReturnViewSet,
    SaleViewSet,
)

router = DefaultRouter()
router.register(r"shifts", CashRegisterShiftViewSet, basename="shift")
router.register(r"purchases", PurchaseViewSet, basename="purchase")
router.register(r"sales", SaleViewSet, basename="sale")
router.register(r"returns", SaleReturnViewSet, basename="sale-return")

urlpatterns = [
    path("", include(router.urls)),
]

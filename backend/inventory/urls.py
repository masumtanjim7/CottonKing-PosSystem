from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    BranchStockViewSet,
    StockAdjustmentView,
    StockMovementViewSet,
    StockTransferViewSet,
)

router = DefaultRouter()
router.register(r"branch-stock", BranchStockViewSet, basename="branch-stock")
router.register(r"movements", StockMovementViewSet, basename="stock-movement")
router.register(r"transfers", StockTransferViewSet, basename="stock-transfer")

urlpatterns = [
    path("", include(router.urls)),
    path("adjust/", StockAdjustmentView.as_view(), name="stock-adjust"),
]

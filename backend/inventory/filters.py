import django_filters
from django.db.models import F

from .models import BranchStock, StockMovement


class BranchStockFilter(django_filters.FilterSet):
    sku = django_filters.CharFilter(field_name="variant__sku", lookup_expr="iexact")
    barcode = django_filters.CharFilter(field_name="variant__barcode", lookup_expr="exact")
    product = django_filters.UUIDFilter(field_name="variant__product_id")
    low_stock = django_filters.BooleanFilter(method="filter_low_stock")

    class Meta:
        model = BranchStock
        fields = ["branch", "variant", "product", "sku", "barcode", "low_stock"]

    def filter_low_stock(self, queryset, name, value):
        if value is True:
            return queryset.filter(quantity__lte=F("variant__low_stock_threshold"))
        if value is False:
            return queryset.filter(quantity__gt=F("variant__low_stock_threshold"))
        return queryset


class StockMovementFilter(django_filters.FilterSet):
    sku = django_filters.CharFilter(field_name="variant__sku", lookup_expr="iexact")
    barcode = django_filters.CharFilter(field_name="variant__barcode", lookup_expr="exact")

    class Meta:
        model = StockMovement
        fields = [
            "branch",
            "variant",
            "movement_type",
            "reference_id",
            "created_by",
            "sku",
            "barcode",
        ]

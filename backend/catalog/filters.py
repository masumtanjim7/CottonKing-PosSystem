import django_filters
from django.db.models import Q

from .models import ProductVariant


class ProductVariantFilter(django_filters.FilterSet):
    sku = django_filters.CharFilter(field_name="sku", lookup_expr="iexact")
    barcode = django_filters.CharFilter(method="filter_barcode")
    base_barcode = django_filters.CharFilter(field_name="base_barcode", lookup_expr="exact")
    category = django_filters.UUIDFilter(field_name="product__category_id")

    class Meta:
        model = ProductVariant
        fields = ["product", "category", "sku", "barcode", "base_barcode", "size", "color", "is_active"]

    def filter_barcode(self, queryset, name, value):
        code = (value or "").strip()
        if not code:
            return queryset
        return queryset.filter(
            Q(barcode=code)
            | Q(base_barcode=code)
            | Q(barcodes__barcode=code, barcodes__is_active=True)
        ).distinct()

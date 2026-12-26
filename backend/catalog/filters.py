import django_filters

from .models import ProductVariant


class ProductVariantFilter(django_filters.FilterSet):
    sku = django_filters.CharFilter(field_name="sku", lookup_expr="iexact")
    barcode = django_filters.CharFilter(field_name="barcode", lookup_expr="exact")
    category = django_filters.UUIDFilter(field_name="product__category_id")

    class Meta:
        model = ProductVariant
        fields = ["product", "category", "sku", "barcode", "size", "color", "is_active"]

from drf_spectacular.utils import extend_schema
from rest_framework import viewsets

from core.permissions import IsAdminOrReadOnly

from .filters import ProductVariantFilter
from .models import Category, Product, ProductVariant, UnitOfMeasure
from .serializers import (
    CategorySerializer,
    ProductSerializer,
    ProductVariantSerializer,
    UnitOfMeasureSerializer,
)


@extend_schema(tags=["Catalog"])
class CategoryViewSet(viewsets.ModelViewSet):
    queryset = Category.objects.select_related("parent").all()
    serializer_class = CategorySerializer
    permission_classes = [IsAdminOrReadOnly]
    filterset_fields = ["parent", "is_active", "slug"]
    search_fields = ["name", "slug"]
    ordering_fields = ["name", "created_at"]


@extend_schema(tags=["Catalog"])
class UnitOfMeasureViewSet(viewsets.ModelViewSet):
    queryset = UnitOfMeasure.objects.all()
    serializer_class = UnitOfMeasureSerializer
    permission_classes = [IsAdminOrReadOnly]
    filterset_fields = ["short_code"]
    search_fields = ["name", "short_code"]
    ordering_fields = ["name", "short_code", "base_multiplier"]


@extend_schema(tags=["Catalog"])
class ProductViewSet(viewsets.ModelViewSet):
    queryset = (
        Product.objects.select_related("category", "uom")
        .prefetch_related("variants")
        .all()
    )
    serializer_class = ProductSerializer
    permission_classes = [IsAdminOrReadOnly]
    filterset_fields = ["category", "brand", "uom", "is_active"]
    search_fields = ["name", "brand", "description", "variants__sku", "variants__barcode"]
    ordering_fields = ["name", "brand", "created_at"]


@extend_schema(tags=["Catalog"])
class ProductVariantViewSet(viewsets.ModelViewSet):
    queryset = ProductVariant.objects.select_related(
        "product",
        "product__category",
        "product__uom",
    ).all()
    serializer_class = ProductVariantSerializer
    permission_classes = [IsAdminOrReadOnly]
    filterset_class = ProductVariantFilter
    search_fields = ["sku", "barcode", "product__name", "product__brand", "size", "color", "pack_size"]
    ordering_fields = ["sku", "retail_price", "cost_price", "created_at"]

from django.db import transaction
from django.db.models import Q
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from core.models import get_default_warehouse
from core.permissions import IsAdminOrReadOnly
from inventory.models import BranchStock
from parties.models import Customer

from .filters import ProductVariantFilter
from .models import Category, Product, ProductVariant, UnitOfMeasure, VariantBarcode
from .serializers import (
    BarcodeLookupResponseSerializer,
    CategorySerializer,
    GenerateClientBarcodesRequestSerializer,
    GenerateClientBarcodesResponseSerializer,
    ProductSerializer,
    ProductVariantSerializer,
    UnitOfMeasureSerializer,
    VariantBarcodeSerializer,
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
        .prefetch_related("variants__barcodes__customer")
        .all()
    )
    serializer_class = ProductSerializer
    permission_classes = [IsAdminOrReadOnly]
    filterset_fields = ["category", "brand", "uom", "is_active"]
    search_fields = [
        "name",
        "brand",
        "description",
        "variants__sku",
        "variants__barcode",
        "variants__base_barcode",
        "variants__barcodes__barcode",
    ]
    ordering_fields = ["name", "brand", "created_at"]


@extend_schema(tags=["Catalog"])
class ProductVariantViewSet(viewsets.ModelViewSet):
    queryset = (
        ProductVariant.objects.select_related(
            "product",
            "product__category",
            "product__uom",
        )
        .prefetch_related("barcodes__customer")
        .all()
    )
    serializer_class = ProductVariantSerializer
    permission_classes = [IsAdminOrReadOnly]
    filterset_class = ProductVariantFilter
    search_fields = [
        "sku",
        "barcode",
        "base_barcode",
        "barcodes__barcode",
        "product__name",
        "product__brand",
        "size",
        "color",
        "pack_size",
    ]
    ordering_fields = ["sku", "retail_price", "mrp", "trade_price", "cost_price", "created_at"]

    @extend_schema(
        parameters=[
            OpenApiParameter(
                name="barcode",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=True,
                description="Mother barcode, base_barcode, or client-specific VariantBarcode.",
            ),
            OpenApiParameter(
                name="branch",
                type=OpenApiTypes.UUID,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Optional warehouse/branch UUID (defaults to active CottonKing warehouse).",
            ),
        ],
        responses={200: BarcodeLookupResponseSerializer},
    )
    @action(
        detail=False,
        methods=["get"],
        url_path="lookup",
        permission_classes=[IsAuthenticated],
    )
    def lookup(self, request):
        code = (request.query_params.get("barcode") or "").strip()
        if not code:
            return Response(
                {"detail": "Query parameter 'barcode' is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        matched_via = "MOTHER_BARCODE"
        matched_customer = None
        matched_client_item_name = ""

        client_barcode = (
            VariantBarcode.objects.select_related(
                "variant__product",
                "variant__product__category",
                "variant__product__uom",
                "customer",
            )
            .prefetch_related("variant__barcodes__customer")
            .filter(barcode=code, is_active=True)
            .first()
        )

        if client_barcode is not None:
            variant = client_barcode.variant
            matched_via = "CLIENT_BARCODE"
            matched_client_item_name = client_barcode.client_item_name
            if client_barcode.customer is not None:
                matched_customer = {
                    "id": str(client_barcode.customer.id),
                    "name": client_barcode.customer.name,
                    "barcode_prefix": client_barcode.customer.barcode_prefix,
                }
        else:
            variant = (
                self.get_queryset()
                .filter(Q(barcode=code) | Q(base_barcode=code))
                .first()
            )
            if variant is None:
                return Response(
                    {"detail": f"No product variant found for barcode '{code}'."},
                    status=status.HTTP_404_NOT_FOUND,
                )

        branch_id = request.query_params.get("branch")
        if not branch_id:
            warehouse = get_default_warehouse()
            branch_id = warehouse.id if warehouse else None

        warehouse_stock = 0
        if branch_id:
            warehouse_stock = (
                BranchStock.objects.filter(branch_id=branch_id, variant=variant)
                .values_list("quantity", flat=True)
                .first()
                or 0
            )

        data = ProductVariantSerializer(variant, context={"request": request}).data
        data.update(
            {
                "warehouse_stock": warehouse_stock,
                "matched_barcode": code,
                "matched_via": matched_via,
                "matched_customer": matched_customer,
                "matched_client_item_name": matched_client_item_name,
            }
        )
        return Response(data, status=status.HTTP_200_OK)

    @extend_schema(
        request=GenerateClientBarcodesRequestSerializer,
        responses={200: GenerateClientBarcodesResponseSerializer},
    )
    @action(
        detail=True,
        methods=["post"],
        url_path="generate-client-barcodes",
    )
    def generate_client_barcodes(self, request, pk=None):
        variant = self.get_object()
        base_code = (variant.base_barcode or "").strip()
        if not base_code:
            return Response(
                {"detail": "Set a base_barcode on this variant before generating client barcodes."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        req_serializer = GenerateClientBarcodesRequestSerializer(data=request.data)
        req_serializer.is_valid(raise_exception=True)
        customer_ids = req_serializer.validated_data.get("customer_ids")

        customers_qs = Customer.objects.filter(is_active=True).exclude(barcode_prefix="")
        if customer_ids:
            customers_qs = customers_qs.filter(id__in=customer_ids)
        customers = list(customers_qs.order_by("name"))

        created: list[VariantBarcode] = []
        skipped: list[dict[str, str]] = []

        with transaction.atomic():
            for customer in customers:
                prefix = customer.barcode_prefix.strip()
                if not prefix:
                    continue
                full_code = f"{prefix}{base_code}"
                if VariantBarcode.objects.filter(barcode=full_code).exists():
                    skipped.append(
                        {
                            "customer_id": str(customer.id),
                            "customer_name": customer.name,
                            "barcode": full_code,
                            "reason": "already_exists",
                        }
                    )
                    continue
                vb = VariantBarcode.objects.create(
                    variant=variant,
                    barcode=full_code,
                    customer=customer,
                    is_active=True,
                )
                created.append(vb)

        return Response(
            {
                "variant_id": str(variant.id),
                "base_barcode": base_code,
                "created_count": len(created),
                "skipped_count": len(skipped),
                "created": VariantBarcodeSerializer(created, many=True).data,
                "skipped": skipped,
            },
            status=status.HTTP_200_OK,
        )


@extend_schema(tags=["Catalog"])
class VariantBarcodeViewSet(viewsets.ModelViewSet):
    queryset = VariantBarcode.objects.select_related(
        "variant",
        "variant__product",
        "customer",
    ).all()
    serializer_class = VariantBarcodeSerializer
    permission_classes = [IsAdminOrReadOnly]
    filterset_fields = ["variant", "customer", "barcode", "is_active"]
    search_fields = [
        "barcode",
        "client_item_name",
        "variant__sku",
        "variant__product__name",
        "customer__name",
    ]
    ordering_fields = ["barcode", "created_at"]

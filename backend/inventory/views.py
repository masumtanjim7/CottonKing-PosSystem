from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core.permissions import IsManagerOrAdmin, IsManagerOrAdminOrReadOnly

from .filters import BranchStockFilter, StockMovementFilter
from .models import BranchStock, StockMovement, StockTransfer
from .serializers import (
    BranchStockSerializer,
    StockAdjustmentSerializer,
    StockMovementSerializer,
    StockTransferSerializer,
)
from .services import adjust_stock, dispatch_transfer, receive_transfer


@extend_schema(tags=["Inventory"])
class BranchStockViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = BranchStock.objects.select_related(
        "branch",
        "variant",
        "variant__product",
    ).all()
    serializer_class = BranchStockSerializer
    permission_classes = [IsAuthenticated]
    filterset_class = BranchStockFilter
    search_fields = [
        "branch__code",
        "branch__name",
        "variant__sku",
        "variant__barcode",
        "variant__product__name",
    ]
    ordering_fields = ["quantity", "branch__code", "variant__sku", "updated_at"]


@extend_schema(tags=["Inventory"])
class StockMovementViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = StockMovement.objects.select_related(
        "branch",
        "variant",
        "variant__product",
        "created_by",
    ).all()
    serializer_class = StockMovementSerializer
    permission_classes = [IsAuthenticated]
    filterset_class = StockMovementFilter
    search_fields = [
        "variant__sku",
        "variant__barcode",
        "variant__product__name",
        "reference_id",
        "notes",
        "created_by__username",
    ]
    ordering_fields = ["created_at", "quantity_change", "balance_after"]


@extend_schema(tags=["Inventory"])
class StockTransferViewSet(viewsets.ModelViewSet):
    queryset = (
        StockTransfer.objects.select_related(
            "from_branch",
            "to_branch",
            "created_by",
            "received_by",
        )
        .prefetch_related("items__variant__product")
        .all()
    )
    serializer_class = StockTransferSerializer
    permission_classes = [IsManagerOrAdminOrReadOnly]
    filterset_fields = ["status", "from_branch", "to_branch"]
    search_fields = ["transfer_number", "from_branch__code", "to_branch__code", "notes"]
    ordering_fields = ["created_at", "transfer_number", "status"]

    def perform_destroy(self, instance):
        if instance.status != StockTransfer.Status.PENDING:
            raise ValidationError("Only PENDING transfers can be deleted.")
        instance.delete()

    @extend_schema(request=None, responses={200: StockTransferSerializer})
    @action(
        detail=True,
        methods=["post"],
        url_path="dispatch",
        permission_classes=[IsManagerOrAdmin],
    )
    def dispatch_action(self, request, pk=None):
        transfer = self.get_object()
        try:
            updated = dispatch_transfer(transfer, request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            StockTransferSerializer(updated, context=self.get_serializer_context()).data,
            status=status.HTTP_200_OK,
        )

    @extend_schema(request=None, responses={200: StockTransferSerializer})
    @action(
        detail=True,
        methods=["post"],
        url_path="receive",
        permission_classes=[IsManagerOrAdmin],
    )
    def receive_action(self, request, pk=None):
        transfer = self.get_object()
        try:
            updated = receive_transfer(transfer, request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            StockTransferSerializer(updated, context=self.get_serializer_context()).data,
            status=status.HTTP_200_OK,
        )


class StockAdjustmentView(APIView):
    permission_classes = [IsManagerOrAdmin]

    @extend_schema(
        tags=["Inventory"],
        request=StockAdjustmentSerializer,
        responses={201: StockMovementSerializer},
    )
    def post(self, request):
        serializer = StockAdjustmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            movement = adjust_stock(
                branch=data["branch"],
                variant=data["variant"],
                quantity_change=data["quantity_change"],
                movement_type=data["movement_type"],
                user=request.user,
                reference_id=data.get("reference_id", ""),
                notes=data.get("notes", ""),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            StockMovementSerializer(movement).data,
            status=status.HTTP_201_CREATED,
        )

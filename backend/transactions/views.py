import django_filters
from django.db.models import Q
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from core.models import ActivityLog, Notification, get_default_warehouse
from core.permissions import (
    IsManagerOrAdmin,
    IsManagerOrAdminOrReadOnly,
    get_or_create_staff_profile,
    is_manager_or_admin,
)
from core.services import create_notification, log_activity

from .models import (
    CashRegisterShift,
    CustomerPayment,
    FieldOrder,
    Purchase,
    Sale,
    SaleReturn,
    TopSheet,
    TopSheetItem,
)
from .serializers import (
    CashRegisterShiftSerializer,
    CustomerPaymentCreateSerializer,
    CustomerPaymentSerializer,
    FieldOrderCreateSerializer,
    FieldOrderSerializer,
    MissingGrnAlertResponseSerializer,
    PurchaseSerializer,
    SaleBatchSyncResponseSerializer,
    SaleBatchSyncSerializer,
    SaleCreateSerializer,
    SaleDeliveryUpdateSerializer,
    SaleRecordGrnSerializer,
    SaleReturnConfirmRestockSerializer,
    SaleReturnCreateSerializer,
    SaleReturnRejectSerializer,
    SaleReturnSerializer,
    SaleSerializer,
    SaleVoidSerializer,
    ShiftCloseSerializer,
    ShiftOpenSerializer,
    TopSheetCancelItemSerializer,
    TopSheetCreateSerializer,
    TopSheetSerializer,
)
from .services import (
    cancel_top_sheet_item,
    close_shift,
    complete_sale,
    confirm_return_restock,
    create_field_order,
    create_top_sheet,
    open_shift,
    process_sale_return,
    receive_purchase,
    record_customer_payment,
    record_grn,
    reject_return_damaged,
    void_sale,
)


class FieldOrderFilter(django_filters.FilterSet):
    active_queue = django_filters.BooleanFilter(method="filter_active_queue")

    class Meta:
        model = FieldOrder
        fields = [
            "status",
            "customer",
            "outlet",
            "order_taker",
            "is_dismissed_from_display",
            "active_queue",
        ]

    def filter_active_queue(self, queryset, name, value):
        if value is True:
            return queryset.filter(
                status=FieldOrder.Status.PENDING,
                is_dismissed_from_display=False,
            )
        return queryset


@extend_schema(tags=["Shifts"])
class CashRegisterShiftViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = CashRegisterShift.objects.select_related("branch", "cashier__user").all()
    serializer_class = CashRegisterShiftSerializer
    permission_classes = [IsAuthenticated]
    filterset_fields = ["branch", "cashier", "status"]
    search_fields = ["branch__code", "cashier__user__username", "notes"]
    ordering_fields = ["opened_at", "closed_at", "opening_cash", "expected_cash"]

    @extend_schema(
        request=ShiftOpenSerializer,
        responses={201: CashRegisterShiftSerializer},
    )
    @action(detail=False, methods=["post"], url_path="open")
    def open_action(self, request):
        serializer = ShiftOpenSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        profile = get_or_create_staff_profile(request.user)
        branch = (
            serializer.validated_data.get("branch")
            or profile.branch
            or get_default_warehouse()
        )
        if branch is None:
            return Response(
                {"detail": "Branch is required because no default warehouse is configured."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            shift = open_shift(
                branch=branch,
                user=request.user,
                opening_cash=serializer.validated_data["opening_cash"],
                notes=serializer.validated_data.get("notes", ""),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            CashRegisterShiftSerializer(shift).data,
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        request=ShiftCloseSerializer,
        responses={200: CashRegisterShiftSerializer},
    )
    @action(detail=True, methods=["post"], url_path="close")
    def close_action(self, request, pk=None):
        shift = self.get_object()
        profile = get_or_create_staff_profile(request.user)
        if shift.cashier_id != profile.id and not is_manager_or_admin(request.user):
            return Response(
                {"detail": "You can only close your own shift unless you are a Manager or Admin."},
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = ShiftCloseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            closed = close_shift(
                shift=shift,
                actual_closing_cash=serializer.validated_data["actual_closing_cash"],
                user=request.user,
                notes=serializer.validated_data.get("notes", ""),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            CashRegisterShiftSerializer(closed).data,
            status=status.HTTP_200_OK,
        )


@extend_schema(tags=["Purchases"])
class PurchaseViewSet(viewsets.ModelViewSet):
    queryset = (
        Purchase.objects.select_related("branch", "vendor", "created_by")
        .prefetch_related("items__variant__product")
        .all()
    )
    serializer_class = PurchaseSerializer
    permission_classes = [IsManagerOrAdminOrReadOnly]
    filterset_fields = ["branch", "vendor", "status", "payment_status"]
    search_fields = ["purchase_number", "vendor__name", "vendor__company_name", "notes"]
    ordering_fields = ["created_at", "total_amount", "status"]

    def perform_destroy(self, instance):
        if instance.status != Purchase.Status.DRAFT:
            raise ValidationError("Only DRAFT purchases can be deleted.")
        instance.delete()

    @extend_schema(request=None, responses={200: PurchaseSerializer})
    @action(
        detail=True,
        methods=["post"],
        url_path="receive",
        permission_classes=[IsManagerOrAdmin],
    )
    def receive_action(self, request, pk=None):
        purchase = self.get_object()
        try:
            updated = receive_purchase(purchase, request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            PurchaseSerializer(updated, context=self.get_serializer_context()).data,
            status=status.HTTP_200_OK,
        )


@extend_schema(tags=["Field Orders"])
class FieldOrderViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = (
        FieldOrder.objects.select_related("customer", "outlet", "order_taker__user")
        .prefetch_related("items__variant__product", "chalans")
        .all()
    )
    serializer_class = FieldOrderSerializer
    permission_classes = [IsAuthenticated]
    filterset_class = FieldOrderFilter
    search_fields = [
        "order_number",
        "po_number",
        "customer__name",
        "customer__phone",
        "outlet__name",
        "outlet__outlet_code",
        "order_taker__user__username",
        "order_taker__user__first_name",
        "notes",
    ]
    ordering_fields = ["created_at", "total_estimated_amount", "status"]

    @extend_schema(request=FieldOrderCreateSerializer, responses={201: FieldOrderSerializer})
    def create(self, request, *args, **kwargs):
        serializer = FieldOrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            order = create_field_order(serializer.validated_data, request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(FieldOrderSerializer(order).data, status=status.HTTP_201_CREATED)

    @extend_schema(request=None, responses={200: FieldOrderSerializer})
    @action(detail=True, methods=["post"], url_path="dismiss")
    def dismiss_action(self, request, pk=None):
        order = self.get_object()
        order.is_dismissed_from_display = True
        order.save(update_fields=["is_dismissed_from_display", "updated_at"])
        log_activity(
            actor=request.user,
            category=ActivityLog.Category.ORDER,
            action="Field Order Dismissed",
            description=f"Dismissed {order.order_number} from live queue display.",
            reference_number=order.order_number,
        )
        return Response(FieldOrderSerializer(order).data, status=status.HTTP_200_OK)

    @extend_schema(request=None, responses={200: FieldOrderSerializer})
    @action(detail=True, methods=["post"], url_path="restore")
    def restore_action(self, request, pk=None):
        order = self.get_object()
        order.is_dismissed_from_display = False
        order.save(update_fields=["is_dismissed_from_display", "updated_at"])
        log_activity(
            actor=request.user,
            category=ActivityLog.Category.ORDER,
            action="Field Order Restored",
            description=f"Restored {order.order_number} back to active pending queue.",
            reference_number=order.order_number,
        )
        return Response(FieldOrderSerializer(order).data, status=status.HTTP_200_OK)

    @extend_schema(request=None, responses={200: FieldOrderSerializer})
    @action(detail=True, methods=["post"], url_path="cancel")
    def cancel_action(self, request, pk=None):
        order = self.get_object()
        if order.status == FieldOrder.Status.FULFILLED:
            return Response(
                {"detail": "Fulfilled orders cannot be cancelled."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        order.status = FieldOrder.Status.CANCELLED
        order.is_dismissed_from_display = True
        order.save(update_fields=["status", "is_dismissed_from_display", "updated_at"])
        log_activity(
            actor=request.user,
            category=ActivityLog.Category.ORDER,
            action="Field Order Cancelled",
            description=f"Cancelled field order {order.order_number}.",
            reference_number=order.order_number,
        )
        return Response(FieldOrderSerializer(order).data, status=status.HTTP_200_OK)

    @extend_schema(
        parameters=[
            OpenApiParameter(
                name="q",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=True,
                description="Exact or partial Order # (ORD-...) or Client PO Number.",
            )
        ],
        responses={200: FieldOrderSerializer},
    )
    @action(detail=False, methods=["get"], url_path="lookup")
    def lookup_action(self, request):
        query = (request.query_params.get("q") or "").strip()
        if not query:
            return Response(
                {"detail": "Query parameter 'q' (Order # or PO Number) is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        pending_qs = self.get_queryset().filter(status=FieldOrder.Status.PENDING)
        order = (
            pending_qs.filter(
                Q(order_number__iexact=query) | Q(po_number__iexact=query)
            )
            .order_by("-created_at")
            .first()
        )
        if order is None:
            order = (
                pending_qs.filter(
                    Q(order_number__icontains=query) | Q(po_number__icontains=query)
                )
                .order_by("-created_at")
                .first()
            )
        if order is None:
            return Response(
                {"detail": f"No pending field order found matching '{query}'."},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(FieldOrderSerializer(order).data, status=status.HTTP_200_OK)


@extend_schema(tags=["Sales"])
class SaleViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = (
        Sale.objects.select_related(
            "branch",
            "shift",
            "customer",
            "outlet",
            "cashier__user",
            "field_order",
            "order_taker__user",
            "packer__user",
            "delivery_staff__user",
        )
        .prefetch_related("items__variant__product", "payments", "top_sheet_items__top_sheet")
        .all()
    )
    serializer_class = SaleSerializer
    permission_classes = [IsAuthenticated]
    filterset_fields = [
        "branch",
        "shift",
        "customer",
        "outlet",
        "cashier",
        "field_order",
        "order_taker",
        "packer",
        "delivery_staff",
        "sale_type",
        "status",
        "delivery_status",
        "grn_status",
        "bill_submission_status",
        "is_offline_synced",
        "has_stock_discrepancy",
    ]
    search_fields = [
        "invoice_number",
        "chalan_number",
        "po_number",
        "grn_number",
        "field_order__order_number",
        "customer__name",
        "customer__phone",
        "outlet__name",
        "cashier__user__username",
        "notes",
    ]
    ordering_fields = ["sold_at", "total_amount", "created_at"]

    @extend_schema(request=SaleCreateSerializer, responses={201: SaleSerializer})
    def create(self, request, *args, **kwargs):
        serializer = SaleCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        client_uuid = serializer.validated_data.get("client_sale_uuid")
        already_exists = (
            client_uuid is not None
            and Sale.objects.filter(client_sale_uuid=client_uuid).exists()
        )
        try:
            sale = complete_sale(serializer.validated_data, request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        resp_status = status.HTTP_200_OK if already_exists else status.HTTP_201_CREATED
        return Response(SaleSerializer(sale).data, status=resp_status)

    @extend_schema(
        request=SaleBatchSyncSerializer,
        responses={200: SaleBatchSyncResponseSerializer},
    )
    @action(detail=False, methods=["post"], url_path="sync")
    def sync_action(self, request):
        serializer = SaleBatchSyncSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        synced_sales = []
        errors = []
        for idx, sale_payload in enumerate(serializer.validated_data["sales"]):
            payload = dict(sale_payload)
            payload["is_offline_synced"] = True
            try:
                sale = complete_sale(payload, request.user)
                synced_sales.append(sale)
            except ValueError as exc:
                errors.append(
                    {
                        "index": idx,
                        "client_sale_uuid": payload.get("client_sale_uuid"),
                        "detail": str(exc),
                    }
                )

        discrepancy_count = sum(1 for s in synced_sales if s.has_stock_discrepancy)
        return Response(
            {
                "synced_count": len(synced_sales),
                "discrepancy_count": discrepancy_count,
                "synced": SaleSerializer(synced_sales, many=True).data,
                "errors": errors,
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(request=SaleVoidSerializer, responses={200: SaleSerializer})
    @action(
        detail=True,
        methods=["post"],
        url_path="void",
        permission_classes=[IsManagerOrAdmin],
    )
    def void_action(self, request, pk=None):
        sale = self.get_object()
        serializer = SaleVoidSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            voided = void_sale(
                sale=sale,
                user=request.user,
                reason=serializer.validated_data.get("reason", ""),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(SaleSerializer(voided).data, status=status.HTTP_200_OK)

    @extend_schema(request=SaleDeliveryUpdateSerializer, responses={200: SaleSerializer})
    @action(detail=True, methods=["patch"], url_path="delivery")
    def delivery_action(self, request, pk=None):
        sale = self.get_object()
        serializer = SaleDeliveryUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        updated_fields = []
        for field in ("delivery_status", "delivered_by", "vehicle_no", "delivery_address"):
            if field in data:
                setattr(sale, field, data[field])
                updated_fields.append(field)

        if updated_fields:
            updated_fields.append("updated_at")
            sale.save(update_fields=updated_fields)
            chalan_ref = sale.chalan_number or sale.invoice_number
            log_activity(
                actor=request.user,
                category=ActivityLog.Category.DELIVERY,
                action=f"Delivery Updated ({sale.delivery_status})",
                description=(
                    f"Updated delivery for {chalan_ref} to {sale.delivery_status}"
                    + (f" via {sale.delivered_by}" if sale.delivered_by else "")
                    + (f" ({sale.vehicle_no})" if sale.vehicle_no else "")
                ),
                reference_number=chalan_ref,
                metadata={"sale_id": str(sale.id), "delivery_status": sale.delivery_status},
            )
            create_notification(
                notification_type=Notification.NotificationType.DELIVERY_UPDATE,
                title=f"Delivery {sale.delivery_status}: {chalan_ref}",
                message=(
                    f"Chalan {chalan_ref} marked {sale.delivery_status}"
                    + (f" by {sale.delivered_by}" if sale.delivered_by else "")
                    + "."
                ),
                reference_type="SALE",
                reference_id=str(sale.id),
                link_url="/sales",
            )

        return Response(SaleSerializer(sale).data, status=status.HTTP_200_OK)

    @extend_schema(
        parameters=[
            OpenApiParameter(
                name="chalan",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=True,
                description="Chalan number (e.g. CH-20261228-0001) or Invoice number.",
            )
        ],
        responses={200: SaleSerializer},
    )
    @action(detail=False, methods=["get"], url_path="lookup-chalan")
    def lookup_chalan_action(self, request):
        code = (request.query_params.get("chalan") or "").strip()
        if not code:
            return Response(
                {"detail": "Query parameter 'chalan' is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        sale = (
            self.get_queryset()
            .filter(
                Q(chalan_number__iexact=code)
                | Q(invoice_number__iexact=code)
                | Q(grn_number__iexact=code)
            )
            .first()
        )
        if sale is None:
            return Response(
                {"detail": f"No chalan found matching '{code}'."},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(SaleSerializer(sale).data, status=status.HTTP_200_OK)

    @extend_schema(
        parameters=[
            OpenApiParameter(
                name="outlet",
                type=OpenApiTypes.UUID,
                location=OpenApiParameter.QUERY,
                required=False,
                description="CustomerOutlet UUID to check missing GRNs.",
            ),
            OpenApiParameter(
                name="customer",
                type=OpenApiTypes.UUID,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Customer UUID to check missing GRNs.",
            ),
        ],
        responses={200: MissingGrnAlertResponseSerializer},
    )
    @action(detail=False, methods=["get"], url_path="missing-grn-alert")
    def missing_grn_alert_action(self, request):
        outlet_id = request.query_params.get("outlet")
        customer_id = request.query_params.get("customer")

        qs = (
            Sale.objects.select_related("customer", "outlet")
            .filter(
                sale_type=Sale.SaleType.WHOLESALE,
                status=Sale.Status.COMPLETED,
                grn_status=Sale.GrnStatus.PENDING,
            )
            .order_by("-sold_at")
        )
        if outlet_id:
            qs = qs.filter(outlet_id=outlet_id)
        elif customer_id:
            qs = qs.filter(customer_id=customer_id)
        else:
            return Response({"missing_count": 0, "chalans": []}, status=status.HTTP_200_OK)

        chalans = [
            {
                "id": s.id,
                "chalan_number": s.chalan_number,
                "invoice_number": s.invoice_number,
                "po_number": s.po_number,
                "customer_name": s.customer.name if s.customer_id else None,
                "outlet_name": s.outlet.name if s.outlet_id else None,
                "sold_at": s.sold_at,
                "total_amount": s.total_amount,
            }
            for s in qs[:50]
        ]
        return Response(
            {
                "missing_count": qs.count(),
                "chalans": chalans,
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        request=SaleRecordGrnSerializer,
        responses={200: SaleSerializer},
    )
    @action(detail=True, methods=["post"], url_path="record-grn")
    def record_grn_action(self, request, pk=None):
        sale = self.get_object()
        serializer = SaleRecordGrnSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            updated = record_grn(
                sale=sale,
                grn_number=data["grn_number"],
                grn_received_amount=data.get("grn_received_amount"),
                po_number=data.get("po_number", ""),
                grn_notes=data.get("grn_notes", ""),
                restock_shortage=data.get("restock_shortage", False),
                returned_items=data.get("returned_items", []),
                user=request.user,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(SaleSerializer(updated).data, status=status.HTTP_200_OK)


@extend_schema(tags=["Returns"])
class SaleReturnViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = (
        SaleReturn.objects.select_related(
            "original_sale",
            "original_sale__customer",
            "original_sale__outlet",
            "branch",
            "processed_by__user",
            "inspected_by",
        )
        .prefetch_related("items__variant__product")
        .all()
    )
    serializer_class = SaleReturnSerializer
    permission_classes = [IsAuthenticated]
    filterset_fields = [
        "original_sale",
        "branch",
        "return_type",
        "processed_by",
        "inspection_status",
    ]
    search_fields = [
        "return_number",
        "original_sale__invoice_number",
        "original_sale__chalan_number",
        "original_sale__customer__name",
        "reason",
        "inspection_notes",
    ]
    ordering_fields = ["created_at", "total_refund_amount", "inspection_status"]

    @extend_schema(request=SaleReturnCreateSerializer, responses={201: SaleReturnSerializer})
    def create(self, request, *args, **kwargs):
        serializer = SaleReturnCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            sale_return = process_sale_return(
                original_sale=data["original_sale"],
                items_data=data["items"],
                return_type=data["return_type"],
                reason=data.get("reason", ""),
                user=request.user,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            SaleReturnSerializer(sale_return).data,
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        request=SaleReturnConfirmRestockSerializer,
        responses={200: SaleReturnSerializer},
    )
    @action(
        detail=True,
        methods=["post"],
        url_path="confirm-restock",
        permission_classes=[IsManagerOrAdmin],
    )
    def confirm_restock_action(self, request, pk=None):
        sale_return = self.get_object()
        serializer = SaleReturnConfirmRestockSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            updated = confirm_return_restock(
                sale_return=sale_return,
                items_data=data.get("items"),
                inspection_notes=data.get("inspection_notes", ""),
                user=request.user,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(SaleReturnSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(
        request=SaleReturnRejectSerializer,
        responses={200: SaleReturnSerializer},
    )
    @action(
        detail=True,
        methods=["post"],
        url_path="reject",
        permission_classes=[IsManagerOrAdmin],
    )
    def reject_action(self, request, pk=None):
        sale_return = self.get_object()
        serializer = SaleReturnRejectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            updated = reject_return_damaged(
                sale_return=sale_return,
                inspection_notes=serializer.validated_data.get("inspection_notes", ""),
                user=request.user,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(SaleReturnSerializer(updated).data, status=status.HTTP_200_OK)


@extend_schema(tags=["Customer Payments"])
class CustomerPaymentViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = CustomerPayment.objects.select_related(
        "customer",
        "sale",
        "received_by",
    ).all()
    serializer_class = CustomerPaymentSerializer
    permission_classes = [IsAuthenticated]
    filterset_fields = ["customer", "sale", "method", "payment_date"]
    search_fields = [
        "receipt_number",
        "customer__name",
        "customer__phone",
        "sale__invoice_number",
        "reference_no",
        "notes",
    ]
    ordering_fields = ["payment_date", "amount", "created_at"]

    @extend_schema(
        request=CustomerPaymentCreateSerializer,
        responses={201: CustomerPaymentSerializer},
    )
    def create(self, request, *args, **kwargs):
        serializer = CustomerPaymentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            payment = record_customer_payment(serializer.validated_data, request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            CustomerPaymentSerializer(payment).data,
            status=status.HTTP_201_CREATED,
        )


@extend_schema(tags=["Top Sheets"])
class TopSheetViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = (
        TopSheet.objects.select_related("customer", "created_by")
        .prefetch_related("items__sale__outlet")
        .all()
    )
    serializer_class = TopSheetSerializer
    permission_classes = [IsAuthenticated]
    filterset_fields = ["customer", "status", "submit_date"]
    search_fields = [
        "top_sheet_number",
        "customer__name",
        "items__sale__chalan_number",
        "items__sale__grn_number",
        "notes",
    ]
    ordering_fields = ["submit_date", "total_grn_amount", "created_at"]

    @extend_schema(
        request=TopSheetCreateSerializer,
        responses={201: TopSheetSerializer},
    )
    def create(self, request, *args, **kwargs):
        serializer = TopSheetCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            top_sheet = create_top_sheet(
                customer=data["customer"],
                sale_ids=data["sale_ids"],
                submit_date=data.get("submit_date"),
                notes=data.get("notes", ""),
                user=request.user,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(TopSheetSerializer(top_sheet).data, status=status.HTTP_201_CREATED)

    @extend_schema(
        request=TopSheetCancelItemSerializer,
        responses={200: TopSheetSerializer},
    )
    @action(detail=True, methods=["post"], url_path="cancel-item")
    def cancel_item_action(self, request, pk=None):
        top_sheet = self.get_object()
        serializer = TopSheetCancelItemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        item = top_sheet.items.filter(id=data["item_id"]).first()
        if item is None:
            return Response(
                {"detail": "TopSheet item not found on this Top Sheet."},
                status=status.HTTP_404_NOT_FOUND,
            )
        try:
            updated_sheet = cancel_top_sheet_item(
                item=item,
                reason=data.get("reason", ""),
                user=request.user,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(TopSheetSerializer(updated_sheet).data, status=status.HTTP_200_OK)

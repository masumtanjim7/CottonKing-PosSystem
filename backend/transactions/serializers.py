from decimal import Decimal, ROUND_HALF_UP

from django.db import transaction
from rest_framework import serializers

from catalog.models import ProductVariant
from core.models import Branch, StaffProfile, get_default_warehouse
from parties.models import Customer, CustomerOutlet

from .models import (
    CashRegisterShift,
    CustomerPayment,
    FieldOrder,
    FieldOrderItem,
    Purchase,
    PurchaseItem,
    Sale,
    SaleItem,
    SalePayment,
    SaleReturn,
    SaleReturnItem,
    TopSheet,
    TopSheetItem,
)

TWO_PLACES = Decimal("0.01")


def _q(val: Decimal) -> Decimal:
    return Decimal(val).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def _staff_display_name(staff: StaffProfile | None) -> str | None:
    if staff is None:
        return None
    full = f"{staff.user.first_name} {staff.user.last_name}".strip()
    return full or staff.user.username


# ---------------------------------------------------------------------------
# Cash Register Shifts
# ---------------------------------------------------------------------------


class CashRegisterShiftSerializer(serializers.ModelSerializer):
    branch_code = serializers.CharField(source="branch.code", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    cashier_username = serializers.CharField(source="cashier.user.username", read_only=True)

    class Meta:
        model = CashRegisterShift
        fields = (
            "id",
            "branch",
            "branch_code",
            "branch_name",
            "cashier",
            "cashier_username",
            "opening_cash",
            "expected_cash",
            "actual_closing_cash",
            "discrepancy",
            "status",
            "opened_at",
            "closed_at",
            "notes",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class ShiftOpenSerializer(serializers.Serializer):
    branch = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        required=False,
        allow_null=True,
        help_text="Optional branch UUID. Defaults to the logged-in staff member's branch.",
    )
    opening_cash = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        default=Decimal("0.00"),
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")


class ShiftCloseSerializer(serializers.Serializer):
    actual_closing_cash = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")


# ---------------------------------------------------------------------------
# Purchases
# ---------------------------------------------------------------------------


class PurchaseItemSerializer(serializers.ModelSerializer):
    sku = serializers.CharField(source="variant.sku", read_only=True)
    product_name = serializers.CharField(source="variant.product.name", read_only=True)
    line_total = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        read_only=True,
    )

    class Meta:
        model = PurchaseItem
        fields = (
            "id",
            "variant",
            "sku",
            "product_name",
            "quantity",
            "unit_cost",
            "line_total",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "sku", "product_name", "line_total", "created_at", "updated_at")


class PurchaseSerializer(serializers.ModelSerializer):
    purchase_number = serializers.CharField(max_length=50, required=False, allow_blank=True)
    branch = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.all(),
        required=False,
        allow_null=True,
    )
    branch_code = serializers.CharField(source="branch.code", read_only=True)
    vendor_name = serializers.CharField(source="vendor.name", read_only=True)
    created_by_username = serializers.CharField(
        source="created_by.username",
        read_only=True,
        default=None,
    )
    items = PurchaseItemSerializer(many=True)

    class Meta:
        model = Purchase
        fields = (
            "id",
            "purchase_number",
            "branch",
            "branch_code",
            "vendor",
            "vendor_name",
            "status",
            "subtotal",
            "discount_amount",
            "tax_amount",
            "total_amount",
            "paid_amount",
            "payment_status",
            "notes",
            "created_by",
            "created_by_username",
            "items",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "branch_code",
            "vendor_name",
            "status",
            "subtotal",
            "total_amount",
            "payment_status",
            "created_by",
            "created_by_username",
            "created_at",
            "updated_at",
        )

    def validate(self, attrs):
        purchase_number = attrs.get("purchase_number")
        if purchase_number:
            qs = Purchase.objects.filter(purchase_number=purchase_number)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {"purchase_number": "A purchase with this purchase_number already exists."}
                )

        if self.instance is None:
            if not attrs.get("branch"):
                default_wh = get_default_warehouse()
                if default_wh is None:
                    raise serializers.ValidationError({"branch": "No default warehouse configured."})
                attrs["branch"] = default_wh
            if not attrs.get("items"):
                raise serializers.ValidationError({"items": "At least one purchase item is required."})
        elif self.instance.status != Purchase.Status.DRAFT:
            raise serializers.ValidationError("Only DRAFT purchases can be modified.")

        return attrs

    def _compute_payment_status(self, total: Decimal, paid: Decimal) -> str:
        if paid >= total and total > Decimal("0.00"):
            return Purchase.PaymentStatus.PAID
        if paid > Decimal("0.00"):
            return Purchase.PaymentStatus.PARTIAL
        return Purchase.PaymentStatus.UNPAID

    @transaction.atomic
    def create(self, validated_data):
        items_data = validated_data.pop("items")
        if not validated_data.get("purchase_number"):
            validated_data.pop("purchase_number", None)

        discount = _q(validated_data.get("discount_amount", Decimal("0.00")))
        tax = _q(validated_data.get("tax_amount", Decimal("0.00")))
        paid = _q(validated_data.get("paid_amount", Decimal("0.00")))

        subtotal = Decimal("0.00")
        prepared_items = []
        for item in items_data:
            line_total = _q(Decimal(item["unit_cost"]) * int(item["quantity"]))
            subtotal += line_total
            prepared_items.append(
                {
                    "variant": item["variant"],
                    "quantity": int(item["quantity"]),
                    "unit_cost": _q(item["unit_cost"]),
                    "line_total": line_total,
                }
            )

        subtotal = _q(subtotal)
        total = _q(max(Decimal("0.00"), subtotal - discount + tax))
        payment_status = self._compute_payment_status(total, paid)

        request = self.context.get("request")
        created_by = request.user if request and request.user.is_authenticated else None

        purchase = Purchase.objects.create(
            subtotal=subtotal,
            total_amount=total,
            payment_status=payment_status,
            created_by=created_by,
            **validated_data,
        )
        PurchaseItem.objects.bulk_create(
            [PurchaseItem(purchase=purchase, **item) for item in prepared_items]
        )
        return purchase

    @transaction.atomic
    def update(self, instance, validated_data):
        items_data = validated_data.pop("items", None)
        if not validated_data.get("purchase_number"):
            validated_data.pop("purchase_number", None)

        for field, value in validated_data.items():
            setattr(instance, field, value)

        if items_data is not None:
            if not items_data:
                raise serializers.ValidationError({"items": "At least one purchase item is required."})
            instance.items.all().delete()
            subtotal = Decimal("0.00")
            new_items = []
            for item in items_data:
                line_total = _q(Decimal(item["unit_cost"]) * int(item["quantity"]))
                subtotal += line_total
                new_items.append(
                    PurchaseItem(
                        purchase=instance,
                        variant=item["variant"],
                        quantity=int(item["quantity"]),
                        unit_cost=_q(item["unit_cost"]),
                        line_total=line_total,
                    )
                )
            PurchaseItem.objects.bulk_create(new_items)
            instance.subtotal = _q(subtotal)

        instance.total_amount = _q(
            max(Decimal("0.00"), instance.subtotal - instance.discount_amount + instance.tax_amount)
        )
        instance.payment_status = self._compute_payment_status(
            instance.total_amount, instance.paid_amount
        )
        instance.save()
        return instance


# ---------------------------------------------------------------------------
# Field Orders (B2B Sales Rep Orders & Central PC Queue)
# ---------------------------------------------------------------------------


class FieldOrderItemSerializer(serializers.ModelSerializer):
    sku = serializers.CharField(source="variant.sku", read_only=True)
    product_name = serializers.CharField(source="variant.product.name", read_only=True)
    size = serializers.CharField(source="variant.size", read_only=True)
    color = serializers.CharField(source="variant.color", read_only=True)
    pack_size = serializers.CharField(source="variant.pack_size", read_only=True)

    class Meta:
        model = FieldOrderItem
        fields = (
            "id",
            "variant",
            "sku",
            "product_name",
            "size",
            "color",
            "pack_size",
            "scanned_barcode",
            "quantity",
            "trade_price",
            "mrp",
            "line_total",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class FieldOrderSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    customer_phone = serializers.CharField(source="customer.phone", read_only=True)
    customer_barcode_prefix = serializers.CharField(
        source="customer.barcode_prefix",
        read_only=True,
    )
    outlet_name = serializers.CharField(source="outlet.name", read_only=True, default=None)
    outlet_code = serializers.CharField(source="outlet.outlet_code", read_only=True, default=None)
    outlet_address = serializers.CharField(source="outlet.address", read_only=True, default=None)
    order_taker_name = serializers.SerializerMethodField()
    chalan_numbers = serializers.SerializerMethodField()
    items = FieldOrderItemSerializer(many=True, read_only=True)

    class Meta:
        model = FieldOrder
        fields = (
            "id",
            "order_number",
            "customer",
            "customer_name",
            "customer_phone",
            "customer_barcode_prefix",
            "outlet",
            "outlet_name",
            "outlet_code",
            "outlet_address",
            "order_taker",
            "order_taker_name",
            "po_number",
            "status",
            "is_dismissed_from_display",
            "notes",
            "total_estimated_amount",
            "chalan_numbers",
            "items",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_order_taker_name(self, obj) -> str | None:
        return _staff_display_name(obj.order_taker)

    def get_chalan_numbers(self, obj) -> list[str]:
        return [
            s.chalan_number or s.invoice_number
            for s in obj.chalans.all()
            if s.chalan_number or s.invoice_number
        ]


class FieldOrderItemInputSerializer(serializers.Serializer):
    variant = serializers.PrimaryKeyRelatedField(queryset=ProductVariant.objects.all())
    scanned_barcode = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")
    quantity = serializers.IntegerField(min_value=1)
    trade_price = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
    )
    mrp = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
    )


class FieldOrderCreateSerializer(serializers.Serializer):
    customer = serializers.PrimaryKeyRelatedField(queryset=Customer.objects.all())
    outlet = serializers.PrimaryKeyRelatedField(
        queryset=CustomerOutlet.objects.all(),
        required=False,
        allow_null=True,
    )
    order_taker = serializers.PrimaryKeyRelatedField(
        queryset=StaffProfile.objects.all(),
        required=False,
        allow_null=True,
    )
    po_number = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    items = FieldOrderItemInputSerializer(many=True)

    def validate_items(self, value):
        if not value:
            raise serializers.ValidationError("At least one order item is required.")
        return value


# ---------------------------------------------------------------------------
# Sales & Offline Sync
# ---------------------------------------------------------------------------


class SaleItemSerializer(serializers.ModelSerializer):
    sku = serializers.CharField(source="variant.sku", read_only=True)
    barcode = serializers.CharField(source="variant.barcode", read_only=True)
    product_name = serializers.CharField(source="variant.product.name", read_only=True)
    size = serializers.CharField(source="variant.size", read_only=True)
    color = serializers.CharField(source="variant.color", read_only=True)
    pack_size = serializers.CharField(source="variant.pack_size", read_only=True)

    class Meta:
        model = SaleItem
        fields = (
            "id",
            "variant",
            "sku",
            "barcode",
            "product_name",
            "size",
            "color",
            "pack_size",
            "quantity",
            "unit_price",
            "discount_amount",
            "vat_amount",
            "line_total",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class SalePaymentSerializer(serializers.ModelSerializer):
    class Meta:
        model = SalePayment
        fields = ("id", "method", "amount", "reference_no", "created_at", "updated_at")
        read_only_fields = fields


class SaleSerializer(serializers.ModelSerializer):
    branch_code = serializers.CharField(source="branch.code", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    customer_name = serializers.CharField(source="customer.name", read_only=True, default=None)
    customer_phone = serializers.CharField(source="customer.phone", read_only=True, default=None)
    outlet_name = serializers.CharField(source="outlet.name", read_only=True, default=None)
    outlet_code = serializers.CharField(source="outlet.outlet_code", read_only=True, default=None)
    cashier_username = serializers.CharField(
        source="cashier.user.username",
        read_only=True,
        default=None,
    )
    field_order_number = serializers.CharField(
        source="field_order.order_number",
        read_only=True,
        default=None,
    )
    order_taker_name = serializers.SerializerMethodField()
    packer_name = serializers.SerializerMethodField()
    delivery_staff_name = serializers.SerializerMethodField()
    top_sheet_number = serializers.SerializerMethodField()
    items = SaleItemSerializer(many=True, read_only=True)
    payments = SalePaymentSerializer(many=True, read_only=True)

    class Meta:
        model = Sale
        fields = (
            "id",
            "client_sale_uuid",
            "invoice_number",
            "chalan_number",
            "branch",
            "branch_code",
            "branch_name",
            "shift",
            "customer",
            "customer_name",
            "customer_phone",
            "outlet",
            "outlet_name",
            "outlet_code",
            "cashier",
            "cashier_username",
            "field_order",
            "field_order_number",
            "po_number",
            "order_taker",
            "order_taker_name",
            "packer",
            "packer_name",
            "delivery_staff",
            "delivery_staff_name",
            "sale_type",
            "subtotal",
            "discount_amount",
            "vat_amount",
            "total_amount",
            "paid_amount",
            "due_amount",
            "change_amount",
            "status",
            "delivery_status",
            "delivery_address",
            "delivered_by",
            "vehicle_no",
            "grn_number",
            "grn_received_date",
            "grn_received_amount",
            "grn_discrepancy_amount",
            "grn_status",
            "grn_notes",
            "bill_submission_status",
            "bill_submitted_date",
            "top_sheet_number",
            "is_offline_synced",
            "has_stock_discrepancy",
            "sold_at",
            "notes",
            "items",
            "payments",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_order_taker_name(self, obj) -> str | None:
        return _staff_display_name(obj.order_taker)

    def get_packer_name(self, obj) -> str | None:
        return _staff_display_name(obj.packer)

    def get_delivery_staff_name(self, obj) -> str | None:
        return _staff_display_name(obj.delivery_staff)

    def get_top_sheet_number(self, obj) -> str | None:
        items = list(obj.top_sheet_items.all())
        active = [i for i in items if i.status == TopSheetItem.Status.SUBMITTED]
        if active:
            return active[-1].top_sheet.top_sheet_number
        if items:
            return items[-1].top_sheet.top_sheet_number
        return None


class SaleItemInputSerializer(serializers.Serializer):
    variant = serializers.PrimaryKeyRelatedField(queryset=ProductVariant.objects.all())
    quantity = serializers.IntegerField(min_value=1)
    unit_price = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
    )
    discount_amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        default=Decimal("0.00"),
    )
    vat_amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
    )


class SalePaymentInputSerializer(serializers.Serializer):
    method = serializers.ChoiceField(choices=SalePayment.Method.choices)
    amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )
    reference_no = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")


class SaleCreateSerializer(serializers.Serializer):
    client_sale_uuid = serializers.UUIDField(required=False, allow_null=True)
    branch = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.all(),
        required=False,
        allow_null=True,
    )
    shift = serializers.PrimaryKeyRelatedField(
        queryset=CashRegisterShift.objects.all(),
        required=False,
        allow_null=True,
    )
    customer = serializers.PrimaryKeyRelatedField(
        queryset=Customer.objects.all(),
        required=False,
        allow_null=True,
    )
    outlet = serializers.PrimaryKeyRelatedField(
        queryset=CustomerOutlet.objects.all(),
        required=False,
        allow_null=True,
    )
    field_order = serializers.PrimaryKeyRelatedField(
        queryset=FieldOrder.objects.all(),
        required=False,
        allow_null=True,
    )
    po_number = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")
    order_taker = serializers.PrimaryKeyRelatedField(
        queryset=StaffProfile.objects.all(),
        required=False,
        allow_null=True,
    )
    packer = serializers.PrimaryKeyRelatedField(
        queryset=StaffProfile.objects.all(),
        required=False,
        allow_null=True,
    )
    delivery_staff = serializers.PrimaryKeyRelatedField(
        queryset=StaffProfile.objects.all(),
        required=False,
        allow_null=True,
    )
    sale_type = serializers.ChoiceField(
        choices=Sale.SaleType.choices,
        default=Sale.SaleType.RETAIL,
    )
    discount_amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        default=Decimal("0.00"),
    )
    status = serializers.ChoiceField(
        choices=[Sale.Status.COMPLETED, Sale.Status.HOLD],
        default=Sale.Status.COMPLETED,
    )
    delivery_status = serializers.ChoiceField(
        choices=Sale.DeliveryStatus.choices,
        required=False,
    )
    delivery_address = serializers.CharField(required=False, allow_blank=True, default="")
    delivered_by = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")
    vehicle_no = serializers.CharField(max_length=50, required=False, allow_blank=True, default="")
    is_offline_synced = serializers.BooleanField(default=False)
    sold_at = serializers.DateTimeField(required=False)
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    items = SaleItemInputSerializer(many=True)
    payments = SalePaymentInputSerializer(many=True, required=False, default=list)

    def validate_items(self, value):
        if not value:
            raise serializers.ValidationError("At least one sale item is required.")
        return value


class SaleDeliveryUpdateSerializer(serializers.Serializer):
    delivery_status = serializers.ChoiceField(
        choices=Sale.DeliveryStatus.choices,
        required=False,
    )
    delivered_by = serializers.CharField(max_length=120, required=False, allow_blank=True)
    vehicle_no = serializers.CharField(max_length=50, required=False, allow_blank=True)
    delivery_address = serializers.CharField(required=False, allow_blank=True)


class SaleBatchSyncSerializer(serializers.Serializer):
    sales = SaleCreateSerializer(many=True)

    def validate_sales(self, value):
        if not value:
            raise serializers.ValidationError("Provide at least one sale to sync.")
        return value


class SaleBatchSyncErrorSerializer(serializers.Serializer):
    index = serializers.IntegerField()
    client_sale_uuid = serializers.UUIDField(allow_null=True)
    detail = serializers.CharField()


class SaleBatchSyncResponseSerializer(serializers.Serializer):
    synced_count = serializers.IntegerField()
    discrepancy_count = serializers.IntegerField()
    synced = SaleSerializer(many=True)
    errors = SaleBatchSyncErrorSerializer(many=True)


class SaleVoidSerializer(serializers.Serializer):
    reason = serializers.CharField(required=False, allow_blank=True, default="")


# ---------------------------------------------------------------------------
# Sale Returns
# ---------------------------------------------------------------------------


class SaleReturnItemSerializer(serializers.ModelSerializer):
    sku = serializers.CharField(source="variant.sku", read_only=True)
    product_name = serializers.CharField(source="variant.product.name", read_only=True)
    size = serializers.CharField(source="variant.size", read_only=True)
    color = serializers.CharField(source="variant.color", read_only=True)
    pack_size = serializers.CharField(source="variant.pack_size", read_only=True)

    class Meta:
        model = SaleReturnItem
        fields = (
            "id",
            "variant",
            "sku",
            "product_name",
            "size",
            "color",
            "pack_size",
            "quantity",
            "approved_restock_qty",
            "damaged_qty",
            "refund_amount",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class SaleReturnSerializer(serializers.ModelSerializer):
    original_invoice_number = serializers.CharField(
        source="original_sale.invoice_number",
        read_only=True,
    )
    original_chalan_number = serializers.CharField(
        source="original_sale.chalan_number",
        read_only=True,
        default=None,
    )
    customer_name = serializers.CharField(
        source="original_sale.customer.name",
        read_only=True,
        default=None,
    )
    outlet_name = serializers.CharField(
        source="original_sale.outlet.name",
        read_only=True,
        default=None,
    )
    branch_code = serializers.CharField(source="branch.code", read_only=True)
    processed_by_username = serializers.CharField(
        source="processed_by.user.username",
        read_only=True,
        default=None,
    )
    inspected_by_username = serializers.CharField(
        source="inspected_by.username",
        read_only=True,
        default=None,
    )
    items = SaleReturnItemSerializer(many=True, read_only=True)

    class Meta:
        model = SaleReturn
        fields = (
            "id",
            "return_number",
            "original_sale",
            "original_invoice_number",
            "original_chalan_number",
            "customer_name",
            "outlet_name",
            "branch",
            "branch_code",
            "processed_by",
            "processed_by_username",
            "return_type",
            "total_refund_amount",
            "reason",
            "inspection_status",
            "inspected_by",
            "inspected_by_username",
            "inspected_at",
            "inspection_notes",
            "items",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class SaleReturnInspectItemInputSerializer(serializers.Serializer):
    item_id = serializers.UUIDField()
    approved_restock_qty = serializers.IntegerField(min_value=0)
    damaged_qty = serializers.IntegerField(min_value=0, default=0)


class SaleReturnConfirmRestockSerializer(serializers.Serializer):
    items = SaleReturnInspectItemInputSerializer(many=True, required=False, default=list)
    inspection_notes = serializers.CharField(required=False, allow_blank=True, default="")


class SaleReturnRejectSerializer(serializers.Serializer):
    inspection_notes = serializers.CharField(required=False, allow_blank=True, default="")


class SaleReturnItemInputSerializer(serializers.Serializer):
    variant = serializers.PrimaryKeyRelatedField(queryset=ProductVariant.objects.all())
    quantity = serializers.IntegerField(min_value=1)
    refund_amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
    )


class SaleReturnCreateSerializer(serializers.Serializer):
    original_sale = serializers.PrimaryKeyRelatedField(queryset=Sale.objects.all())
    return_type = serializers.ChoiceField(
        choices=SaleReturn.ReturnType.choices,
        default=SaleReturn.ReturnType.REFUND,
    )
    reason = serializers.CharField(required=False, allow_blank=True, default="")
    items = SaleReturnItemInputSerializer(many=True)

    def validate_items(self, value):
        if not value:
            raise serializers.ValidationError("At least one return item is required.")
        return value


# ---------------------------------------------------------------------------
# B2B Customer Payment Collection
# ---------------------------------------------------------------------------


class CustomerPaymentSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    customer_phone = serializers.CharField(source="customer.phone", read_only=True)
    sale_invoice_number = serializers.CharField(
        source="sale.invoice_number",
        read_only=True,
        default=None,
    )
    received_by_username = serializers.CharField(
        source="received_by.username",
        read_only=True,
        default=None,
    )

    class Meta:
        model = CustomerPayment
        fields = (
            "id",
            "receipt_number",
            "customer",
            "customer_name",
            "customer_phone",
            "sale",
            "sale_invoice_number",
            "amount",
            "method",
            "reference_no",
            "payment_date",
            "notes",
            "received_by",
            "received_by_username",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class CustomerPaymentCreateSerializer(serializers.Serializer):
    customer = serializers.PrimaryKeyRelatedField(queryset=Customer.objects.all())
    sale = serializers.PrimaryKeyRelatedField(
        queryset=Sale.objects.all(),
        required=False,
        allow_null=True,
    )
    amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )
    method = serializers.ChoiceField(
        choices=CustomerPayment.Method.choices,
        default=CustomerPayment.Method.CASH,
    )
    reference_no = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    payment_date = serializers.DateField(required=False)
    notes = serializers.CharField(required=False, allow_blank=True, default="")


# ---------------------------------------------------------------------------
# GRN Reconciliation & Top Sheets
# ---------------------------------------------------------------------------


class GrnReturnedItemInputSerializer(serializers.Serializer):
    sale_item_id = serializers.UUIDField()
    returned_qty = serializers.IntegerField(min_value=1)


class SaleRecordGrnSerializer(serializers.Serializer):
    grn_number = serializers.CharField(max_length=64)
    grn_received_amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
        allow_null=True,
    )
    po_number = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")
    grn_notes = serializers.CharField(required=False, allow_blank=True, default="")
    restock_shortage = serializers.BooleanField(required=False, default=False)
    returned_items = GrnReturnedItemInputSerializer(many=True, required=False, default=list)

    def validate_grn_number(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("GRN number cannot be blank.")
        return cleaned


class MissingGrnSaleSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    chalan_number = serializers.CharField(allow_null=True)
    invoice_number = serializers.CharField()
    po_number = serializers.CharField()
    customer_name = serializers.CharField(allow_null=True)
    outlet_name = serializers.CharField(allow_null=True)
    sold_at = serializers.DateTimeField()
    total_amount = serializers.DecimalField(max_digits=12, decimal_places=2)


class MissingGrnAlertResponseSerializer(serializers.Serializer):
    missing_count = serializers.IntegerField()
    chalans = MissingGrnSaleSerializer(many=True)


class TopSheetItemSerializer(serializers.ModelSerializer):
    chalan_number = serializers.CharField(source="sale.chalan_number", read_only=True)
    invoice_number = serializers.CharField(source="sale.invoice_number", read_only=True)
    outlet_name = serializers.CharField(source="sale.outlet.name", read_only=True, default=None)
    po_number = serializers.CharField(source="sale.po_number", read_only=True)
    grn_number = serializers.CharField(source="sale.grn_number", read_only=True)
    grn_status = serializers.CharField(source="sale.grn_status", read_only=True)
    sold_at = serializers.DateTimeField(source="sale.sold_at", read_only=True)
    original_amount = serializers.DecimalField(
        source="sale.total_amount",
        max_digits=12,
        decimal_places=2,
        read_only=True,
    )
    grn_received_amount = serializers.DecimalField(
        source="sale.grn_received_amount",
        max_digits=12,
        decimal_places=2,
        read_only=True,
    )
    payable_amount = serializers.SerializerMethodField()

    class Meta:
        model = TopSheetItem
        fields = (
            "id",
            "sale",
            "chalan_number",
            "invoice_number",
            "outlet_name",
            "po_number",
            "grn_number",
            "grn_status",
            "sold_at",
            "original_amount",
            "grn_received_amount",
            "payable_amount",
            "status",
            "returned_reason",
            "returned_at",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_payable_amount(self, obj) -> str:
        amt = (
            obj.sale.grn_received_amount
            if obj.sale.grn_received_amount is not None
            else obj.sale.total_amount
        )
        return f"{_q(amt):.2f}"


class TopSheetSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    customer_phone = serializers.CharField(source="customer.phone", read_only=True)
    created_by_username = serializers.CharField(
        source="created_by.username",
        read_only=True,
        default=None,
    )
    active_item_count = serializers.SerializerMethodField()
    items = TopSheetItemSerializer(many=True, read_only=True)

    class Meta:
        model = TopSheet
        fields = (
            "id",
            "top_sheet_number",
            "customer",
            "customer_name",
            "customer_phone",
            "submit_date",
            "status",
            "total_chalan_amount",
            "total_grn_amount",
            "active_item_count",
            "notes",
            "created_by",
            "created_by_username",
            "items",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_active_item_count(self, obj) -> int:
        return sum(1 for i in obj.items.all() if i.status == TopSheetItem.Status.SUBMITTED)


class TopSheetCreateSerializer(serializers.Serializer):
    customer = serializers.PrimaryKeyRelatedField(queryset=Customer.objects.all())
    sale_ids = serializers.ListField(
        child=serializers.UUIDField(),
        allow_empty=False,
    )
    submit_date = serializers.DateField(required=False)
    notes = serializers.CharField(required=False, allow_blank=True, default="")


class TopSheetCancelItemSerializer(serializers.Serializer):
    item_id = serializers.UUIDField()
    reason = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")

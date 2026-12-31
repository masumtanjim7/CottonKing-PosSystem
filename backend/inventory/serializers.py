from django.db import transaction
from rest_framework import serializers

from catalog.models import ProductVariant
from core.models import Branch, get_default_warehouse

from .models import BranchStock, StockMovement, StockTransfer, StockTransferItem


class BranchStockSerializer(serializers.ModelSerializer):
    branch_code = serializers.CharField(source="branch.code", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    sku = serializers.CharField(source="variant.sku", read_only=True)
    barcode = serializers.CharField(source="variant.barcode", read_only=True)
    base_barcode = serializers.CharField(source="variant.base_barcode", read_only=True)
    product_name = serializers.CharField(source="variant.product.name", read_only=True)
    size = serializers.CharField(source="variant.size", read_only=True)
    color = serializers.CharField(source="variant.color", read_only=True)
    pack_size = serializers.CharField(source="variant.pack_size", read_only=True)
    cost_price = serializers.DecimalField(
        source="variant.cost_price",
        max_digits=12,
        decimal_places=2,
        read_only=True,
    )
    trade_price = serializers.DecimalField(
        source="variant.trade_price",
        max_digits=12,
        decimal_places=2,
        read_only=True,
    )
    mrp = serializers.DecimalField(
        source="variant.mrp",
        max_digits=12,
        decimal_places=2,
        read_only=True,
    )
    low_stock_threshold = serializers.IntegerField(
        source="variant.low_stock_threshold",
        read_only=True,
    )
    is_low_stock = serializers.SerializerMethodField()

    class Meta:
        model = BranchStock
        fields = (
            "id",
            "branch",
            "branch_code",
            "branch_name",
            "variant",
            "sku",
            "barcode",
            "base_barcode",
            "product_name",
            "size",
            "color",
            "pack_size",
            "cost_price",
            "trade_price",
            "mrp",
            "quantity",
            "low_stock_threshold",
            "is_low_stock",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_is_low_stock(self, obj) -> bool:
        return obj.quantity <= obj.variant.low_stock_threshold


class StockMovementSerializer(serializers.ModelSerializer):
    branch_code = serializers.CharField(source="branch.code", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    sku = serializers.CharField(source="variant.sku", read_only=True)
    barcode = serializers.CharField(source="variant.barcode", read_only=True)
    product_name = serializers.CharField(source="variant.product.name", read_only=True)
    created_by_username = serializers.CharField(
        source="created_by.username",
        read_only=True,
        default=None,
    )

    class Meta:
        model = StockMovement
        fields = (
            "id",
            "branch",
            "branch_code",
            "branch_name",
            "variant",
            "sku",
            "barcode",
            "product_name",
            "movement_type",
            "quantity_change",
            "balance_after",
            "reference_id",
            "notes",
            "created_by",
            "created_by_username",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class StockAdjustmentSerializer(serializers.Serializer):
    branch = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.all(),
        required=False,
        allow_null=True,
    )
    variant = serializers.PrimaryKeyRelatedField(queryset=ProductVariant.objects.all())
    quantity_change = serializers.IntegerField(
        help_text="Positive integer to add stock, negative integer to deduct stock.",
    )
    movement_type = serializers.ChoiceField(
        choices=StockMovement.MovementType.choices,
        default=StockMovement.MovementType.ADJUSTMENT,
    )
    reference_id = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    notes = serializers.CharField(required=False, allow_blank=True, default="")

    def validate_quantity_change(self, value: int) -> int:
        if value == 0:
            raise serializers.ValidationError("quantity_change must be non-zero.")
        return value

    def validate(self, attrs):
        if not attrs.get("branch"):
            default_wh = get_default_warehouse()
            if default_wh is None:
                raise serializers.ValidationError({"branch": "No default warehouse configured."})
            attrs["branch"] = default_wh
        return attrs


class StockTransferItemSerializer(serializers.ModelSerializer):
    sku = serializers.CharField(source="variant.sku", read_only=True)
    barcode = serializers.CharField(source="variant.barcode", read_only=True)
    product_name = serializers.CharField(source="variant.product.name", read_only=True)

    class Meta:
        model = StockTransferItem
        fields = (
            "id",
            "variant",
            "sku",
            "barcode",
            "product_name",
            "quantity",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "sku", "barcode", "product_name", "created_at", "updated_at")


class StockTransferSerializer(serializers.ModelSerializer):
    transfer_number = serializers.CharField(max_length=50, required=False, allow_blank=True)
    from_branch_code = serializers.CharField(source="from_branch.code", read_only=True)
    from_branch_name = serializers.CharField(source="from_branch.name", read_only=True)
    to_branch_code = serializers.CharField(source="to_branch.code", read_only=True)
    to_branch_name = serializers.CharField(source="to_branch.name", read_only=True)
    created_by_username = serializers.CharField(
        source="created_by.username",
        read_only=True,
        default=None,
    )
    received_by_username = serializers.CharField(
        source="received_by.username",
        read_only=True,
        default=None,
    )
    items = StockTransferItemSerializer(many=True)

    class Meta:
        model = StockTransfer
        fields = (
            "id",
            "transfer_number",
            "from_branch",
            "from_branch_code",
            "from_branch_name",
            "to_branch",
            "to_branch_code",
            "to_branch_name",
            "status",
            "notes",
            "created_by",
            "created_by_username",
            "received_by",
            "received_by_username",
            "items",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "from_branch_code",
            "from_branch_name",
            "to_branch_code",
            "to_branch_name",
            "status",
            "created_by",
            "created_by_username",
            "received_by",
            "received_by_username",
            "created_at",
            "updated_at",
        )

    def validate(self, attrs):
        from_branch = attrs.get("from_branch") or (self.instance.from_branch if self.instance else None)
        to_branch = attrs.get("to_branch") or (self.instance.to_branch if self.instance else None)
        if from_branch and to_branch and from_branch.id == to_branch.id:
            raise serializers.ValidationError("Source and destination branches must be different.")

        transfer_number = attrs.get("transfer_number")
        if transfer_number:
            qs = StockTransfer.objects.filter(transfer_number=transfer_number)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {"transfer_number": "A transfer with this transfer_number already exists."}
                )

        if self.instance is None:
            items = attrs.get("items")
            if not items:
                raise serializers.ValidationError({"items": "At least one transfer item is required."})
        elif self.instance.status != StockTransfer.Status.PENDING:
            raise serializers.ValidationError("Only PENDING transfers can be modified.")

        return attrs

    @transaction.atomic
    def create(self, validated_data):
        items_data = validated_data.pop("items")
        if not validated_data.get("transfer_number"):
            validated_data.pop("transfer_number", None)

        request = self.context.get("request")
        created_by = request.user if request and request.user.is_authenticated else None

        transfer = StockTransfer.objects.create(created_by=created_by, **validated_data)
        StockTransferItem.objects.bulk_create(
            [
                StockTransferItem(
                    transfer=transfer,
                    variant=item["variant"],
                    quantity=item["quantity"],
                )
                for item in items_data
            ]
        )
        return transfer

    @transaction.atomic
    def update(self, instance, validated_data):
        items_data = validated_data.pop("items", None)
        if not validated_data.get("transfer_number"):
            validated_data.pop("transfer_number", None)

        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()

        if items_data is not None:
            if not items_data:
                raise serializers.ValidationError({"items": "At least one transfer item is required."})
            instance.items.all().delete()
            StockTransferItem.objects.bulk_create(
                [
                    StockTransferItem(
                        transfer=instance,
                        variant=item["variant"],
                        quantity=item["quantity"],
                    )
                    for item in items_data
                ]
            )
        return instance

from decimal import Decimal

from django.utils.text import slugify
from rest_framework import serializers

from .models import Category, Product, ProductVariant, UnitOfMeasure, VariantBarcode


class CategorySerializer(serializers.ModelSerializer):
    parent_name = serializers.CharField(source="parent.name", read_only=True)
    slug = serializers.SlugField(max_length=160, required=False, allow_blank=True)

    class Meta:
        model = Category
        fields = (
            "id",
            "name",
            "slug",
            "parent",
            "parent_name",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "parent_name", "created_at", "updated_at")

    def validate(self, attrs):
        name = attrs.get("name") or (self.instance.name if self.instance else "")
        slug = attrs.get("slug")
        if not slug and not self.instance:
            slug = slugify(name)
            attrs["slug"] = slug
        if slug:
            qs = Category.objects.filter(slug=slug)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"slug": "Category with this slug already exists."})
        return attrs


class UnitOfMeasureSerializer(serializers.ModelSerializer):
    class Meta:
        model = UnitOfMeasure
        fields = (
            "id",
            "name",
            "short_code",
            "base_multiplier",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")


class VariantBarcodeSerializer(serializers.ModelSerializer):
    variant_sku = serializers.CharField(source="variant.sku", read_only=True)
    product_name = serializers.CharField(source="variant.product.name", read_only=True)
    customer_name = serializers.CharField(source="customer.name", read_only=True, default=None)
    customer_barcode_prefix = serializers.CharField(
        source="customer.barcode_prefix",
        read_only=True,
        default=None,
    )

    class Meta:
        model = VariantBarcode
        fields = (
            "id",
            "variant",
            "variant_sku",
            "product_name",
            "barcode",
            "customer",
            "customer_name",
            "customer_barcode_prefix",
            "client_item_name",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "variant_sku",
            "product_name",
            "customer_name",
            "customer_barcode_prefix",
            "created_at",
            "updated_at",
        )

    def validate_barcode(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Barcode cannot be blank.")
        return cleaned


class ProductVariantSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)
    product_brand = serializers.CharField(source="product.brand", read_only=True)
    category_name = serializers.CharField(source="product.category.name", read_only=True)
    uom_short_code = serializers.CharField(source="product.uom.short_code", read_only=True)
    vat_rate = serializers.DecimalField(
        source="product.vat_rate",
        max_digits=5,
        decimal_places=2,
        read_only=True,
    )
    retail_price = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        required=False,
        default=Decimal("0.00"),
    )
    barcodes = VariantBarcodeSerializer(many=True, read_only=True)

    class Meta:
        model = ProductVariant
        fields = (
            "id",
            "product",
            "product_name",
            "product_brand",
            "category_name",
            "uom_short_code",
            "vat_rate",
            "sku",
            "barcode",
            "base_barcode",
            "size",
            "color",
            "pack_size",
            "cost_price",
            "retail_price",
            "wholesale_price",
            "trade_price",
            "mrp",
            "low_stock_threshold",
            "is_active",
            "barcodes",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "product_name",
            "product_brand",
            "category_name",
            "uom_short_code",
            "vat_rate",
            "barcodes",
            "created_at",
            "updated_at",
        )

    def validate_barcode(self, value: str | None) -> str | None:
        if value == "":
            return None
        return value.strip() if isinstance(value, str) else value

    def validate_base_barcode(self, value: str) -> str:
        return value.strip()


class MatchedCustomerSummarySerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    barcode_prefix = serializers.CharField()


class BarcodeLookupResponseSerializer(ProductVariantSerializer):
    warehouse_stock = serializers.IntegerField(read_only=True)
    matched_barcode = serializers.CharField(read_only=True)
    matched_via = serializers.CharField(read_only=True)
    matched_customer = MatchedCustomerSummarySerializer(allow_null=True, read_only=True)
    matched_client_item_name = serializers.CharField(read_only=True)

    class Meta(ProductVariantSerializer.Meta):
        fields = ProductVariantSerializer.Meta.fields + (
            "warehouse_stock",
            "matched_barcode",
            "matched_via",
            "matched_customer",
            "matched_client_item_name",
        )


class GenerateClientBarcodesRequestSerializer(serializers.Serializer):
    customer_ids = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
        allow_empty=True,
        help_text="Optional list of customer UUIDs. Defaults to all active customers with a barcode_prefix.",
    )


class GenerateClientBarcodesResponseSerializer(serializers.Serializer):
    variant_id = serializers.UUIDField()
    base_barcode = serializers.CharField()
    created_count = serializers.IntegerField()
    skipped_count = serializers.IntegerField()
    created = VariantBarcodeSerializer(many=True)
    skipped = serializers.ListField(child=serializers.DictField())


class ProductSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)
    uom_short_code = serializers.CharField(source="uom.short_code", read_only=True)
    variants = ProductVariantSerializer(many=True, read_only=True)

    class Meta:
        model = Product
        fields = (
            "id",
            "name",
            "category",
            "category_name",
            "brand",
            "uom",
            "uom_short_code",
            "description",
            "vat_rate",
            "is_active",
            "variants",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "category_name",
            "uom_short_code",
            "variants",
            "created_at",
            "updated_at",
        )

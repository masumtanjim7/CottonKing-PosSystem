from django.utils.text import slugify
from rest_framework import serializers

from .models import Category, Product, ProductVariant, UnitOfMeasure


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
            "size",
            "color",
            "pack_size",
            "cost_price",
            "retail_price",
            "wholesale_price",
            "low_stock_threshold",
            "is_active",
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
            "created_at",
            "updated_at",
        )

    def validate_barcode(self, value: str | None) -> str | None:
        if value == "":
            return None
        return value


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

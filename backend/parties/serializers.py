from rest_framework import serializers

from .models import Customer, CustomerGroup, CustomerOutlet, Vendor, VendorGroup


class CustomerGroupSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerGroup
        fields = (
            "id",
            "name",
            "default_discount_percent",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")


class CustomerOutletSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source="customer.name", read_only=True)

    class Meta:
        model = CustomerOutlet
        fields = (
            "id",
            "customer",
            "customer_name",
            "name",
            "outlet_code",
            "contact_person",
            "phone",
            "address",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "customer_name", "created_at", "updated_at")


class CustomerSerializer(serializers.ModelSerializer):
    group_name = serializers.CharField(source="group.name", read_only=True, default=None)
    group_discount_percent = serializers.DecimalField(
        source="group.default_discount_percent",
        max_digits=5,
        decimal_places=2,
        read_only=True,
        default=None,
    )
    outlets = CustomerOutletSerializer(many=True, read_only=True)

    class Meta:
        model = Customer
        fields = (
            "id",
            "name",
            "phone",
            "email",
            "address",
            "barcode_prefix",
            "group",
            "group_name",
            "group_discount_percent",
            "loyalty_points",
            "credit_balance",
            "is_active",
            "outlets",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "group_name",
            "group_discount_percent",
            "outlets",
            "created_at",
            "updated_at",
        )


class VendorGroupSerializer(serializers.ModelSerializer):
    class Meta:
        model = VendorGroup
        fields = (
            "id",
            "name",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")


class VendorSerializer(serializers.ModelSerializer):
    group_name = serializers.CharField(source="group.name", read_only=True, default=None)

    class Meta:
        model = Vendor
        fields = (
            "id",
            "name",
            "company_name",
            "phone",
            "email",
            "address",
            "group",
            "group_name",
            "payable_balance",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "group_name", "created_at", "updated_at")

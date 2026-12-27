from drf_spectacular.utils import extend_schema
from rest_framework import viewsets
from rest_framework.permissions import IsAuthenticated

from core.permissions import IsManagerOrAdmin, IsManagerOrAdminOrReadOnly

from .models import Customer, CustomerGroup, CustomerOutlet, Vendor, VendorGroup
from .serializers import (
    CustomerGroupSerializer,
    CustomerOutletSerializer,
    CustomerSerializer,
    VendorGroupSerializer,
    VendorSerializer,
)


@extend_schema(tags=["Parties"])
class CustomerGroupViewSet(viewsets.ModelViewSet):
    queryset = CustomerGroup.objects.all()
    serializer_class = CustomerGroupSerializer
    permission_classes = [IsManagerOrAdminOrReadOnly]
    filterset_fields = ["is_active"]
    search_fields = ["name"]
    ordering_fields = ["name", "default_discount_percent", "created_at"]


@extend_schema(tags=["Parties"])
class CustomerViewSet(viewsets.ModelViewSet):
    queryset = Customer.objects.select_related("group").prefetch_related("outlets").all()
    serializer_class = CustomerSerializer
    filterset_fields = ["phone", "group", "is_active"]
    search_fields = ["name", "phone", "email", "address"]
    ordering_fields = ["name", "loyalty_points", "credit_balance", "created_at"]

    def get_permissions(self):
        if self.action == "destroy":
            return [IsManagerOrAdmin()]
        return [IsAuthenticated()]


@extend_schema(tags=["Parties"])
class CustomerOutletViewSet(viewsets.ModelViewSet):
    queryset = CustomerOutlet.objects.select_related("customer").all()
    serializer_class = CustomerOutletSerializer
    filterset_fields = ["customer", "is_active"]
    search_fields = ["name", "outlet_code", "contact_person", "phone", "address", "customer__name"]
    ordering_fields = ["customer__name", "name", "created_at"]

    def get_permissions(self):
        if self.action == "destroy":
            return [IsManagerOrAdmin()]
        return [IsAuthenticated()]


@extend_schema(tags=["Parties"])
class VendorGroupViewSet(viewsets.ModelViewSet):
    queryset = VendorGroup.objects.all()
    serializer_class = VendorGroupSerializer
    permission_classes = [IsManagerOrAdminOrReadOnly]
    filterset_fields = ["is_active"]
    search_fields = ["name"]
    ordering_fields = ["name", "created_at"]


@extend_schema(tags=["Parties"])
class VendorViewSet(viewsets.ModelViewSet):
    queryset = Vendor.objects.select_related("group").all()
    serializer_class = VendorSerializer
    permission_classes = [IsManagerOrAdminOrReadOnly]
    filterset_fields = ["group", "is_active", "phone"]
    search_fields = ["name", "company_name", "phone", "email", "address"]
    ordering_fields = ["name", "company_name", "payable_balance", "created_at"]

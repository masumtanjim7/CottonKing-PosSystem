from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from core.models import StaffProfile

from .models import CustomerGroup, VendorGroup

User = get_user_model()


class PartiesAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_superuser(
            username="parties_admin", email="padmin@ck.com", password="password123"
        )
        self.cashier = User.objects.create_user(
            username="parties_cashier", password="password123"
        )
        self.cashier.staff_profile.role = StaffProfile.Role.CASHIER
        self.cashier.staff_profile.save()

        self.vip_group = CustomerGroup.objects.create(
            name="VIP", default_discount_percent="10.00"
        )
        self.vendor_group = VendorGroup.objects.create(name="Textile Mills")

    def test_cashier_can_create_customer_but_not_vendor(self):
        self.client.force_authenticate(user=self.cashier)

        cust_resp = self.client.post(
            "/api/v1/parties/customers/",
            {
                "name": "Tanvir Hasan",
                "phone": "+8801711000001",
                "group": str(self.vip_group.id),
            },
            format="json",
        )
        self.assertEqual(cust_resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(cust_resp.data["group_name"], "VIP")

        vendor_denied = self.client.post(
            "/api/v1/parties/vendors/",
            {
                "name": "Karim Textile",
                "phone": "+8801811000001",
                "group": str(self.vendor_group.id),
            },
            format="json",
        )
        self.assertEqual(vendor_denied.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_can_manage_vendors_and_groups(self):
        self.client.force_authenticate(user=self.admin)

        vendor_resp = self.client.post(
            "/api/v1/parties/vendors/",
            {
                "name": "Karim Textile",
                "company_name": "Karim Spinning Ltd.",
                "phone": "+8801811000001",
                "group": str(self.vendor_group.id),
            },
            format="json",
        )
        self.assertEqual(vendor_resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(vendor_resp.data["group_name"], "Textile Mills")

    def test_customer_outlets_crud_and_nesting(self):
        self.client.force_authenticate(user=self.admin)
        cust = self.client.post(
            "/api/v1/parties/customers/",
            {"name": "Shwapno", "phone": "+8801711999888", "group": str(self.vip_group.id)},
            format="json",
        ).data

        outlet_resp = self.client.post(
            "/api/v1/parties/customer-outlets/",
            {
                "customer": cust["id"],
                "name": "Shwapno Mirpur 10",
                "outlet_code": "SHW-MRP10",
                "contact_person": "Kamrul",
                "phone": "+8801711999889",
                "address": "Mirpur 10, Dhaka",
            },
            format="json",
        )
        self.assertEqual(outlet_resp.status_code, status.HTTP_201_CREATED)

        # Nested inside CustomerSerializer
        cust_detail = self.client.get(f"/api/v1/parties/customers/{cust['id']}/")
        self.assertEqual(cust_detail.status_code, status.HTTP_200_OK)
        self.assertEqual(len(cust_detail.data["outlets"]), 1)
        self.assertEqual(cust_detail.data["outlets"][0]["name"], "Shwapno Mirpur 10")

        # Filterable by customer
        filtered = self.client.get(f"/api/v1/parties/customer-outlets/?customer={cust['id']}")
        self.assertEqual(filtered.status_code, status.HTTP_200_OK)
        self.assertEqual(filtered.data["count"], 1)

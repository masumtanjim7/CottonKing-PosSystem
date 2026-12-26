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

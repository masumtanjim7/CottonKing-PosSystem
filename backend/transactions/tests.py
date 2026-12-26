import uuid
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from catalog.models import Category, Product, ProductVariant, UnitOfMeasure
from core.models import Branch, StaffProfile
from inventory.models import BranchStock, StockMovement
from parties.models import Customer, Vendor

from .models import CashRegisterShift, Purchase, Sale, SaleReturn

User = get_user_model()


class TransactionsAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_superuser(
            username="tx_admin", email="tx@ck.com", password="password123"
        )
        self.branch = Branch.objects.create(
            name="Banani Flagship",
            code="BR-02",
            branch_type=Branch.BranchType.OUTLET,
        )
        self.admin.staff_profile.branch = self.branch
        self.admin.staff_profile.save()

        self.cashier = User.objects.create_user(
            username="tx_cashier", password="password123"
        )
        self.cashier.staff_profile.role = StaffProfile.Role.CASHIER
        self.cashier.staff_profile.branch = self.branch
        self.cashier.staff_profile.save()

        cat = Category.objects.create(name="T-Shirts", slug="t-shirts")
        uom = UnitOfMeasure.objects.create(name="Piece", short_code="PCS")
        prod = Product.objects.create(
            name="Cotton Polo",
            category=cat,
            uom=uom,
            vat_rate=Decimal("5.00"),
        )
        self.variant = ProductVariant.objects.create(
            product=prod,
            sku="CK-POLO-L-NVY",
            barcode="8945555550001",
            size="L",
            color="Navy",
            cost_price=Decimal("300.00"),
            retail_price=Decimal("500.00"),
            wholesale_price=Decimal("400.00"),
        )
        self.vendor = Vendor.objects.create(
            name="Dhaka Knitwear",
            company_name="Dhaka Knitwear Ltd.",
            phone="+8801712000001",
        )
        self.customer = Customer.objects.create(
            name="Arif Chowdhury",
            phone="+8801712000002",
        )

    def test_purchase_receive_adds_stock_and_updates_vendor_payable(self):
        self.client.force_authenticate(user=self.admin)

        create_resp = self.client.post(
            "/api/v1/transactions/purchases/",
            {
                "branch": str(self.branch.id),
                "vendor": str(self.vendor.id),
                "paid_amount": "2000.00",
                "items": [
                    {
                        "variant": str(self.variant.id),
                        "quantity": 10,
                        "unit_cost": "300.00",
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)
        purchase_id = create_resp.data["id"]
        self.assertEqual(create_resp.data["total_amount"], "3000.00")
        self.assertEqual(create_resp.data["status"], Purchase.Status.DRAFT)

        recv_resp = self.client.post(f"/api/v1/transactions/purchases/{purchase_id}/receive/")
        self.assertEqual(recv_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(recv_resp.data["status"], Purchase.Status.RECEIVED)
        self.assertEqual(recv_resp.data["payment_status"], Purchase.PaymentStatus.PARTIAL)

        stock = BranchStock.objects.get(branch=self.branch, variant=self.variant)
        self.assertEqual(stock.quantity, 10)

        self.vendor.refresh_from_db()
        self.assertEqual(self.vendor.payable_balance, Decimal("1000.00"))

        self.assertTrue(
            StockMovement.objects.filter(
                branch=self.branch,
                variant=self.variant,
                movement_type=StockMovement.MovementType.PURCHASE_IN,
                quantity_change=10,
            ).exists()
        )

    def test_shift_sale_idempotency_return_and_void_flow(self):
        # First receive stock of 10 units
        self.client.force_authenticate(user=self.admin)
        po = self.client.post(
            "/api/v1/transactions/purchases/",
            {
                "branch": str(self.branch.id),
                "vendor": str(self.vendor.id),
                "paid_amount": "3000.00",
                "items": [{"variant": str(self.variant.id), "quantity": 10, "unit_cost": "300.00"}],
            },
            format="json",
        ).data
        self.client.post(f"/api/v1/transactions/purchases/{po['id']}/receive/")

        # Cashier opens shift with 1000 opening cash
        self.client.force_authenticate(user=self.cashier)
        open_resp = self.client.post(
            "/api/v1/transactions/shifts/open/",
            {"opening_cash": "1000.00", "notes": "Morning register"},
            format="json",
        )
        self.assertEqual(open_resp.status_code, status.HTTP_201_CREATED)
        shift_id = open_resp.data["id"]

        # Complete sale of 2 units (subtotal 1000, VAT 5% = 50 -> total 1050; paid 1200 cash -> change 150)
        sale_uuid = str(uuid.uuid4())
        sale_payload = {
            "client_sale_uuid": sale_uuid,
            "branch": str(self.branch.id),
            "shift": shift_id,
            "customer": str(self.customer.id),
            "items": [{"variant": str(self.variant.id), "quantity": 2}],
            "payments": [{"method": "CASH", "amount": "1200.00"}],
        }
        sale_resp = self.client.post("/api/v1/transactions/sales/", sale_payload, format="json")
        self.assertEqual(sale_resp.status_code, status.HTTP_201_CREATED)
        self.assertTrue(sale_resp.data["invoice_number"].startswith("CK-"))
        self.assertEqual(sale_resp.data["subtotal"], "1000.00")
        self.assertEqual(sale_resp.data["vat_amount"], "50.00")
        self.assertEqual(sale_resp.data["total_amount"], "1050.00")
        self.assertEqual(sale_resp.data["change_amount"], "150.00")
        self.assertFalse(sale_resp.data["has_stock_discrepancy"])
        self.assertEqual(
            BranchStock.objects.get(branch=self.branch, variant=self.variant).quantity,
            8,
        )

        # Retry exact same client_sale_uuid -> idempotent, no duplicate sale or double deduction
        retry_resp = self.client.post("/api/v1/transactions/sales/", sale_payload, format="json")
        self.assertEqual(retry_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(retry_resp.data["id"], sale_resp.data["id"])
        self.assertEqual(Sale.objects.count(), 1)
        self.assertEqual(
            BranchStock.objects.get(branch=self.branch, variant=self.variant).quantity,
            8,
        )

        # Close shift: expected = 1000 + (1200 - 150) = 2050; actual 2040 -> discrepancy -10
        close_resp = self.client.post(
            f"/api/v1/transactions/shifts/{shift_id}/close/",
            {"actual_closing_cash": "2040.00"},
            format="json",
        )
        self.assertEqual(close_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(close_resp.data["status"], CashRegisterShift.Status.CLOSED)
        self.assertEqual(close_resp.data["expected_cash"], "2050.00")
        self.assertEqual(close_resp.data["discrepancy"], "-10.00")

        # Return 1 unit -> stock goes 8 -> 9
        ret_resp = self.client.post(
            "/api/v1/transactions/returns/",
            {
                "original_sale": sale_resp.data["id"],
                "return_type": "REFUND",
                "reason": "Size issue",
                "items": [{"variant": str(self.variant.id), "quantity": 1}],
            },
            format="json",
        )
        self.assertEqual(ret_resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(ret_resp.data["total_refund_amount"], "525.00")
        self.assertEqual(
            BranchStock.objects.get(branch=self.branch, variant=self.variant).quantity,
            9,
        )
        self.assertEqual(SaleReturn.objects.count(), 1)

        # Returning 2 more exceeds original sold qty (2) -> 400
        over_ret = self.client.post(
            "/api/v1/transactions/returns/",
            {
                "original_sale": sale_resp.data["id"],
                "return_type": "REFUND",
                "items": [{"variant": str(self.variant.id), "quantity": 2}],
            },
            format="json",
        )
        self.assertEqual(over_ret.status_code, status.HTTP_400_BAD_REQUEST)

    def test_offline_sync_negative_stock_discrepancy_and_void(self):
        self.client.force_authenticate(user=self.admin)

        # Zero stock currently! Online sale should fail with 400
        online_fail = self.client.post(
            "/api/v1/transactions/sales/",
            {
                "branch": str(self.branch.id),
                "items": [{"variant": str(self.variant.id), "quantity": 3}],
                "payments": [{"method": "BKASH", "amount": "1575.00", "reference_no": "TRX99"}],
            },
            format="json",
        )
        self.assertEqual(online_fail.status_code, status.HTTP_400_BAD_REQUEST)

        # Offline batch sync succeeds, records negative stock, sets has_stock_discrepancy=True
        offline_uuid = str(uuid.uuid4())
        sync_resp = self.client.post(
            "/api/v1/transactions/sales/sync/",
            {
                "sales": [
                    {
                        "client_sale_uuid": offline_uuid,
                        "branch": str(self.branch.id),
                        "items": [{"variant": str(self.variant.id), "quantity": 3}],
                        "payments": [{"method": "CASH", "amount": "1575.00"}],
                    }
                ]
            },
            format="json",
        )
        self.assertEqual(sync_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(sync_resp.data["synced_count"], 1)
        self.assertEqual(sync_resp.data["discrepancy_count"], 1)
        synced_sale = sync_resp.data["synced"][0]
        self.assertTrue(synced_sale["is_offline_synced"])
        self.assertTrue(synced_sale["has_stock_discrepancy"])
        self.assertEqual(
            BranchStock.objects.get(branch=self.branch, variant=self.variant).quantity,
            -3,
        )

        # Voiding the sale restores stock back from -3 to 0
        void_resp = self.client.post(
            f"/api/v1/transactions/sales/{synced_sale['id']}/void/",
            {"reason": "Duplicate offline entry"},
            format="json",
        )
        self.assertEqual(void_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(void_resp.data["status"], Sale.Status.VOID)
        self.assertEqual(
            BranchStock.objects.get(branch=self.branch, variant=self.variant).quantity,
            0,
        )

    def test_openapi_schema_includes_parties_and_transactions_paths(self):
        resp = self.client.get("/api/schema/?format=json")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        paths = resp.json()["paths"]
        expected = [
            "/api/v1/parties/customer-groups/",
            "/api/v1/parties/customers/",
            "/api/v1/parties/vendor-groups/",
            "/api/v1/parties/vendors/",
            "/api/v1/transactions/shifts/",
            "/api/v1/transactions/shifts/open/",
            "/api/v1/transactions/shifts/{id}/close/",
            "/api/v1/transactions/purchases/",
            "/api/v1/transactions/purchases/{id}/receive/",
            "/api/v1/transactions/sales/",
            "/api/v1/transactions/sales/sync/",
            "/api/v1/transactions/sales/{id}/void/",
            "/api/v1/transactions/returns/",
        ]
        for path in expected:
            self.assertIn(path, paths)

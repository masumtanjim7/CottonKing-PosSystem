from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from catalog.models import Category, Product, ProductVariant, UnitOfMeasure
from core.models import Branch, StaffProfile

from .models import BranchStock, StockMovement, StockTransfer
from .services import adjust_stock, dispatch_transfer, receive_transfer

User = get_user_model()


class InventoryServiceAndAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_superuser(
            username="inv_admin", email="inv@ck.com", password="password123"
        )
        self.cashier = User.objects.create_user(
            username="inv_cashier", password="password123"
        )
        self.cashier.staff_profile.role = StaffProfile.Role.CASHIER
        self.cashier.staff_profile.save()

        self.warehouse = Branch.objects.create(
            name="Central Warehouse",
            code="WH-01",
            branch_type=Branch.BranchType.WAREHOUSE,
        )
        self.outlet = Branch.objects.create(
            name="Gulshan Outlet",
            code="BR-01",
            branch_type=Branch.BranchType.OUTLET,
        )

        cat = Category.objects.create(name="Vests", slug="vests")
        uom = UnitOfMeasure.objects.create(name="Piece", short_code="PCS")
        prod = Product.objects.create(name="Cotton Vest", category=cat, uom=uom)
        self.variant = ProductVariant.objects.create(
            product=prod,
            sku="CK-VST-M-WHT",
            barcode="8949999990001",
            size="M",
            color="White",
            cost_price=Decimal("120.00"),
            retail_price=Decimal("220.00"),
            low_stock_threshold=10,
        )

    def test_adjust_stock_and_immutability(self):
        m1 = adjust_stock(
            branch=self.warehouse,
            variant=self.variant,
            quantity_change=50,
            movement_type=StockMovement.MovementType.PURCHASE_IN,
            user=self.admin,
            reference_id="PO-1001",
        )
        self.assertEqual(m1.balance_after, 50)
        self.assertEqual(
            BranchStock.objects.get(branch=self.warehouse, variant=self.variant).quantity,
            50,
        )

        # Immutable ledger prevents modification
        m1.notes = "tampered"
        with self.assertRaises(ValidationError):
            m1.save()

        # Insufficient stock raises ValueError and rolls back
        with self.assertRaises(ValueError):
            adjust_stock(
                branch=self.warehouse,
                variant=self.variant,
                quantity_change=-100,
                movement_type=StockMovement.MovementType.SALE_OUT,
                user=self.admin,
            )
        self.assertEqual(
            BranchStock.objects.get(branch=self.warehouse, variant=self.variant).quantity,
            50,
        )

    def test_transfer_lifecycle_via_api(self):
        self.client.force_authenticate(user=self.admin)

        # Seed warehouse stock via adjust API
        adj_resp = self.client.post(
            "/api/v1/inventory/adjust/",
            {
                "branch": str(self.warehouse.id),
                "variant": str(self.variant.id),
                "quantity_change": 30,
                "movement_type": "PURCHASE_IN",
                "reference_id": "PO-2001",
                "notes": "Initial warehouse stock",
            },
            format="json",
        )
        self.assertEqual(adj_resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(adj_resp.data["balance_after"], 30)

        # Create transfer of 25 units from WH-01 to BR-01
        trf_resp = self.client.post(
            "/api/v1/inventory/transfers/",
            {
                "from_branch": str(self.warehouse.id),
                "to_branch": str(self.outlet.id),
                "notes": "Restock Gulshan",
                "items": [{"variant": str(self.variant.id), "quantity": 25}],
            },
            format="json",
        )
        self.assertEqual(trf_resp.status_code, status.HTTP_201_CREATED)
        transfer_id = trf_resp.data["id"]
        self.assertEqual(trf_resp.data["status"], StockTransfer.Status.PENDING)

        # Cannot receive before dispatch
        bad_recv = self.client.post(f"/api/v1/inventory/transfers/{transfer_id}/receive/")
        self.assertEqual(bad_recv.status_code, status.HTTP_400_BAD_REQUEST)

        # Dispatch transfer -> WH-01 goes 30 -> 5 (low stock!)
        disp_resp = self.client.post(f"/api/v1/inventory/transfers/{transfer_id}/dispatch/")
        self.assertEqual(disp_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(disp_resp.data["status"], StockTransfer.Status.IN_TRANSIT)
        self.assertEqual(
            BranchStock.objects.get(branch=self.warehouse, variant=self.variant).quantity,
            5,
        )

        # Low stock filter finds WH-01 (5 <= 10)
        low_resp = self.client.get("/api/v1/inventory/branch-stock/?low_stock=true")
        self.assertEqual(low_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(low_resp.data["count"], 1)
        self.assertEqual(low_resp.data["results"][0]["branch_code"], "WH-01")
        self.assertTrue(low_resp.data["results"][0]["is_low_stock"])

        # Receive transfer -> BR-01 gets +25
        recv_resp = self.client.post(f"/api/v1/inventory/transfers/{transfer_id}/receive/")
        self.assertEqual(recv_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(recv_resp.data["status"], StockTransfer.Status.RECEIVED)
        self.assertEqual(recv_resp.data["received_by"], self.admin.id)
        self.assertEqual(
            BranchStock.objects.get(branch=self.outlet, variant=self.variant).quantity,
            25,
        )

        # Movements ledger has 3 entries (PURCHASE_IN, TRANSFER_OUT, TRANSFER_IN) and is read-only
        mov_resp = self.client.get("/api/v1/inventory/movements/")
        self.assertEqual(mov_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(mov_resp.data["count"], 3)
        post_denied = self.client.post("/api/v1/inventory/movements/", {}, format="json")
        self.assertEqual(post_denied.status_code, status.HTTP_405_METHOD_NOT_ALLOWED)

    def test_dispatch_fails_on_insufficient_stock(self):
        transfer = StockTransfer.objects.create(
            from_branch=self.warehouse,
            to_branch=self.outlet,
            created_by=self.admin,
        )
        transfer.items.create(variant=self.variant, quantity=15)

        with self.assertRaises(ValueError):
            dispatch_transfer(transfer, self.admin)

        transfer.refresh_from_db()
        self.assertEqual(transfer.status, StockTransfer.Status.PENDING)
        self.assertEqual(StockMovement.objects.count(), 0)

        with self.assertRaises(ValueError):
            receive_transfer(transfer, self.admin)

    def test_cashier_cannot_adjust_stock(self):
        self.client.force_authenticate(user=self.cashier)
        resp = self.client.post(
            "/api/v1/inventory/adjust/",
            {
                "branch": str(self.warehouse.id),
                "variant": str(self.variant.id),
                "quantity_change": 10,
                "movement_type": "ADJUSTMENT",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_openapi_schema_includes_catalog_and_inventory_paths(self):
        resp = self.client.get("/api/schema/?format=json")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        paths = resp.json()["paths"]
        expected = [
            "/api/v1/catalog/categories/",
            "/api/v1/catalog/uoms/",
            "/api/v1/catalog/products/",
            "/api/v1/catalog/variants/",
            "/api/v1/inventory/branch-stock/",
            "/api/v1/inventory/movements/",
            "/api/v1/inventory/transfers/",
            "/api/v1/inventory/transfers/{id}/dispatch/",
            "/api/v1/inventory/transfers/{id}/receive/",
            "/api/v1/inventory/adjust/",
        ]
        for path in expected:
            self.assertIn(path, paths)

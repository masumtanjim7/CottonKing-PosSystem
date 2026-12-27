from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from core.models import Branch, StaffProfile
from inventory.models import BranchStock
from parties.models import Customer

from .models import Category, Product, ProductVariant, UnitOfMeasure, VariantBarcode

User = get_user_model()


class CatalogAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_superuser(
            username="catalog_admin", email="admin@ck.com", password="password123"
        )
        self.cashier = User.objects.create_user(
            username="catalog_cashier", password="password123"
        )
        self.cashier.staff_profile.role = StaffProfile.Role.CASHIER
        self.cashier.staff_profile.save()

        self.warehouse = Branch.objects.create(
            name="CottonKing Main Warehouse",
            code="WH-01",
            branch_type=Branch.BranchType.WAREHOUSE,
        )

        self.cat = Category.objects.create(name="Men Underwear", slug="men-underwear")
        self.uom = UnitOfMeasure.objects.create(
            name="Piece", short_code="PCS", base_multiplier=Decimal("1.00")
        )
        self.product = Product.objects.create(
            name="Cotton Boxer Brief",
            category=self.cat,
            brand="CottonKing",
            uom=self.uom,
            vat_rate=Decimal("5.00"),
        )
        self.variant = ProductVariant.objects.create(
            product=self.product,
            sku="CK-BOX-L-BLK",
            barcode="8941234567890",
            base_barcode="10234",
            size="L",
            color="Black",
            pack_size="1pc",
            cost_price=Decimal("180.00"),
            retail_price=Decimal("320.00"),
            wholesale_price=Decimal("250.00"),
            low_stock_threshold=10,
        )
        BranchStock.objects.create(branch=self.warehouse, variant=self.variant, quantity=75)

    def _auth(self, user):
        self.client.force_authenticate(user=user)

    def test_variant_barcode_and_sku_fast_lookup(self):
        self._auth(self.cashier)

        by_barcode = self.client.get("/api/v1/catalog/variants/?barcode=8941234567890")
        self.assertEqual(by_barcode.status_code, status.HTTP_200_OK)
        self.assertEqual(by_barcode.data["count"], 1)
        self.assertEqual(by_barcode.data["results"][0]["sku"], "CK-BOX-L-BLK")

        by_sku = self.client.get("/api/v1/catalog/variants/?sku=ck-box-l-blk")
        self.assertEqual(by_sku.status_code, status.HTTP_200_OK)
        self.assertEqual(by_sku.data["count"], 1)

    def test_tp_mrp_sync_and_multi_barcode_generation_and_lookup(self):
        # Verify initial sync from retail_price -> mrp and wholesale_price -> trade_price
        self.assertEqual(self.variant.mrp, Decimal("320.00"))
        self.assertEqual(self.variant.trade_price, Decimal("250.00"))

        # Updating mrp & trade_price syncs back to retail_price & wholesale_price
        self.variant.mrp = Decimal("340.00")
        self.variant.trade_price = Decimal("265.00")
        self.variant.save()
        self.variant.refresh_from_db()
        self.assertEqual(self.variant.retail_price, Decimal("340.00"))
        self.assertEqual(self.variant.wholesale_price, Decimal("265.00"))

        shwapno = Customer.objects.create(
            name="Shwapno", phone="+8801700000033", barcode_prefix="33"
        )
        meena = Customer.objects.create(
            name="Meena Bazar", phone="+8801700000055", barcode_prefix="55"
        )

        self._auth(self.admin)
        gen = self.client.post(
            f"/api/v1/catalog/variants/{self.variant.id}/generate-client-barcodes/",
            {},
            format="json",
        )
        self.assertEqual(gen.status_code, status.HTTP_200_OK)
        self.assertEqual(gen.data["created_count"], 2)
        self.assertEqual(gen.data["skipped_count"], 0)
        self.assertTrue(VariantBarcode.objects.filter(barcode="3310234", customer=shwapno).exists())
        self.assertTrue(VariantBarcode.objects.filter(barcode="5510234", customer=meena).exists())

        # Re-running generation skips duplicates
        gen2 = self.client.post(
            f"/api/v1/catalog/variants/{self.variant.id}/generate-client-barcodes/",
            {},
            format="json",
        )
        self.assertEqual(gen2.status_code, status.HTTP_200_OK)
        self.assertEqual(gen2.data["created_count"], 0)
        self.assertEqual(gen2.data["skipped_count"], 2)

        # Unified lookup endpoint resolves client barcode to Mother ProductVariant
        self._auth(self.cashier)
        lookup_resp = self.client.get("/api/v1/catalog/variants/lookup/?barcode=3310234")
        self.assertEqual(lookup_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(lookup_resp.data["id"], str(self.variant.id))
        self.assertEqual(lookup_resp.data["matched_via"], "CLIENT_BARCODE")
        self.assertEqual(lookup_resp.data["matched_barcode"], "3310234")
        self.assertEqual(lookup_resp.data["matched_customer"]["name"], "Shwapno")
        self.assertEqual(lookup_resp.data["warehouse_stock"], 75)
        self.assertEqual(Decimal(lookup_resp.data["trade_price"]), Decimal("265.00"))
        self.assertEqual(Decimal(lookup_resp.data["mrp"]), Decimal("340.00"))

        # Filter endpoint also matches client barcode
        filter_resp = self.client.get("/api/v1/catalog/variants/?barcode=5510234")
        self.assertEqual(filter_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(filter_resp.data["count"], 1)
        self.assertEqual(filter_resp.data["results"][0]["id"], str(self.variant.id))

    def test_catalog_crud_permissions(self):
        self._auth(self.cashier)
        denied = self.client.post(
            "/api/v1/catalog/uoms/",
            {"name": "Dozen", "short_code": "DOZ", "base_multiplier": "12.00"},
            format="json",
        )
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)

        self._auth(self.admin)
        created = self.client.post(
            "/api/v1/catalog/uoms/",
            {"name": "Dozen", "short_code": "DOZ", "base_multiplier": "12.00"},
            format="json",
        )
        self.assertEqual(created.status_code, status.HTTP_201_CREATED)

        cat_resp = self.client.post(
            "/api/v1/catalog/categories/",
            {"name": "Socks & Hosiery"},
            format="json",
        )
        self.assertEqual(cat_resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(cat_resp.data["slug"], "socks-hosiery")

        prod_resp = self.client.get(f"/api/v1/catalog/products/{self.product.id}/")
        self.assertEqual(prod_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(prod_resp.data["variants"]), 1)

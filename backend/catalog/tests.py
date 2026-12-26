from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from core.models import StaffProfile

from .models import Category, Product, ProductVariant, UnitOfMeasure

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
            size="L",
            color="Black",
            pack_size="1pc",
            cost_price=Decimal("180.00"),
            retail_price=Decimal("320.00"),
            wholesale_price=Decimal("250.00"),
            low_stock_threshold=10,
        )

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

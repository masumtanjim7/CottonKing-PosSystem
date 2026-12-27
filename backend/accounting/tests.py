from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from catalog.models import Category, Product, ProductVariant, UnitOfMeasure
from core.models import Branch, BusinessSetting
from inventory.models import BranchStock
from parties.models import Customer, CustomerGroup, CustomerOutlet, Vendor, VendorGroup
from transactions.models import Purchase
from transactions.services import complete_sale, process_sale_return, receive_purchase

from .models import Account, JournalEntry
from .services import create_balanced_entry, ensure_default_accounts

User = get_user_model()


class AccountingAndReportsTest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_superuser(
            username="acc_admin", email="acc@ck.com", password="password123"
        )
        self.branch = Branch.objects.create(
            name="Uttara Outlet",
            code="BR-09",
            branch_type=Branch.BranchType.OUTLET,
        )
        self.admin.staff_profile.branch = self.branch
        self.admin.staff_profile.save()

        cat = Category.objects.create(name="Socks Test", slug="socks-test")
        uom = UnitOfMeasure.objects.create(name="Pair", short_code="PR")
        prod = Product.objects.create(
            name="Cotton Ankle Socks",
            category=cat,
            uom=uom,
            vat_rate=Decimal("5.00"),
        )
        self.variant = ProductVariant.objects.create(
            product=prod,
            sku="CK-TEST-01",
            barcode="8940000000099",
            cost_price=Decimal("100.00"),
            retail_price=Decimal("200.00"),
            low_stock_threshold=5,
        )
        self.vendor = Vendor.objects.create(name="Test Mill", phone="+8801700009999")

    def test_default_accounts_and_balanced_validation(self):
        accounts = ensure_default_accounts()
        self.assertEqual(len(accounts), 10)
        # Idempotent
        ensure_default_accounts()
        self.assertEqual(Account.objects.count(), 10)

        # Unbalanced entry raises ValueError
        with self.assertRaises(ValueError):
            create_balanced_entry(
                lines=[
                    {"account": accounts["5100"], "debit": Decimal("500.00")},
                    {"account": accounts["1000"], "credit": Decimal("400.00")},
                ],
                created_by=self.admin,
            )

        # Balanced manual expense entry succeeds
        entry = create_balanced_entry(
            lines=[
                {"account": accounts["5100"], "debit": Decimal("500.00"), "notes": "Shop electricity"},
                {"account": accounts["1000"], "credit": Decimal("500.00"), "notes": "Cash paid"},
            ],
            branch=self.branch,
            description="Utility bill",
            created_by=self.admin,
        )
        self.assertEqual(entry.lines.count(), 2)

    def test_auto_posting_trial_balance_profit_loss_and_dashboard(self):
        self.client.force_authenticate(user=self.admin)

        # 1. Receive a purchase of 10 units @ 100 = 1000 (paid 400 cash, 600 payable)
        purchase = Purchase.objects.create(
            branch=self.branch,
            vendor=self.vendor,
            subtotal=Decimal("1000.00"),
            total_amount=Decimal("1000.00"),
            paid_amount=Decimal("400.00"),
            created_by=self.admin,
        )
        purchase.items.create(
            variant=self.variant,
            quantity=10,
            unit_cost=Decimal("100.00"),
            line_total=Decimal("1000.00"),
        )
        receive_purchase(purchase, self.admin)
        self.assertTrue(
            JournalEntry.objects.filter(reference_type="PURCHASE", reference_id=purchase.purchase_number).exists()
        )

        # 2. Complete a sale of 4 units @ 200 = 800 + 5% VAT (40) = 840 (COGS = 400)
        sale = complete_sale(
            {
                "branch": self.branch,
                "items": [{"variant": self.variant, "quantity": 4}],
                "payments": [{"method": "CASH", "amount": Decimal("1000.00")}],
            },
            self.admin,
        )
        self.assertTrue(
            JournalEntry.objects.filter(reference_type="SALE", reference_id=sale.invoice_number).exists()
        )

        # 3. Return 1 unit (refund = 210, COGS reversal = 100)
        sale_return = process_sale_return(
            original_sale=sale,
            items_data=[{"variant": self.variant, "quantity": 1}],
            return_type="REFUND",
            reason="Damaged",
            user=self.admin,
        )
        self.assertTrue(
            JournalEntry.objects.filter(reference_type="SALE_RETURN", reference_id=sale_return.return_number).exists()
        )

        # 4. Post 100 operating expense via API
        accounts = ensure_default_accounts()
        je_resp = self.client.post(
            "/api/v1/accounting/journals/",
            {
                "branch": str(self.branch.id),
                "description": "Packaging bags",
                "lines": [
                    {"account": str(accounts["5100"].id), "debit": "100.00", "credit": "0.00"},
                    {"account": str(accounts["1000"].id), "debit": "0.00", "credit": "100.00"},
                ],
            },
            format="json",
        )
        self.assertEqual(je_resp.status_code, status.HTTP_201_CREATED)

        # Cannot delete a system account
        del_sys = self.client.delete(f"/api/v1/accounting/accounts/{accounts['1000'].id}/")
        self.assertEqual(del_sys.status_code, status.HTTP_400_BAD_REQUEST)

        # Trial Balance is balanced!
        tb_resp = self.client.get(f"/api/v1/reports/trial-balance/?branch={self.branch.id}")
        self.assertEqual(tb_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(tb_resp.data["is_balanced"])
        self.assertEqual(tb_resp.data["total_debit"], tb_resp.data["total_credit"])

        # Profit & Loss:
        #   Sales Revenue = 800.00, Sales Returns = 210.00 -> Net Income = 590.00
        #   COGS = 400.00 - 100.00 = 300.00
        #   Gross Profit = 290.00
        #   Operating Expenses = 100.00
        #   Net Profit = 190.00
        pl_resp = self.client.get(f"/api/v1/reports/profit-loss/?branch={self.branch.id}")
        self.assertEqual(pl_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(pl_resp.data["income"], "590.00")
        self.assertEqual(pl_resp.data["cogs"], "300.00")
        self.assertEqual(pl_resp.data["gross_profit"], "290.00")
        self.assertEqual(pl_resp.data["operating_expenses"], "100.00")
        self.assertEqual(pl_resp.data["net_profit"], "190.00")

        # Dashboard Summary
        dash_resp = self.client.get(f"/api/v1/reports/dashboard-summary/?branch={self.branch.id}")
        self.assertEqual(dash_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(dash_resp.data["today_sales_total"], "840.00")
        self.assertEqual(dash_resp.data["today_invoice_count"], 1)
        self.assertEqual(dash_resp.data["total_purchases"], "1000.00")
        self.assertEqual(len(dash_resp.data["sales_vs_purchases_7d"]), 7)
        self.assertEqual(len(dash_resp.data["top_selling_variants"]), 1)
        self.assertEqual(dash_resp.data["top_selling_variants"][0]["sku"], "CK-TEST-01")

    def test_seed_pos_data_command_is_idempotent(self):
        call_command("seed_pos_data", verbosity=0)
        first_stock_count = BranchStock.objects.count()
        first_variant_count = ProductVariant.objects.count()

        # Run a second time — must not duplicate records or double-add stock
        call_command("seed_pos_data", verbosity=0)
        self.assertEqual(BusinessSetting.objects.count(), 1)
        self.assertEqual(Branch.objects.filter(code="WH-01", branch_type=Branch.BranchType.WAREHOUSE).count(), 1)
        self.assertEqual(Account.objects.count(), 10)
        self.assertEqual(UnitOfMeasure.objects.filter(short_code__in=["PCS", "PAIR", "DOZ", "BOX"]).count(), 4)
        self.assertEqual(Category.objects.filter(slug__in=["socks", "underwear", "vests"]).count(), 3)
        self.assertGreaterEqual(ProductVariant.objects.count(), 15)
        self.assertEqual(ProductVariant.objects.count(), first_variant_count)
        self.assertEqual(BranchStock.objects.count(), first_stock_count)
        self.assertEqual(CustomerGroup.objects.filter(name__in=["Walk-in", "Wholesale"]).count(), 2)
        self.assertEqual(Customer.objects.filter(name__in=["Shwapno", "Meena Bazar", "Arogga"]).count(), 3)
        self.assertGreaterEqual(CustomerOutlet.objects.count(), 8)
        self.assertGreaterEqual(VendorGroup.objects.count(), 1)
        self.assertGreaterEqual(Vendor.objects.count(), 1)

    def test_openapi_schema_includes_accounting_and_reports_paths(self):
        resp = self.client.get("/api/schema/?format=json")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        paths = resp.json()["paths"]
        expected = [
            "/api/v1/accounting/accounts/",
            "/api/v1/accounting/journals/",
            "/api/v1/accounting/expense-categories/",
            "/api/v1/accounting/expenses/",
            "/api/v1/reports/dashboard-summary/",
            "/api/v1/reports/trial-balance/",
            "/api/v1/reports/profit-loss/",
        ]
        for path in expected:
            self.assertIn(path, paths)

    def test_operating_expense_auto_posts_and_updates_profit_loss(self):
        self.client.force_authenticate(user=self.admin)
        accounts = ensure_default_accounts()

        cat_resp = self.client.post(
            "/api/v1/accounting/expense-categories/",
            {"name": "Transport & Delivery Fare", "account": str(accounts["5100"].id)},
            format="json",
        )
        self.assertEqual(cat_resp.status_code, status.HTTP_201_CREATED)

        exp_resp = self.client.post(
            "/api/v1/accounting/expenses/",
            {
                "branch": str(self.branch.id),
                "category": cat_resp.data["id"],
                "amount": "2500.00",
                "payment_method": "BKASH",
                "reference_no": "BKX-9912",
                "notes": "Mirpur delivery van fare",
            },
            format="json",
        )
        self.assertEqual(exp_resp.status_code, status.HTTP_201_CREATED)
        self.assertTrue(exp_resp.data["expense_number"].startswith("EXP-"))

        je = JournalEntry.objects.get(
            reference_type="EXPENSE",
            reference_id=exp_resp.data["expense_number"],
        )
        self.assertEqual(je.lines.get(debit__gt=0).account.code, "5100")
        self.assertEqual(je.lines.get(debit__gt=0).debit, Decimal("2500.00"))
        self.assertEqual(je.lines.get(credit__gt=0).account.code, "1010")
        self.assertEqual(je.lines.get(credit__gt=0).credit, Decimal("2500.00"))

        pl_resp = self.client.get(f"/api/v1/reports/profit-loss/?branch={self.branch.id}")
        self.assertEqual(pl_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(pl_resp.data["operating_expenses"], "2500.00")
        self.assertEqual(pl_resp.data["net_profit"], "-2500.00")

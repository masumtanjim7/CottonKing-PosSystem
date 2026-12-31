import uuid
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from accounting.models import JournalEntry
from catalog.models import Category, Product, ProductVariant, UnitOfMeasure
from core.models import Branch, StaffProfile
from inventory.models import BranchStock, StockMovement
from parties.models import Customer, CustomerOutlet, Vendor

from .models import CashRegisterShift, CustomerPayment, FieldOrder, Purchase, Sale, SaleReturn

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

        # Return 1 unit -> held in PENDING_INSPECTION quarantine (stock stays 8 until confirmed!)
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
            ret_resp.data["inspection_status"],
            SaleReturn.InspectionStatus.PENDING_INSPECTION,
        )
        self.assertEqual(
            BranchStock.objects.get(branch=self.branch, variant=self.variant).quantity,
            8,
        )
        self.assertEqual(SaleReturn.objects.count(), 1)

        # Cashier cannot confirm warehouse return inspection (403)
        return_item_id = ret_resp.data["items"][0]["id"]
        forbidden_confirm = self.client.post(
            f"/api/v1/transactions/returns/{ret_resp.data['id']}/confirm-restock/",
            {
                "inspection_notes": "Attempt by cashier",
                "items": [
                    {
                        "item_id": return_item_id,
                        "approved_restock_qty": 1,
                        "damaged_qty": 0,
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(forbidden_confirm.status_code, status.HTTP_403_FORBIDDEN)

        # Warehouse manager/admin inspection confirms 1 unit good -> stock moves 8 -> 9
        self.client.force_authenticate(user=self.admin)
        confirm_resp = self.client.post(
            f"/api/v1/transactions/returns/{ret_resp.data['id']}/confirm-restock/",
            {
                "inspection_notes": "Checked, seal intact",
                "items": [
                    {
                        "item_id": return_item_id,
                        "approved_restock_qty": 1,
                        "damaged_qty": 0,
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(confirm_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(
            confirm_resp.data["inspection_status"],
            SaleReturn.InspectionStatus.CONFIRMED_RESTOCKED,
        )
        self.assertEqual(
            BranchStock.objects.get(branch=self.branch, variant=self.variant).quantity,
            9,
        )
        self.client.force_authenticate(user=self.cashier)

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
            "/api/v1/parties/customer-outlets/",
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
            "/api/v1/transactions/sales/{id}/delivery/",
            "/api/v1/transactions/returns/",
            "/api/v1/transactions/customer-payments/",
        ]
        for path in expected:
            self.assertIn(path, paths)

    def test_b2b_wholesale_chalan_delivery_and_customer_payment_collection(self):
        self.client.force_authenticate(user=self.admin)

        # Create a primary warehouse so default warehouse fallback works when branch is omitted
        warehouse = Branch.objects.create(
            name="CottonKing Main Warehouse",
            code="WH-01",
            branch_type=Branch.BranchType.WAREHOUSE,
        )
        # Seed warehouse stock without explicitly passing branch -> defaults to WH-01
        adj = self.client.post(
            "/api/v1/inventory/adjust/",
            {
                "variant": str(self.variant.id),
                "quantity_change": 50,
                "movement_type": "PURCHASE_IN",
            },
            format="json",
        )
        self.assertEqual(adj.status_code, status.HTTP_201_CREATED)
        self.assertEqual(adj.data["branch_code"], "WH-01")

        # Create B2B customer outlet
        outlet = CustomerOutlet.objects.create(
            customer=self.customer,
            name="Shwapno Mirpur 10",
            outlet_code="SHW-MRP10",
            address="Mirpur 10 Circle, Dhaka",
        )

        # Create wholesale B2B sale without passing branch (auto-defaults to WH-01)
        # 5 units @ wholesale 400 = 2000 + 5% VAT (100) = 2100; paid 600 bank -> due 1500
        sale_resp = self.client.post(
            "/api/v1/transactions/sales/",
            {
                "customer": str(self.customer.id),
                "outlet": str(outlet.id),
                "sale_type": "WHOLESALE",
                "items": [{"variant": str(self.variant.id), "quantity": 5}],
                "payments": [{"method": "BANK_TRANSFER", "amount": "600.00", "reference_no": "EFT-01"}],
            },
            format="json",
        )
        self.assertEqual(sale_resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(sale_resp.data["branch"], warehouse.id)
        self.assertTrue(sale_resp.data["chalan_number"].startswith("CH-"))
        self.assertEqual(sale_resp.data["delivery_status"], Sale.DeliveryStatus.PENDING)
        self.assertEqual(sale_resp.data["delivery_address"], "Mirpur 10 Circle, Dhaka")
        self.assertEqual(sale_resp.data["due_amount"], "1500.00")

        # Customer credit_balance incremented automatically by due_amount
        self.customer.refresh_from_db()
        self.assertEqual(self.customer.credit_balance, Decimal("1500.00"))

        # Update delivery status via PATCH /sales/{id}/delivery/
        deliv_resp = self.client.patch(
            f"/api/v1/transactions/sales/{sale_resp.data['id']}/delivery/",
            {
                "delivery_status": "DISPATCHED",
                "delivered_by": "Kamal Hossain",
                "vehicle_no": "DM-TA-11-4520",
            },
            format="json",
        )
        self.assertEqual(deliv_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(deliv_resp.data["delivery_status"], "DISPATCHED")
        self.assertEqual(deliv_resp.data["delivered_by"], "Kamal Hossain")
        self.assertEqual(deliv_resp.data["vehicle_no"], "DM-TA-11-4520")

        # Collect 1000 installment via /customer-payments/
        pay_resp = self.client.post(
            "/api/v1/transactions/customer-payments/",
            {
                "customer": str(self.customer.id),
                "sale": sale_resp.data["id"],
                "amount": "1000.00",
                "method": "BANK_TRANSFER",
                "reference_no": "BEFTN-7788",
                "notes": "Partial settlement",
            },
            format="json",
        )
        self.assertEqual(pay_resp.status_code, status.HTTP_201_CREATED)
        self.assertTrue(pay_resp.data["receipt_number"].startswith("PAY-"))
        self.assertEqual(CustomerPayment.objects.count(), 1)

        # Customer credit_balance reduced 1500 -> 500; sale paid 600 -> 1600, due 1500 -> 500
        self.customer.refresh_from_db()
        self.assertEqual(self.customer.credit_balance, Decimal("500.00"))
        sale_obj = Sale.objects.get(pk=sale_resp.data["id"])
        self.assertEqual(sale_obj.paid_amount, Decimal("1600.00"))
        self.assertEqual(sale_obj.due_amount, Decimal("500.00"))

        # Balanced Journal Entry auto-posted (Debit 1010 Bank, Credit 1100 Accounts Receivable)
        je = JournalEntry.objects.get(
            reference_type="CUSTOMER_PAYMENT",
            reference_id=pay_resp.data["receipt_number"],
        )
        self.assertEqual(je.lines.count(), 2)
        debit_line = je.lines.get(debit__gt=0)
        credit_line = je.lines.get(credit__gt=0)
        self.assertEqual(debit_line.account.code, "1010")
        self.assertEqual(debit_line.debit, Decimal("1000.00"))
        self.assertEqual(credit_line.account.code, "1100")
        self.assertEqual(credit_line.credit, Decimal("1000.00"))

    def test_field_order_queue_dismiss_restore_fulfillment_and_chalan_lookup(self):
        self.client.force_authenticate(user=self.admin)

        # Ensure stock exists for sale fulfillment
        BranchStock.objects.update_or_create(
            branch=self.branch,
            variant=self.variant,
            defaults={"quantity": 100},
        )
        outlet = CustomerOutlet.objects.create(
            customer=self.customer,
            name="Shwapno Uttara",
            outlet_code="SHW-UTR",
            address="Sector 7, Uttara, Dhaka",
        )
        packer_user = User.objects.create_user(
            username="packer_karim", first_name="Karim", last_name="Miah", password="password123"
        )
        delivery_user = User.objects.create_user(
            username="driver_jamal", first_name="Jamal", last_name="Uddin", password="password123"
        )

        # 1. Create a Field Order
        ord_resp = self.client.post(
            "/api/v1/transactions/field-orders/",
            {
                "customer": str(self.customer.id),
                "outlet": str(outlet.id),
                "order_taker": str(self.cashier.staff_profile.id),
                "po_number": "PO-SHW-9901",
                "notes": "Urgent morning drop",
                "items": [
                    {
                        "variant": str(self.variant.id),
                        "scanned_barcode": "3310001",
                        "quantity": 10,
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(ord_resp.status_code, status.HTTP_201_CREATED)
        order_id = ord_resp.data["id"]
        self.assertTrue(ord_resp.data["order_number"].startswith("ORD-"))
        self.assertEqual(ord_resp.data["status"], FieldOrder.Status.PENDING)
        self.assertEqual(ord_resp.data["total_estimated_amount"], "4000.00")

        # Active queue returns the order
        q_resp = self.client.get("/api/v1/transactions/field-orders/?active_queue=true")
        self.assertEqual(q_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(q_resp.data["count"], 1)

        # Dismiss hides from active queue but preserves history
        dis_resp = self.client.post(f"/api/v1/transactions/field-orders/{order_id}/dismiss/")
        self.assertEqual(dis_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(dis_resp.data["is_dismissed_from_display"])
        self.assertEqual(
            self.client.get("/api/v1/transactions/field-orders/?active_queue=true").data["count"],
            0,
        )
        self.assertEqual(
            self.client.get("/api/v1/transactions/field-orders/").data["count"],
            1,
        )

        # Restore brings it back
        res_resp = self.client.post(f"/api/v1/transactions/field-orders/{order_id}/restore/")
        self.assertEqual(res_resp.status_code, status.HTTP_200_OK)
        self.assertFalse(res_resp.data["is_dismissed_from_display"])

        # 2. Fulfill the Field Order via POS Sale with 3-staff audit trail
        sale_resp = self.client.post(
            "/api/v1/transactions/sales/",
            {
                "branch": str(self.branch.id),
                "field_order": order_id,
                "sale_type": "WHOLESALE",
                "packer": str(packer_user.staff_profile.id),
                "delivery_staff": str(delivery_user.staff_profile.id),
                "items": [{"variant": str(self.variant.id), "quantity": 10}],
                "payments": [{"method": "DUE", "amount": "4200.00"}],
            },
            format="json",
        )
        self.assertEqual(sale_resp.status_code, status.HTTP_201_CREATED)
        chalan_no = sale_resp.data["chalan_number"]
        self.assertEqual(str(sale_resp.data["field_order"]), str(order_id))
        self.assertEqual(sale_resp.data["po_number"], "PO-SHW-9901")
        self.assertEqual(str(sale_resp.data["order_taker"]), str(self.cashier.staff_profile.id))
        self.assertEqual(sale_resp.data["packer_name"], "Karim Miah")
        self.assertEqual(sale_resp.data["delivery_staff_name"], "Jamal Uddin")

        # FieldOrder auto-marked FULFILLED and dismissed from active queue
        order_obj = FieldOrder.objects.get(pk=order_id)
        self.assertEqual(order_obj.status, FieldOrder.Status.FULFILLED)
        self.assertTrue(order_obj.is_dismissed_from_display)

        # 3. Lookup Chalan by chalan_number returns full audit trail
        lookup_resp = self.client.get(
            f"/api/v1/transactions/sales/lookup-chalan/?chalan={chalan_no}"
        )
        self.assertEqual(lookup_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(lookup_resp.data["field_order_number"], order_obj.order_number)
        self.assertEqual(lookup_resp.data["po_number"], "PO-SHW-9901")
        self.assertEqual(lookup_resp.data["packer_name"], "Karim Miah")
        self.assertEqual(lookup_resp.data["delivery_staff_name"], "Jamal Uddin")
        self.assertEqual(lookup_resp.data["outlet_name"], "Shwapno Uttara")

        # 4. Staff directory endpoint is accessible by cashiers too
        self.client.force_authenticate(user=self.cashier)
        dir_resp = self.client.get("/api/v1/core/staff/directory/")
        self.assertEqual(dir_resp.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(len(dir_resp.data), 4)

    def test_grn_reconciliation_missing_alert_top_sheet_and_cancel_flow(self):
        self.client.force_authenticate(user=self.admin)

        BranchStock.objects.update_or_create(
            branch=self.branch,
            variant=self.variant,
            defaults={"quantity": 200},
        )
        outlet = CustomerOutlet.objects.create(
            customer=self.customer,
            name="Shwapno Mirpur 10",
            outlet_code="SHW-M10",
            address="Mirpur 10, Dhaka",
        )

        # Create 2 wholesale sales (each 10 * 400 + 5% VAT = 4200, full DUE)
        s1 = self.client.post(
            "/api/v1/transactions/sales/",
            {
                "branch": str(self.branch.id),
                "customer": str(self.customer.id),
                "outlet": str(outlet.id),
                "sale_type": "WHOLESALE",
                "items": [{"variant": str(self.variant.id), "quantity": 10}],
                "payments": [{"method": "DUE", "amount": "4200.00"}],
            },
            format="json",
        ).data
        s2 = self.client.post(
            "/api/v1/transactions/sales/",
            {
                "branch": str(self.branch.id),
                "customer": str(self.customer.id),
                "outlet": str(outlet.id),
                "sale_type": "WHOLESALE",
                "items": [{"variant": str(self.variant.id), "quantity": 10}],
                "payments": [{"method": "DUE", "amount": "4200.00"}],
            },
            format="json",
        ).data

        # Missing GRN Alert detects both chalans for this outlet
        alert_resp = self.client.get(
            f"/api/v1/transactions/sales/missing-grn-alert/?outlet={outlet.id}"
        )
        self.assertEqual(alert_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(alert_resp.data["missing_count"], 2)

        # Record short-received GRN on s1 (4200 original, 3700 received -> 500 discrepancy)
        grn1 = self.client.post(
            f"/api/v1/transactions/sales/{s1['id']}/record-grn/",
            {
                "grn_number": "GRN-SHW-001",
                "grn_received_amount": "3700.00",
                "po_number": "PO-SHW-771",
                "grn_notes": "Short 1 carton",
            },
            format="json",
        )
        self.assertEqual(grn1.status_code, status.HTTP_200_OK)
        # Original total_amount untouched!
        self.assertEqual(grn1.data["total_amount"], "4200.00")
        self.assertEqual(grn1.data["grn_received_amount"], "3700.00")
        self.assertEqual(grn1.data["grn_discrepancy_amount"], "500.00")
        self.assertEqual(grn1.data["grn_status"], Sale.GrnStatus.DISCREPANCY)
        self.assertEqual(grn1.data["due_amount"], "3700.00")

        # Customer credit_balance reduced by 500 (8400 -> 7900)
        self.customer.refresh_from_db()
        self.assertEqual(self.customer.credit_balance, Decimal("7900.00"))

        # Balanced GRN Discrepancy journal entry posted (Debit 4100, Credit 1100)
        je = JournalEntry.objects.get(
            reference_type="GRN_DISCREPANCY",
            reference_id=s1["chalan_number"],
        )
        self.assertEqual(je.lines.get(debit__gt=0).account.code, "4100")
        self.assertEqual(je.lines.get(debit__gt=0).debit, Decimal("500.00"))
        self.assertEqual(je.lines.get(credit__gt=0).account.code, "1100")
        self.assertEqual(je.lines.get(credit__gt=0).credit, Decimal("500.00"))

        # Record full GRN on s2
        grn2 = self.client.post(
            f"/api/v1/transactions/sales/{s2['id']}/record-grn/",
            {"grn_number": "GRN-SHW-002"},
            format="json",
        )
        self.assertEqual(grn2.status_code, status.HTTP_200_OK)
        self.assertEqual(grn2.data["grn_status"], Sale.GrnStatus.RECEIVED)

        # Missing GRN Alert is now 0!
        self.assertEqual(
            self.client.get(
                f"/api/v1/transactions/sales/missing-grn-alert/?outlet={outlet.id}"
            ).data["missing_count"],
            0,
        )

        # Bundle both into a Top Sheet
        ts_resp = self.client.post(
            "/api/v1/transactions/top-sheets/",
            {
                "customer": str(self.customer.id),
                "sale_ids": [s1["id"], s2["id"]],
                "notes": "Weekly head office bill submission",
            },
            format="json",
        )
        self.assertEqual(ts_resp.status_code, status.HTTP_201_CREATED)
        self.assertTrue(ts_resp.data["top_sheet_number"].startswith("TS-"))
        self.assertEqual(ts_resp.data["total_chalan_amount"], "8400.00")
        self.assertEqual(ts_resp.data["total_grn_amount"], "7900.00")

        # 360 lookup returns Top Sheet #, GRN #, PO #, and Bill Status
        lookup = self.client.get(
            f"/api/v1/transactions/sales/lookup-chalan/?chalan={s1['chalan_number']}"
        )
        self.assertEqual(lookup.status_code, status.HTTP_200_OK)
        self.assertEqual(lookup.data["grn_number"], "GRN-SHW-001")
        self.assertEqual(lookup.data["top_sheet_number"], ts_resp.data["top_sheet_number"])
        self.assertEqual(lookup.data["bill_submission_status"], "SUBMITTED")

        # Cancel/return item 1 from Top Sheet so it can be re-submitted later
        item1_id = ts_resp.data["items"][0]["id"]
        cancel_resp = self.client.post(
            f"/api/v1/transactions/top-sheets/{ts_resp.data['id']}/cancel-item/",
            {"item_id": item1_id, "reason": "Missing buyer seal"},
            format="json",
        )
        self.assertEqual(cancel_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(cancel_resp.data["total_grn_amount"], "4200.00")
        self.assertEqual(
            Sale.objects.get(pk=s1["id"]).bill_submission_status,
            Sale.BillSubmissionStatus.RETURNED,
        )

        # Freed chalan can now be included in a brand new Top Sheet!
        ts2 = self.client.post(
            "/api/v1/transactions/top-sheets/",
            {"customer": str(self.customer.id), "sale_ids": [s1["id"]]},
            format="json",
        )
        self.assertEqual(ts2.status_code, status.HTTP_201_CREATED)
        self.assertEqual(ts2.data["total_grn_amount"], "3700.00")

    def test_field_order_po_lookup_and_grn_short_receive_physical_restock(self):
        self.client.force_authenticate(user=self.admin)

        BranchStock.objects.update_or_create(
            branch=self.branch,
            variant=self.variant,
            defaults={"quantity": 100},
        )
        outlet = CustomerOutlet.objects.create(
            customer=self.customer,
            name="Meena Bazar Banani",
            outlet_code="MNB-BNI",
            address="Banani Road 11, Dhaka",
        )

        # 1. Create a pending FieldOrder with PO number and look it up by PO # (exact & partial)
        ord_resp = self.client.post(
            "/api/v1/transactions/field-orders/",
            {
                "customer": str(self.customer.id),
                "outlet": str(outlet.id),
                "po_number": "PO-MNB-2026-881",
                "items": [{"variant": str(self.variant.id), "quantity": 10}],
            },
            format="json",
        )
        self.assertEqual(ord_resp.status_code, status.HTTP_201_CREATED)

        by_exact_po = self.client.get(
            "/api/v1/transactions/field-orders/lookup/?q=po-mnb-2026-881"
        )
        self.assertEqual(by_exact_po.status_code, status.HTTP_200_OK)
        self.assertEqual(by_exact_po.data["id"], ord_resp.data["id"])
        self.assertEqual(by_exact_po.data["po_number"], "PO-MNB-2026-881")

        by_partial_po = self.client.get(
            "/api/v1/transactions/field-orders/lookup/?q=881"
        )
        self.assertEqual(by_partial_po.status_code, status.HTTP_200_OK)
        self.assertEqual(by_partial_po.data["id"], ord_resp.data["id"])

        # 2. Fulfill via Wholesale Sale -> stock drops 100 -> 90
        sale_resp = self.client.post(
            "/api/v1/transactions/sales/",
            {
                "branch": str(self.branch.id),
                "field_order": ord_resp.data["id"],
                "sale_type": "WHOLESALE",
                "items": [{"variant": str(self.variant.id), "quantity": 10}],
                "payments": [{"method": "DUE", "amount": "4200.00"}],
            },
            format="json",
        ).data
        self.assertEqual(
            BranchStock.objects.get(branch=self.branch, variant=self.variant).quantity,
            90,
        )

        # 3. Record short-received GRN with restock_shortage=True returning 3 units
        # CRITICAL: Returned items are quarantined in PENDING_INSPECTION (stock stays 90 until inspected!)
        sale_item_id = sale_resp["items"][0]["id"]
        grn_resp = self.client.post(
            f"/api/v1/transactions/sales/{sale_resp['id']}/record-grn/",
            {
                "grn_number": "GRN-MNB-550",
                "grn_received_amount": "2940.00",
                "restock_shortage": True,
                "returned_items": [
                    {"sale_item_id": sale_item_id, "returned_qty": 3}
                ],
                "grn_notes": "3 pcs returned damaged box",
            },
            format="json",
        )
        self.assertEqual(grn_resp.status_code, status.HTTP_200_OK)

        # Warehouse stock stays 90 until inspected & confirmed
        self.assertEqual(
            BranchStock.objects.get(branch=self.branch, variant=self.variant).quantity,
            90,
        )
        pending_ret = SaleReturn.objects.get(
            original_sale_id=sale_resp["id"],
            inspection_status=SaleReturn.InspectionStatus.PENDING_INSPECTION,
        )
        pending_item = pending_ret.items.first()
        self.assertEqual(pending_item.quantity, 3)

        # 4. Inspect return: 2 good for restock, 1 damaged -> stock moves 90 -> 92 ONLY
        confirm_resp = self.client.post(
            f"/api/v1/transactions/returns/{pending_ret.id}/confirm-restock/",
            {
                "inspection_notes": "2 pcs good, 1 torn packaging",
                "items": [
                    {
                        "item_id": str(pending_item.id),
                        "approved_restock_qty": 2,
                        "damaged_qty": 1,
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(confirm_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(
            confirm_resp.data["inspection_status"],
            SaleReturn.InspectionStatus.CONFIRMED_RESTOCKED,
        )
        self.assertEqual(
            BranchStock.objects.get(branch=self.branch, variant=self.variant).quantity,
            92,
        )
        self.assertTrue(
            StockMovement.objects.filter(
                branch=self.branch,
                variant=self.variant,
                movement_type=StockMovement.MovementType.RETURN_IN,
                quantity_change=2,
                reference_id=pending_ret.return_number,
            ).exists()
        )

        # 5. Also verify rejecting a return adds 0 to stock
        ret2 = self.client.post(
            "/api/v1/transactions/returns/",
            {
                "original_sale": sale_resp["id"],
                "return_type": "REFUND",
                "reason": "Water damaged",
                "items": [{"variant": str(self.variant.id), "quantity": 1}],
            },
            format="json",
        )
        self.assertEqual(ret2.status_code, status.HTTP_201_CREATED)
        rej = self.client.post(
            f"/api/v1/transactions/returns/{ret2.data['id']}/reject/",
            {"inspection_notes": "Unsellable water damage"},
            format="json",
        )
        self.assertEqual(rej.status_code, status.HTTP_200_OK)
        self.assertEqual(
            rej.data["inspection_status"],
            SaleReturn.InspectionStatus.REJECTED_DAMAGED,
        )
        self.assertEqual(
            BranchStock.objects.get(branch=self.branch, variant=self.variant).quantity,
            92,
        )

        # Original Sale & SaleItem quantities stay 100% untouched!
        sale_obj = Sale.objects.get(pk=sale_resp["id"])
        self.assertEqual(sale_obj.total_amount, Decimal("4200.00"))
        self.assertEqual(sale_obj.items.first().quantity, 10)

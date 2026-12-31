from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP

from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.utils import timezone

from accounting.services import (
    post_customer_payment_entry,
    post_grn_discrepancy_entry,
    post_purchase_entry,
    post_return_entry,
    post_sale_entry,
)
from core.models import ActivityLog, Notification, get_default_warehouse
from core.permissions import get_or_create_staff_profile
from core.services import create_notification, log_activity
from inventory.models import StockMovement
from inventory.services import adjust_stock
from parties.models import Customer, Vendor

from .models import (
    CashRegisterShift,
    CustomerPayment,
    FieldOrder,
    FieldOrderItem,
    Purchase,
    Sale,
    SaleItem,
    SalePayment,
    SaleReturn,
    SaleReturnItem,
    TopSheet,
    TopSheetItem,
)

TWO_PLACES = Decimal("0.01")


def _q(value: Decimal) -> Decimal:
    return Decimal(value).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def generate_invoice_number(sold_at=None) -> str:
    local_dt = timezone.localtime(sold_at or timezone.now())
    prefix = f"CK-{local_dt.strftime('%Y%m%d')}-"
    last_invoice = (
        Sale.objects.filter(invoice_number__startswith=prefix)
        .order_by("-invoice_number")
        .values_list("invoice_number", flat=True)
        .first()
    )
    next_seq = 1
    if last_invoice:
        suffix = last_invoice[len(prefix):]
        if suffix.isdigit():
            next_seq = int(suffix) + 1
    return f"{prefix}{next_seq:04d}"


def generate_chalan_number(sold_at=None) -> str:
    local_dt = timezone.localtime(sold_at or timezone.now())
    prefix = f"CH-{local_dt.strftime('%Y%m%d')}-"
    last_chalan = (
        Sale.objects.filter(chalan_number__startswith=prefix)
        .order_by("-chalan_number")
        .values_list("chalan_number", flat=True)
        .first()
    )
    next_seq = 1
    if last_chalan:
        suffix = last_chalan[len(prefix):]
        if suffix.isdigit():
            next_seq = int(suffix) + 1
    return f"{prefix}{next_seq:04d}"


def generate_order_number(order_date=None) -> str:
    dt = order_date or timezone.localdate()
    prefix = f"ORD-{dt.strftime('%Y%m%d')}-"
    last_order = (
        FieldOrder.objects.filter(order_number__startswith=prefix)
        .order_by("-order_number")
        .values_list("order_number", flat=True)
        .first()
    )
    next_seq = 1
    if last_order:
        suffix = last_order[len(prefix):]
        if suffix.isdigit():
            next_seq = int(suffix) + 1
    return f"{prefix}{next_seq:04d}"


@transaction.atomic
def create_field_order(validated_data: dict, user) -> FieldOrder:
    customer = validated_data["customer"]
    outlet = validated_data.get("outlet")
    if outlet is not None and outlet.customer_id != customer.id:
        raise ValueError("Selected outlet does not belong to the selected customer.")

    items_data = validated_data.get("items") or []
    if not items_data:
        raise ValueError("A field order must contain at least one item.")

    order_taker = validated_data.get("order_taker") or get_or_create_staff_profile(user)
    po_number = (validated_data.get("po_number") or "").strip()
    notes = validated_data.get("notes", "")

    prepared_items = []
    total_estimated = Decimal("0.00")
    for raw in items_data:
        variant = raw["variant"]
        qty = int(raw["quantity"])
        if qty <= 0:
            raise ValueError("Order item quantity must be positive.")

        tp = raw.get("trade_price")
        if tp is None:
            tp = (
                variant.trade_price
                if variant.trade_price > Decimal("0.00")
                else (
                    variant.wholesale_price
                    if variant.wholesale_price > Decimal("0.00")
                    else (variant.mrp if variant.mrp > Decimal("0.00") else variant.retail_price)
                )
            )
        tp = _q(tp)

        mrp_val = raw.get("mrp")
        if mrp_val is None:
            mrp_val = variant.mrp if variant.mrp > Decimal("0.00") else variant.retail_price
        mrp_val = _q(mrp_val)

        line_total = _q(tp * qty)
        total_estimated += line_total
        prepared_items.append(
            {
                "variant": variant,
                "scanned_barcode": (raw.get("scanned_barcode") or "").strip(),
                "quantity": qty,
                "trade_price": tp,
                "mrp": mrp_val,
                "line_total": line_total,
            }
        )

    total_estimated = _q(total_estimated)
    order = None
    for _ in range(5):
        order_number = generate_order_number()
        try:
            with transaction.atomic():
                order = FieldOrder.objects.create(
                    order_number=order_number,
                    customer=customer,
                    outlet=outlet,
                    order_taker=order_taker,
                    po_number=po_number,
                    status=FieldOrder.Status.PENDING,
                    is_dismissed_from_display=False,
                    notes=notes,
                    total_estimated_amount=total_estimated,
                )
            break
        except IntegrityError:
            continue

    if order is None:
        raise ValueError("Unable to generate a unique field order number. Please retry.")

    FieldOrderItem.objects.bulk_create(
        [FieldOrderItem(order=order, **item) for item in prepared_items]
    )

    outlet_label = f" ({outlet.name})" if outlet is not None else ""
    create_notification(
        notification_type=Notification.NotificationType.NEW_ORDER,
        title=f"New Field Order: {order.order_number}",
        message=(
            f"{customer.name}{outlet_label} — {len(prepared_items)} SKU(s), "
            f"est. ৳{total_estimated:.2f}"
            + (f" (PO: {po_number})" if po_number else "")
        ),
        reference_type="FIELD_ORDER",
        reference_id=str(order.id),
        link_url="/orders",
    )
    log_activity(
        actor=user,
        category=ActivityLog.Category.ORDER,
        action="Field Order Created",
        description=(
            f"Created field order {order.order_number} for {customer.name}{outlet_label} "
            f"(Est. ৳{total_estimated:.2f})"
        ),
        reference_number=order.order_number,
        metadata={
            "order_id": str(order.id),
            "customer": customer.name,
            "po_number": po_number,
            "total_estimated_amount": f"{total_estimated:.2f}",
        },
    )

    return (
        FieldOrder.objects.select_related("customer", "outlet", "order_taker__user")
        .prefetch_related("items__variant__product", "chalans")
        .get(pk=order.pk)
    )


def generate_payment_receipt_number(payment_date=None) -> str:
    dt = payment_date or timezone.localdate()
    prefix = f"PAY-{dt.strftime('%Y%m%d')}-"
    last_receipt = (
        CustomerPayment.objects.filter(receipt_number__startswith=prefix)
        .order_by("-receipt_number")
        .values_list("receipt_number", flat=True)
        .first()
    )
    next_seq = 1
    if last_receipt:
        suffix = last_receipt[len(prefix):]
        if suffix.isdigit():
            next_seq = int(suffix) + 1
    return f"{prefix}{next_seq:04d}"


@transaction.atomic
def open_shift(
    branch,
    user,
    opening_cash: Decimal = Decimal("0.00"),
    notes: str = "",
) -> CashRegisterShift:
    resolved_branch = branch or get_default_warehouse()
    if resolved_branch is None:
        raise ValueError("No default warehouse configured for cash register shift.")

    cashier = get_or_create_staff_profile(user)
    if CashRegisterShift.objects.filter(
        cashier=cashier,
        status=CashRegisterShift.Status.OPEN,
    ).exists():
        raise ValueError("You already have an open cash register shift. Please close it first.")

    opening = _q(opening_cash)
    return CashRegisterShift.objects.create(
        branch=resolved_branch,
        cashier=cashier,
        opening_cash=opening,
        expected_cash=opening,
        status=CashRegisterShift.Status.OPEN,
        notes=notes or "",
    )


@transaction.atomic
def close_shift(
    shift: CashRegisterShift,
    actual_closing_cash: Decimal,
    user,
    notes: str = "",
) -> CashRegisterShift:
    locked_shift = CashRegisterShift.objects.select_for_update().get(pk=shift.pk)
    if locked_shift.status != CashRegisterShift.Status.OPEN:
        raise ValueError("This cash register shift is already closed.")

    completed_sales = Sale.objects.filter(
        shift=locked_shift,
        status=Sale.Status.COMPLETED,
    )
    cash_received = (
        SalePayment.objects.filter(
            sale__in=completed_sales,
            method=SalePayment.Method.CASH,
        ).aggregate(total=Sum("amount"))["total"]
        or Decimal("0.00")
    )
    cash_change = (
        completed_sales.filter(payments__method=SalePayment.Method.CASH)
        .distinct()
        .aggregate(total=Sum("change_amount"))["total"]
        or Decimal("0.00")
    )
    net_cash_sales = max(Decimal("0.00"), cash_received - cash_change)

    expected = _q(locked_shift.opening_cash + net_cash_sales)
    actual = _q(actual_closing_cash)
    discrepancy = _q(actual - expected)

    locked_shift.expected_cash = expected
    locked_shift.actual_closing_cash = actual
    locked_shift.discrepancy = discrepancy
    locked_shift.status = CashRegisterShift.Status.CLOSED
    locked_shift.closed_at = timezone.now()
    if notes:
        locked_shift.notes = f"{locked_shift.notes}\n{notes}".strip() if locked_shift.notes else notes
    locked_shift.save(
        update_fields=[
            "expected_cash",
            "actual_closing_cash",
            "discrepancy",
            "status",
            "closed_at",
            "notes",
            "updated_at",
        ]
    )
    return locked_shift


@transaction.atomic
def receive_purchase(purchase: Purchase, user) -> Purchase:
    """
    Transition a DRAFT Purchase to RECEIVED and add each item's quantity to BranchStock
    via inventory.services.adjust_stock (PURCHASE_IN).
    """
    locked_purchase = (
        Purchase.objects.select_for_update()
        .select_related("branch", "vendor")
        .get(pk=purchase.pk)
    )
    if locked_purchase.status != Purchase.Status.DRAFT:
        raise ValueError(
            f"Only DRAFT purchases can be received (current status: {locked_purchase.status})."
        )

    items = list(locked_purchase.items.select_related("variant").order_by("variant_id"))
    if not items:
        raise ValueError("Cannot receive a purchase with no items.")

    for item in items:
        adjust_stock(
            branch=locked_purchase.branch,
            variant=item.variant,
            quantity_change=item.quantity,
            movement_type=StockMovement.MovementType.PURCHASE_IN,
            user=user,
            reference_id=locked_purchase.purchase_number,
            notes=f"Purchase {locked_purchase.purchase_number} received from {locked_purchase.vendor.name}",
        )

    # Update payment_status and vendor payable_balance for any unpaid balance
    if locked_purchase.paid_amount >= locked_purchase.total_amount and locked_purchase.total_amount > 0:
        locked_purchase.payment_status = Purchase.PaymentStatus.PAID
    elif locked_purchase.paid_amount > Decimal("0.00"):
        locked_purchase.payment_status = Purchase.PaymentStatus.PARTIAL
    else:
        locked_purchase.payment_status = Purchase.PaymentStatus.UNPAID

    unpaid = max(Decimal("0.00"), locked_purchase.total_amount - locked_purchase.paid_amount)
    if unpaid > Decimal("0.00"):
        vendor = Vendor.objects.select_for_update().get(pk=locked_purchase.vendor_id)
        vendor.payable_balance = _q(vendor.payable_balance + unpaid)
        vendor.save(update_fields=["payable_balance", "updated_at"])

    locked_purchase.status = Purchase.Status.RECEIVED
    locked_purchase.save(update_fields=["status", "payment_status", "updated_at"])
    post_purchase_entry(locked_purchase, user)
    return locked_purchase


@transaction.atomic
def complete_sale(validated_data: dict, user) -> Sale:
    """
    Create Sale, SaleItems, and SalePayments atomically, auto-generate invoice_number
    (CK-YYYYMMDD-XXXX), deduct stock (SALE_OUT), and enforce idempotency on client_sale_uuid.
    For offline-synced sales, negative stock is allowed and flagged with has_stock_discrepancy=True.
    """
    client_sale_uuid = validated_data.get("client_sale_uuid")
    if client_sale_uuid is not None:
        existing = (
            Sale.objects.select_related(
                "branch",
                "shift",
                "customer",
                "outlet",
                "cashier__user",
                "field_order",
                "order_taker__user",
                "packer__user",
                "delivery_staff__user",
            )
            .prefetch_related("items__variant__product", "payments")
            .filter(client_sale_uuid=client_sale_uuid)
            .first()
        )
        if existing is not None:
            return existing

    items_data = validated_data.get("items") or []
    if not items_data:
        raise ValueError("A sale must contain at least one item.")

    payments_data = validated_data.get("payments") or []
    branch = validated_data.get("branch") or get_default_warehouse()
    if branch is None:
        raise ValueError("No default warehouse configured for sale.")

    shift = validated_data.get("shift")
    field_order = validated_data.get("field_order")
    locked_field_order = None
    if field_order is not None:
        locked_field_order = (
            FieldOrder.objects.select_for_update(of=("self",))
            .select_related("customer", "outlet", "order_taker")
            .get(pk=field_order.pk)
        )

    customer = validated_data.get("customer") or (
        locked_field_order.customer if locked_field_order else None
    )
    outlet = validated_data.get("outlet") or (
        locked_field_order.outlet if locked_field_order else None
    )
    if outlet is not None:
        if customer is None:
            customer = outlet.customer
        elif outlet.customer_id != customer.id:
            raise ValueError("Selected outlet does not belong to the selected customer.")

    cashier = validated_data.get("cashier") or get_or_create_staff_profile(user)
    order_taker = validated_data.get("order_taker") or (
        locked_field_order.order_taker if locked_field_order else None
    )
    packer = validated_data.get("packer")
    delivery_staff = validated_data.get("delivery_staff")
    po_number = (validated_data.get("po_number") or "").strip()
    if not po_number and locked_field_order is not None:
        po_number = locked_field_order.po_number or ""

    sale_type = validated_data.get("sale_type", Sale.SaleType.RETAIL)
    sale_status = validated_data.get("status", Sale.Status.COMPLETED)
    is_offline_synced = bool(validated_data.get("is_offline_synced", False))
    sold_at = validated_data.get("sold_at") or timezone.now()
    notes = validated_data.get("notes", "")
    order_discount = _q(validated_data.get("discount_amount", Decimal("0.00")))

    default_delivery_status = (
        Sale.DeliveryStatus.PENDING
        if sale_type == Sale.SaleType.WHOLESALE
        else Sale.DeliveryStatus.DELIVERED
    )
    default_grn_status = (
        Sale.GrnStatus.PENDING
        if sale_type == Sale.SaleType.WHOLESALE
        else Sale.GrnStatus.RECEIVED
    )
    delivery_status = validated_data.get("delivery_status") or default_delivery_status
    delivery_address = validated_data.get("delivery_address", "")
    if not delivery_address and outlet is not None:
        delivery_address = outlet.address or ""
    delivered_by = validated_data.get("delivered_by", "")
    if not delivered_by and delivery_staff is not None:
        full_del = f"{delivery_staff.user.first_name} {delivery_staff.user.last_name}".strip()
        delivered_by = full_del or delivery_staff.user.username
    vehicle_no = validated_data.get("vehicle_no", "")

    if shift is not None and shift.branch_id != branch.id:
        raise ValueError("Selected cash register shift does not belong to the sale branch.")

    computed_items = []
    subtotal = Decimal("0.00")
    total_item_discount = Decimal("0.00")
    total_vat = Decimal("0.00")

    for raw_item in items_data:
        variant = raw_item["variant"]
        quantity = int(raw_item["quantity"])
        if quantity <= 0:
            raise ValueError("Item quantity must be positive.")

        unit_price = raw_item.get("unit_price")
        if unit_price is None:
            if sale_type == Sale.SaleType.WHOLESALE and variant.wholesale_price > Decimal("0.00"):
                unit_price = variant.wholesale_price
            else:
                unit_price = variant.retail_price
        unit_price = _q(unit_price)

        item_discount = _q(raw_item.get("discount_amount", Decimal("0.00")))
        gross = _q(unit_price * quantity)
        taxable = max(Decimal("0.00"), gross - item_discount)

        if raw_item.get("vat_amount") is not None:
            item_vat = _q(raw_item["vat_amount"])
        else:
            vat_rate = variant.product.vat_rate or Decimal("0.00")
            item_vat = _q(taxable * vat_rate / Decimal("100"))

        line_total = _q(taxable + item_vat)

        subtotal += gross
        total_item_discount += item_discount
        total_vat += item_vat
        computed_items.append(
            {
                "variant": variant,
                "quantity": quantity,
                "unit_price": unit_price,
                "discount_amount": item_discount,
                "vat_amount": item_vat,
                "line_total": line_total,
            }
        )

    subtotal = _q(subtotal)
    total_discount = _q(total_item_discount + order_discount)
    total_vat = _q(total_vat)
    total_amount = _q(max(Decimal("0.00"), subtotal - total_discount + total_vat))

    paid_amount = _q(
        sum(
            (Decimal(p["amount"]) for p in payments_data if p["method"] != SalePayment.Method.DUE),
            Decimal("0.00"),
        )
    )
    due_amount = _q(max(Decimal("0.00"), total_amount - paid_amount))
    change_amount = _q(max(Decimal("0.00"), paid_amount - total_amount))

    # Create Sale with retry protection for concurrent invoice/chalan numbers or duplicate client_sale_uuid
    sale = None
    for _ in range(5):
        invoice_number = validated_data.get("invoice_number") or generate_invoice_number(sold_at)
        chalan_number = validated_data.get("chalan_number") or generate_chalan_number(sold_at)
        try:
            with transaction.atomic():
                sale = Sale.objects.create(
                    client_sale_uuid=client_sale_uuid,
                    invoice_number=invoice_number,
                    chalan_number=chalan_number,
                    branch=branch,
                    shift=shift,
                    customer=customer,
                    outlet=outlet,
                    cashier=cashier,
                    field_order=locked_field_order,
                    po_number=po_number,
                    order_taker=order_taker,
                    packer=packer,
                    delivery_staff=delivery_staff,
                    sale_type=sale_type,
                    subtotal=subtotal,
                    discount_amount=total_discount,
                    vat_amount=total_vat,
                    total_amount=total_amount,
                    paid_amount=paid_amount,
                    due_amount=due_amount,
                    change_amount=change_amount,
                    status=sale_status,
                    delivery_status=delivery_status,
                    delivery_address=delivery_address,
                    delivered_by=delivered_by,
                    vehicle_no=vehicle_no,
                    grn_status=default_grn_status,
                    is_offline_synced=is_offline_synced,
                    has_stock_discrepancy=False,
                    sold_at=sold_at,
                    notes=notes,
                )
            break
        except IntegrityError:
            if client_sale_uuid is not None:
                existing = Sale.objects.filter(client_sale_uuid=client_sale_uuid).first()
                if existing is not None:
                    return existing
            if validated_data.get("invoice_number"):
                raise ValueError(f"Invoice number {invoice_number} already exists.")
            if validated_data.get("chalan_number"):
                raise ValueError(f"Chalan number {chalan_number} already exists.")

    if sale is None:
        raise ValueError("Unable to generate a unique invoice number. Please retry.")

    SaleItem.objects.bulk_create(
        [
            SaleItem(
                sale=sale,
                variant=item["variant"],
                quantity=item["quantity"],
                unit_price=item["unit_price"],
                discount_amount=item["discount_amount"],
                vat_amount=item["vat_amount"],
                line_total=item["line_total"],
            )
            for item in computed_items
        ]
    )

    if payments_data:
        SalePayment.objects.bulk_create(
            [
                SalePayment(
                    sale=sale,
                    method=p["method"],
                    amount=_q(p["amount"]),
                    reference_no=p.get("reference_no", ""),
                )
                for p in payments_data
            ]
        )

    if sale_status == Sale.Status.COMPLETED:
        has_discrepancy = False
        # Lock variants in deterministic order to avoid deadlocks
        for item in sorted(computed_items, key=lambda x: str(x["variant"].id)):
            movement = adjust_stock(
                branch=branch,
                variant=item["variant"],
                quantity_change=-item["quantity"],
                movement_type=StockMovement.MovementType.SALE_OUT,
                user=user,
                reference_id=sale.invoice_number,
                notes=f"Sale {sale.invoice_number}",
                allow_negative=is_offline_synced,
            )
            if movement.balance_after < 0:
                has_discrepancy = True

        if has_discrepancy:
            sale.has_stock_discrepancy = True
            sale.save(update_fields=["has_stock_discrepancy", "updated_at"])

        if customer is not None and due_amount > Decimal("0.00"):
            locked_customer = Customer.objects.select_for_update().get(pk=customer.pk)
            locked_customer.credit_balance = _q(locked_customer.credit_balance + due_amount)
            locked_customer.save(update_fields=["credit_balance", "updated_at"])

        if locked_field_order is not None:
            locked_field_order.status = FieldOrder.Status.FULFILLED
            locked_field_order.is_dismissed_from_display = True
            locked_field_order.save(
                update_fields=["status", "is_dismissed_from_display", "updated_at"]
            )

        post_sale_entry(sale, user)

        cust_label = customer.name if customer is not None else "Walk-in Customer"
        outlet_label = f" → {outlet.name}" if outlet is not None else ""
        ref_no = sale.chalan_number or sale.invoice_number
        log_activity(
            actor=user,
            category=ActivityLog.Category.SALE_CHALAN,
            action="Chalan Dispatched" if sale_type == Sale.SaleType.WHOLESALE else "Sale Completed",
            description=(
                f"{sale_type.title()} sale {sale.invoice_number} (Chalan {ref_no}) "
                f"for {cust_label}{outlet_label} — Total ৳{total_amount:.2f}, Due ৳{due_amount:.2f}"
            ),
            reference_number=ref_no,
            metadata={
                "sale_id": str(sale.id),
                "invoice_number": sale.invoice_number,
                "chalan_number": sale.chalan_number,
                "total_amount": f"{total_amount:.2f}",
            },
        )

    return (
        Sale.objects.select_related(
            "branch",
            "shift",
            "customer",
            "outlet",
            "cashier__user",
            "field_order",
            "order_taker__user",
            "packer__user",
            "delivery_staff__user",
        )
        .prefetch_related("items__variant__product", "payments", "top_sheet_items__top_sheet")
        .get(pk=sale.pk)
    )


def generate_top_sheet_number(submit_date=None) -> str:
    dt = submit_date or timezone.localdate()
    prefix = f"TS-{dt.strftime('%Y%m%d')}-"
    last_ts = (
        TopSheet.objects.filter(top_sheet_number__startswith=prefix)
        .order_by("-top_sheet_number")
        .values_list("top_sheet_number", flat=True)
        .first()
    )
    next_seq = 1
    if last_ts:
        suffix = last_ts[len(prefix):]
        if suffix.isdigit():
            next_seq = int(suffix) + 1
    return f"{prefix}{next_seq:04d}"


@transaction.atomic
def record_grn(
    sale: Sale,
    grn_number: str,
    grn_received_amount: Decimal | None = None,
    po_number: str = "",
    grn_notes: str = "",
    restock_shortage: bool = False,
    returned_items: list[dict] | None = None,
    user=None,
) -> Sale:
    """
    Record buyer GRN reconciliation against a Sale/Chalan atomically:
      - Original sale.total_amount and SaleItem quantities are NEVER overwritten.
      - Computes grn_discrepancy_amount = max(total_amount - grn_received_amount, 0).
      - Sets grn_status = DISCREPANCY if discrepancy > 0 else RECEIVED.
      - If discrepancy > 0 (and not previously adjusted), reduces sale.due_amount and
        customer.credit_balance by discrepancy and posts balanced Journal Entry
        (Debit 4100 Sales Returns/Allowance, Credit 1100 Accounts Receivable).
      - If restock_shortage=True and returned_items are provided, restocks each
        returned_qty back into Warehouse BranchStock with RETURN_IN StockMovement.
    """
    locked_sale = (
        Sale.objects.select_for_update(of=("self",))
        .select_related("branch", "customer")
        .get(pk=sale.pk)
    )
    cleaned_grn = (grn_number or "").strip()
    if not cleaned_grn:
        raise ValueError("GRN number is required.")

    received_amt = (
        _q(grn_received_amount)
        if grn_received_amount is not None
        else _q(locked_sale.total_amount)
    )
    if received_amt < Decimal("0.00"):
        raise ValueError("GRN received amount cannot be negative.")

    prev_discrepancy = _q(locked_sale.grn_discrepancy_amount)
    discrepancy = _q(max(Decimal("0.00"), locked_sale.total_amount - received_amt))

    locked_sale.grn_number = cleaned_grn
    locked_sale.grn_received_date = timezone.localdate()
    locked_sale.grn_received_amount = received_amt
    locked_sale.grn_discrepancy_amount = discrepancy
    locked_sale.grn_status = (
        Sale.GrnStatus.DISCREPANCY
        if discrepancy > Decimal("0.00")
        else Sale.GrnStatus.RECEIVED
    )
    if po_number is not None and po_number.strip():
        locked_sale.po_number = po_number.strip()
    if grn_notes is not None:
        locked_sale.grn_notes = grn_notes.strip()

    update_fields = [
        "grn_number",
        "grn_received_date",
        "grn_received_amount",
        "grn_discrepancy_amount",
        "grn_status",
        "po_number",
        "grn_notes",
        "updated_at",
    ]

    if discrepancy > Decimal("0.00") and prev_discrepancy == Decimal("0.00"):
        locked_sale.due_amount = _q(max(Decimal("0.00"), locked_sale.due_amount - discrepancy))
        update_fields.append("due_amount")

        if locked_sale.customer_id:
            locked_customer = Customer.objects.select_for_update().get(pk=locked_sale.customer_id)
            locked_customer.credit_balance = _q(
                max(Decimal("0.00"), locked_customer.credit_balance - discrepancy)
            )
            locked_customer.save(update_fields=["credit_balance", "updated_at"])

        locked_sale.save(update_fields=update_fields)
        post_grn_discrepancy_entry(locked_sale, discrepancy, user)
    else:
        locked_sale.save(update_fields=update_fields)

    # Optional short-receive returned items -> quarantine in SaleReturn (PENDING_INSPECTION)
    # CRITICAL RULE: Never add returned quantities back to BranchStock until inspected & confirmed!
    if restock_shortage and returned_items:
        sale_items_by_id = {
            si.id: si for si in locked_sale.items.select_related("variant")
        }
        qty_by_sale_item: dict = defaultdict(int)
        for entry in returned_items:
            si_id = entry["sale_item_id"]
            qty = int(entry["returned_qty"])
            if qty <= 0:
                continue
            if si_id not in sale_items_by_id:
                raise ValueError(
                    f"Sale item {si_id} does not belong to chalan {locked_sale.chalan_number or locked_sale.invoice_number}."
                )
            qty_by_sale_item[si_id] += qty

        warehouse_branch = locked_sale.branch or get_default_warehouse()
        if warehouse_branch is None:
            raise ValueError("No default warehouse configured for returned items inspection.")

        chalan_ref = locked_sale.chalan_number or locked_sale.invoice_number
        quarantine_rows = []
        total_return_val = Decimal("0.00")
        for si_id, total_ret_qty in qty_by_sale_item.items():
            si = sale_items_by_id[si_id]
            if total_ret_qty > si.quantity:
                raise ValueError(
                    f"Returned quantity ({total_ret_qty}) for {si.variant.sku} cannot exceed dispatched quantity ({si.quantity})."
                )
            unit_refund = _q(si.line_total / Decimal(si.quantity))
            row_refund = _q(unit_refund * total_ret_qty)
            total_return_val += row_refund
            quarantine_rows.append((si.variant, total_ret_qty, row_refund))

        if quarantine_rows:
            processed_by = get_or_create_staff_profile(user) if user else None
            grn_ret = SaleReturn.objects.create(
                original_sale=locked_sale,
                branch=warehouse_branch,
                processed_by=processed_by,
                return_type=SaleReturn.ReturnType.REFUND,
                total_refund_amount=_q(total_return_val),
                reason=f"GRN Short-Receive Return - Chalan {chalan_ref}"
                + (f": {grn_notes.strip()}" if grn_notes and grn_notes.strip() else ""),
                inspection_status=SaleReturn.InspectionStatus.PENDING_INSPECTION,
            )
            SaleReturnItem.objects.bulk_create(
                [
                    SaleReturnItem(
                        sale_return=grn_ret,
                        variant=variant,
                        quantity=ret_qty,
                        approved_restock_qty=0,
                        damaged_qty=0,
                        refund_amount=row_refund,
                    )
                    for variant, ret_qty, row_refund in quarantine_rows
                ]
            )
            total_q_units = sum(r[1] for r in quarantine_rows)
            create_notification(
                notification_type=Notification.NotificationType.RETURN_PENDING,
                title=f"GRN Return Pending Check: {grn_ret.return_number}",
                message=(
                    f"{total_q_units} returned unit(s) from Chalan {chalan_ref} "
                    f"are held in quarantine pending warehouse inspection."
                ),
                reference_type="SALE_RETURN",
                reference_id=str(grn_ret.id),
                link_url="/returns",
                created_for_roles=["SUPERADMIN", "ADMIN", "MANAGER"],
            )
            log_activity(
                actor=user,
                category=ActivityLog.Category.RETURN,
                action="GRN Short-Receive Return Quarantined",
                description=(
                    f"Logged {grn_ret.return_number} ({total_q_units} units) from GRN {cleaned_grn} "
                    f"on Chalan {chalan_ref} — held pending inspection."
                ),
                reference_number=grn_ret.return_number,
                metadata={"sale_id": str(locked_sale.id), "chalan_number": chalan_ref},
            )

    chalan_label = locked_sale.chalan_number or locked_sale.invoice_number
    log_activity(
        actor=user,
        category=ActivityLog.Category.GRN,
        action="GRN Recorded",
        description=(
            f"Recorded GRN {cleaned_grn} for {chalan_label}: "
            f"Received ৳{received_amt:.2f} (Original ৳{locked_sale.total_amount:.2f}, "
            f"Discrepancy ৳{discrepancy:.2f})"
        ),
        reference_number=cleaned_grn,
        metadata={
            "sale_id": str(locked_sale.id),
            "chalan_number": chalan_label,
            "grn_status": locked_sale.grn_status,
        },
    )

    return (
        Sale.objects.select_related(
            "branch",
            "shift",
            "customer",
            "outlet",
            "cashier__user",
            "field_order",
            "order_taker__user",
            "packer__user",
            "delivery_staff__user",
        )
        .prefetch_related("items__variant__product", "payments", "top_sheet_items__top_sheet")
        .get(pk=locked_sale.pk)
    )


@transaction.atomic
def create_top_sheet(
    customer: Customer,
    sale_ids: list,
    submit_date=None,
    notes: str = "",
    user=None,
) -> TopSheet:
    """
    Bundle selected Chalans for a B2B customer into a TopSheet for head-office bill submission.
    """
    unique_ids = list(dict.fromkeys(sale_ids))
    if not unique_ids:
        raise ValueError("Select at least one chalan to include in the Top Sheet.")

    sales = list(
        Sale.objects.select_for_update(of=("self",))
        .select_related("customer", "outlet")
        .filter(id__in=unique_ids)
    )
    if len(sales) != len(unique_ids):
        raise ValueError("One or more selected chalans could not be found.")

    sale_by_id = {s.id: s for s in sales}
    ordered_sales = [sale_by_id[sid] for sid in unique_ids]

    for s in ordered_sales:
        if s.customer_id != customer.id:
            raise ValueError(
                f"Chalan {s.chalan_number or s.invoice_number} does not belong to {customer.name}."
            )
        if s.status != Sale.Status.COMPLETED:
            raise ValueError(
                f"Chalan {s.chalan_number or s.invoice_number} is {s.status} and cannot be submitted."
            )
        if s.bill_submission_status == Sale.BillSubmissionStatus.SUBMITTED:
            raise ValueError(
                f"Chalan {s.chalan_number or s.invoice_number} is already actively submitted in a Top Sheet."
            )
        if TopSheetItem.objects.filter(sale=s, status=TopSheetItem.Status.SUBMITTED).exists():
            raise ValueError(
                f"Chalan {s.chalan_number or s.invoice_number} already has an active Top Sheet item."
            )

    resolved_submit_date = submit_date or timezone.localdate()
    total_chalan = _q(sum((s.total_amount for s in ordered_sales), Decimal("0.00")))
    total_grn = _q(
        sum(
            (
                s.grn_received_amount if s.grn_received_amount is not None else s.total_amount
                for s in ordered_sales
            ),
            Decimal("0.00"),
        )
    )

    top_sheet = None
    for _ in range(5):
        ts_number = generate_top_sheet_number(resolved_submit_date)
        try:
            with transaction.atomic():
                top_sheet = TopSheet.objects.create(
                    top_sheet_number=ts_number,
                    customer=customer,
                    submit_date=resolved_submit_date,
                    status=TopSheet.Status.SUBMITTED,
                    total_chalan_amount=total_chalan,
                    total_grn_amount=total_grn,
                    notes=(notes or "").strip(),
                    created_by=user,
                )
            break
        except IntegrityError:
            continue

    if top_sheet is None:
        raise ValueError("Unable to generate a unique Top Sheet number. Please retry.")

    TopSheetItem.objects.bulk_create(
        [
            TopSheetItem(
                top_sheet=top_sheet,
                sale=s,
                status=TopSheetItem.Status.SUBMITTED,
            )
            for s in ordered_sales
        ]
    )

    for s in ordered_sales:
        s.bill_submission_status = Sale.BillSubmissionStatus.SUBMITTED
        s.bill_submitted_date = resolved_submit_date
        s.save(update_fields=["bill_submission_status", "bill_submitted_date", "updated_at"])

    log_activity(
        actor=user,
        category=ActivityLog.Category.GRN,
        action="Top Sheet Created",
        description=(
            f"Created Top Sheet {top_sheet.top_sheet_number} for {customer.name} "
            f"with {len(ordered_sales)} chalan(s), payable ৳{total_grn:.2f}"
        ),
        reference_number=top_sheet.top_sheet_number,
        metadata={"top_sheet_id": str(top_sheet.id), "chalan_count": len(ordered_sales)},
    )

    return (
        TopSheet.objects.select_related("customer", "created_by")
        .prefetch_related("items__sale__outlet")
        .get(pk=top_sheet.pk)
    )


@transaction.atomic
def cancel_top_sheet_item(
    item: TopSheetItem,
    reason: str = "",
    user=None,
) -> TopSheet:
    """
    Mark a specific TopSheetItem as RETURNED_CANCELLED when head office returns/rejects a bill,
    freeing that Sale/Chalan to be re-submitted in a future Top Sheet.
    """
    locked_item = (
        TopSheetItem.objects.select_for_update(of=("self",))
        .select_related("top_sheet", "sale")
        .get(pk=item.pk)
    )
    if locked_item.status == TopSheetItem.Status.RETURNED_CANCELLED:
        raise ValueError("This chalan item has already been marked as returned/cancelled.")

    locked_sheet = TopSheet.objects.select_for_update().get(pk=locked_item.top_sheet_id)
    locked_sale = Sale.objects.select_for_update(of=("self",)).get(pk=locked_item.sale_id)

    locked_item.status = TopSheetItem.Status.RETURNED_CANCELLED
    locked_item.returned_reason = (reason or "").strip()
    locked_item.returned_at = timezone.now()
    locked_item.save(update_fields=["status", "returned_reason", "returned_at", "updated_at"])

    locked_sale.bill_submission_status = Sale.BillSubmissionStatus.RETURNED
    locked_sale.bill_submitted_date = None
    locked_sale.save(
        update_fields=["bill_submission_status", "bill_submitted_date", "updated_at"]
    )

    active_items = list(
        locked_sheet.items.select_related("sale").filter(status=TopSheetItem.Status.SUBMITTED)
    )
    locked_sheet.total_chalan_amount = _q(
        sum((i.sale.total_amount for i in active_items), Decimal("0.00"))
    )
    locked_sheet.total_grn_amount = _q(
        sum(
            (
                i.sale.grn_received_amount
                if i.sale.grn_received_amount is not None
                else i.sale.total_amount
                for i in active_items
            ),
            Decimal("0.00"),
        )
    )
    if not active_items:
        locked_sheet.status = TopSheet.Status.RETURNED
    locked_sheet.save(
        update_fields=["total_chalan_amount", "total_grn_amount", "status", "updated_at"]
    )

    chalan_ref = locked_sale.chalan_number or locked_sale.invoice_number
    log_activity(
        actor=user,
        category=ActivityLog.Category.GRN,
        action="Top Sheet Item Returned",
        description=(
            f"Marked {chalan_ref} as returned/cancelled on {locked_sheet.top_sheet_number}"
            + (f" ({reason})" if reason else "")
        ),
        reference_number=locked_sheet.top_sheet_number,
        metadata={"sale_id": str(locked_sale.id), "chalan_number": chalan_ref},
    )

    return (
        TopSheet.objects.select_related("customer", "created_by")
        .prefetch_related("items__sale__outlet")
        .get(pk=locked_sheet.pk)
    )


@transaction.atomic
def record_customer_payment(validated_data: dict, user) -> CustomerPayment:
    """
    Record a B2B due / installment payment atomically:
      - Generates receipt_number (PAY-YYYYMMDD-XXXX)
      - Reduces customer.credit_balance
      - Updates linked sale.paid_amount & sale.due_amount if sale is provided
      - Auto-posts a balanced Journal Entry (Debit Cash/Bank, Credit 1100 Accounts Receivable)
    """
    customer = validated_data["customer"]
    sale = validated_data.get("sale")
    amount = _q(validated_data["amount"])
    method = validated_data.get("method", CustomerPayment.Method.CASH)
    reference_no = validated_data.get("reference_no", "")
    payment_date = validated_data.get("payment_date") or timezone.localdate()
    notes = validated_data.get("notes", "")

    if amount <= Decimal("0.00"):
        raise ValueError("Payment amount must be greater than zero.")

    locked_customer = Customer.objects.select_for_update().get(pk=customer.pk)

    locked_sale = None
    if sale is not None:
        locked_sale = (
            Sale.objects.select_for_update(of=("self",))
            .select_related("branch")
            .get(pk=sale.pk)
        )
        if locked_sale.customer_id and locked_sale.customer_id != locked_customer.id:
            raise ValueError("Linked invoice does not belong to the selected customer.")

    payment = None
    for _ in range(5):
        receipt_number = validated_data.get("receipt_number") or generate_payment_receipt_number(payment_date)
        try:
            with transaction.atomic():
                payment = CustomerPayment.objects.create(
                    receipt_number=receipt_number,
                    customer=locked_customer,
                    sale=locked_sale,
                    amount=amount,
                    method=method,
                    reference_no=reference_no,
                    payment_date=payment_date,
                    notes=notes,
                    received_by=user,
                )
            break
        except IntegrityError:
            if validated_data.get("receipt_number"):
                raise ValueError(f"Payment receipt {receipt_number} already exists.")

    if payment is None:
        raise ValueError("Unable to generate a unique receipt number. Please retry.")

    locked_customer.credit_balance = _q(
        max(Decimal("0.00"), locked_customer.credit_balance - amount)
    )
    locked_customer.save(update_fields=["credit_balance", "updated_at"])

    if locked_sale is not None:
        locked_sale.paid_amount = _q(locked_sale.paid_amount + amount)
        locked_sale.due_amount = _q(
            max(Decimal("0.00"), locked_sale.total_amount - locked_sale.paid_amount)
        )
        locked_sale.save(update_fields=["paid_amount", "due_amount", "updated_at"])

    post_customer_payment_entry(payment, user)

    log_activity(
        actor=user,
        category=ActivityLog.Category.PAYMENT,
        action="Customer Payment Collected",
        description=(
            f"Collected ৳{amount:.2f} via {method} from {locked_customer.name}"
            + (f" for {locked_sale.invoice_number}" if locked_sale else "")
        ),
        reference_number=payment.receipt_number,
        metadata={
            "payment_id": str(payment.id),
            "customer": locked_customer.name,
            "amount": f"{amount:.2f}",
            "method": method,
        },
    )

    return CustomerPayment.objects.select_related(
        "customer", "sale", "received_by"
    ).get(pk=payment.pk)


@transaction.atomic
def void_sale(sale: Sale, user, reason: str = "") -> Sale:
    locked_sale = (
        Sale.objects.select_for_update(of=("self",))
        .select_related("branch", "customer")
        .get(pk=sale.pk)
    )
    if locked_sale.status not in (Sale.Status.COMPLETED, Sale.Status.HOLD):
        raise ValueError(
            f"Only COMPLETED or HOLD sales can be voided (current status: {locked_sale.status})."
        )

    was_completed = locked_sale.status == Sale.Status.COMPLETED
    if was_completed:
        items = list(locked_sale.items.select_related("variant").order_by("variant_id"))
        for item in items:
            adjust_stock(
                branch=locked_sale.branch,
                variant=item.variant,
                quantity_change=item.quantity,
                movement_type=StockMovement.MovementType.RETURN_IN,
                user=user,
                reference_id=locked_sale.invoice_number,
                notes=f"Voided sale {locked_sale.invoice_number}" + (f": {reason}" if reason else ""),
            )

    locked_sale.status = Sale.Status.VOID
    if reason:
        void_note = f"VOID: {reason}"
        locked_sale.notes = f"{locked_sale.notes}\n{void_note}".strip() if locked_sale.notes else void_note
    locked_sale.save(update_fields=["status", "notes", "updated_at"])
    return locked_sale


@transaction.atomic
def process_sale_return(
    original_sale: Sale,
    items_data: list[dict],
    return_type: str,
    reason: str,
    user,
) -> SaleReturn:
    """
    Create SaleReturn + SaleReturnItems atomically and restock returned items (RETURN_IN).
    Validates that returned quantities do not exceed originally purchased quantities.
    """
    locked_sale = (
        Sale.objects.select_for_update()
        .select_related("branch")
        .get(pk=original_sale.pk)
    )
    if locked_sale.status not in (Sale.Status.COMPLETED, Sale.Status.RETURNED):
        raise ValueError(
            f"Cannot process return for sale with status {locked_sale.status}."
        )

    if not items_data:
        raise ValueError("At least one return item is required.")

    valid_return_types = {choice[0] for choice in SaleReturn.ReturnType.choices}
    if return_type not in valid_return_types:
        raise ValueError(f"Invalid return_type: {return_type}")

    sold_by_variant: dict = defaultdict(int)
    line_total_by_variant: dict = defaultdict(Decimal)
    for si in locked_sale.items.select_related("variant"):
        sold_by_variant[si.variant_id] += si.quantity
        line_total_by_variant[si.variant_id] += si.line_total

    already_returned: dict = defaultdict(int)
    for prev_item in SaleReturnItem.objects.filter(sale_return__original_sale=locked_sale):
        already_returned[prev_item.variant_id] += prev_item.quantity

    requested_by_variant: dict = defaultdict(int)
    prepared_items = []
    total_refund = Decimal("0.00")

    for raw_item in items_data:
        variant = raw_item["variant"]
        qty = int(raw_item["quantity"])
        if qty <= 0:
            raise ValueError("Return quantity must be positive.")

        requested_by_variant[variant.id] += qty
        max_returnable = sold_by_variant.get(variant.id, 0) - already_returned.get(variant.id, 0)
        if requested_by_variant[variant.id] > max_returnable:
            raise ValueError(
                f"Cannot return {requested_by_variant[variant.id]} of {variant.sku}; "
                f"maximum returnable quantity is {max_returnable}."
            )

        if raw_item.get("refund_amount") is not None:
            refund_amt = _q(raw_item["refund_amount"])
        else:
            avg_unit = line_total_by_variant[variant.id] / Decimal(sold_by_variant[variant.id])
            refund_amt = _q(avg_unit * qty)

        total_refund += refund_amt
        prepared_items.append(
            {
                "variant": variant,
                "quantity": qty,
                "refund_amount": refund_amt,
            }
        )

    total_refund = _q(total_refund)
    processed_by = get_or_create_staff_profile(user)

    sale_return = SaleReturn.objects.create(
        original_sale=locked_sale,
        branch=locked_sale.branch,
        processed_by=processed_by,
        return_type=return_type,
        total_refund_amount=total_refund,
        reason=reason or "",
        inspection_status=SaleReturn.InspectionStatus.PENDING_INSPECTION,
    )

    SaleReturnItem.objects.bulk_create(
        [
            SaleReturnItem(
                sale_return=sale_return,
                variant=item["variant"],
                quantity=item["quantity"],
                approved_restock_qty=0,
                damaged_qty=0,
                refund_amount=item["refund_amount"],
            )
            for item in prepared_items
        ]
    )

    # CRITICAL RULE: Returned items are held in quarantine (PENDING_INSPECTION) and
    # NOT added back to BranchStock until warehouse inspection confirms restock!
    total_qty = sum(item["quantity"] for item in prepared_items)
    create_notification(
        notification_type=Notification.NotificationType.RETURN_PENDING,
        title=f"Return Pending Inspection: {sale_return.return_number}",
        message=(
            f"{total_qty} returned unit(s) from {locked_sale.chalan_number or locked_sale.invoice_number} "
            f"are held in quarantine pending warehouse inspection."
        ),
        reference_type="SALE_RETURN",
        reference_id=str(sale_return.id),
        link_url="/returns",
        created_for_roles=["SUPERADMIN", "ADMIN", "MANAGER"],
    )
    log_activity(
        actor=user,
        category=ActivityLog.Category.RETURN,
        action="Return Logged (Pending Inspection)",
        description=(
            f"Created return {sale_return.return_number} ({total_qty} units, ৳{total_refund:.2f}) "
            f"for {locked_sale.invoice_number} — held pending inspection."
        ),
        reference_number=sale_return.return_number,
        metadata={
            "return_id": str(sale_return.id),
            "original_invoice": locked_sale.invoice_number,
            "quantity": total_qty,
        },
    )

    # Mark original sale as RETURNED when all sold units have been returned
    fully_returned = all(
        already_returned.get(vid, 0) + requested_by_variant.get(vid, 0) >= sold_qty
        for vid, sold_qty in sold_by_variant.items()
    )
    if fully_returned and locked_sale.status != Sale.Status.RETURNED:
        locked_sale.status = Sale.Status.RETURNED
        locked_sale.save(update_fields=["status", "updated_at"])

    post_return_entry(sale_return, user)

    return (
        SaleReturn.objects.select_related(
            "original_sale",
            "original_sale__customer",
            "original_sale__outlet",
            "branch",
            "processed_by__user",
            "inspected_by",
        )
        .prefetch_related("items__variant__product")
        .get(pk=sale_return.pk)
    )


@transaction.atomic
def confirm_return_restock(
    sale_return: SaleReturn,
    items_data: list[dict] | None,
    inspection_notes: str,
    user,
) -> SaleReturn:
    """
    Inspect a PENDING_INSPECTION SaleReturn and add ONLY approved_restock_qty back
    into CottonKing's warehouse BranchStock via RETURN_IN StockMovement.
    """
    locked_return = (
        SaleReturn.objects.select_for_update(of=("self",))
        .select_related("original_sale", "branch")
        .get(pk=sale_return.pk)
    )
    if locked_return.inspection_status != SaleReturn.InspectionStatus.PENDING_INSPECTION:
        raise ValueError(
            f"Return {locked_return.return_number} has already been inspected "
            f"(status: {locked_return.inspection_status})."
        )

    return_items = list(locked_return.items.select_related("variant").order_by("variant_id"))
    if not return_items:
        raise ValueError("Cannot inspect a return with no items.")

    items_by_id = {item.id: item for item in return_items}
    inspection_map: dict = {}

    if items_data:
        for row in items_data:
            item_id = row["item_id"]
            if item_id not in items_by_id:
                raise ValueError(f"Return item {item_id} does not belong to {locked_return.return_number}.")
            approved = int(row.get("approved_restock_qty", 0))
            damaged = int(row.get("damaged_qty", 0))
            item_obj = items_by_id[item_id]
            if approved < 0 or damaged < 0:
                raise ValueError("Approved and damaged quantities must be non-negative.")
            if approved + damaged > item_obj.quantity:
                raise ValueError(
                    f"Approved ({approved}) + Damaged ({damaged}) exceeds returned quantity "
                    f"({item_obj.quantity}) for {item_obj.variant.sku}."
                )
            inspection_map[item_id] = (approved, damaged)
    else:
        for item_obj in return_items:
            inspection_map[item_obj.id] = (item_obj.quantity, 0)

    warehouse_branch = locked_return.branch or get_default_warehouse()
    if warehouse_branch is None:
        raise ValueError("No default warehouse configured to restock returned items.")

    total_restocked = 0
    total_damaged = 0
    for item_obj in return_items:
        approved, damaged = inspection_map.get(item_obj.id, (0, item_obj.quantity))
        item_obj.approved_restock_qty = approved
        item_obj.damaged_qty = damaged
        item_obj.save(update_fields=["approved_restock_qty", "damaged_qty", "updated_at"])

        total_restocked += approved
        total_damaged += damaged
        if approved > 0:
            adjust_stock(
                branch=warehouse_branch,
                variant=item_obj.variant,
                quantity_change=approved,
                movement_type=StockMovement.MovementType.RETURN_IN,
                user=user,
                reference_id=locked_return.return_number,
                notes=(
                    f"Return Inspected & Restocked ({locked_return.return_number} / "
                    f"{locked_return.original_sale.chalan_number or locked_return.original_sale.invoice_number})"
                    + (f": {inspection_notes.strip()}" if inspection_notes and inspection_notes.strip() else "")
                ),
            )

    locked_return.inspection_status = SaleReturn.InspectionStatus.CONFIRMED_RESTOCKED
    locked_return.inspected_by = user
    locked_return.inspected_at = timezone.now()
    locked_return.inspection_notes = (inspection_notes or "").strip()
    locked_return.save(
        update_fields=[
            "inspection_status",
            "inspected_by",
            "inspected_at",
            "inspection_notes",
            "updated_at",
        ]
    )

    log_activity(
        actor=user,
        category=ActivityLog.Category.RETURN,
        action="Return Confirmed & Restocked",
        description=(
            f"Inspected {locked_return.return_number}: restocked {total_restocked} good unit(s) "
            f"to warehouse, marked {total_damaged} unit(s) damaged."
        ),
        reference_number=locked_return.return_number,
        metadata={
            "return_id": str(locked_return.id),
            "restocked_qty": total_restocked,
            "damaged_qty": total_damaged,
        },
    )

    return (
        SaleReturn.objects.select_related(
            "original_sale",
            "original_sale__customer",
            "original_sale__outlet",
            "branch",
            "processed_by__user",
            "inspected_by",
        )
        .prefetch_related("items__variant__product")
        .get(pk=locked_return.pk)
    )


@transaction.atomic
def reject_return_damaged(
    sale_return: SaleReturn,
    inspection_notes: str,
    user,
) -> SaleReturn:
    """
    Mark a PENDING_INSPECTION SaleReturn as REJECTED_DAMAGED (0 units added to sellable stock).
    """
    locked_return = (
        SaleReturn.objects.select_for_update(of=("self",))
        .select_related("original_sale", "branch")
        .get(pk=sale_return.pk)
    )
    if locked_return.inspection_status != SaleReturn.InspectionStatus.PENDING_INSPECTION:
        raise ValueError(
            f"Return {locked_return.return_number} has already been inspected "
            f"(status: {locked_return.inspection_status})."
        )

    total_damaged = 0
    for item_obj in locked_return.items.all():
        item_obj.approved_restock_qty = 0
        item_obj.damaged_qty = item_obj.quantity
        item_obj.save(update_fields=["approved_restock_qty", "damaged_qty", "updated_at"])
        total_damaged += item_obj.quantity

    locked_return.inspection_status = SaleReturn.InspectionStatus.REJECTED_DAMAGED
    locked_return.inspected_by = user
    locked_return.inspected_at = timezone.now()
    locked_return.inspection_notes = (inspection_notes or "").strip()
    locked_return.save(
        update_fields=[
            "inspection_status",
            "inspected_by",
            "inspected_at",
            "inspection_notes",
            "updated_at",
        ]
    )

    log_activity(
        actor=user,
        category=ActivityLog.Category.RETURN,
        action="Return Rejected (Damaged)",
        description=(
            f"Marked {locked_return.return_number} ({total_damaged} unit(s)) as damaged/rejected — "
            f"0 units added to sellable warehouse stock."
            + (f" Notes: {locked_return.inspection_notes}" if locked_return.inspection_notes else "")
        ),
        reference_number=locked_return.return_number,
        metadata={"return_id": str(locked_return.id), "damaged_qty": total_damaged},
    )

    return (
        SaleReturn.objects.select_related(
            "original_sale",
            "original_sale__customer",
            "original_sale__outlet",
            "branch",
            "processed_by__user",
            "inspected_by",
        )
        .prefetch_related("items__variant__product")
        .get(pk=locked_return.pk)
    )

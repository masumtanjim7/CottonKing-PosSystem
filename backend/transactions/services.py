from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP

from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.utils import timezone

from accounting.services import (
    post_customer_payment_entry,
    post_purchase_entry,
    post_return_entry,
    post_sale_entry,
)
from core.models import get_default_warehouse
from core.permissions import get_or_create_staff_profile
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
        .prefetch_related("items__variant__product", "payments")
        .get(pk=sale.pk)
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
    )

    SaleReturnItem.objects.bulk_create(
        [
            SaleReturnItem(
                sale_return=sale_return,
                variant=item["variant"],
                quantity=item["quantity"],
                refund_amount=item["refund_amount"],
            )
            for item in prepared_items
        ]
    )

    for item in sorted(prepared_items, key=lambda x: str(x["variant"].id)):
        adjust_stock(
            branch=locked_sale.branch,
            variant=item["variant"],
            quantity_change=item["quantity"],
            movement_type=StockMovement.MovementType.RETURN_IN,
            user=user,
            reference_id=sale_return.return_number,
            notes=f"Return {sale_return.return_number} for {locked_sale.invoice_number}"
            + (f": {reason}" if reason else ""),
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
        SaleReturn.objects.select_related("original_sale", "branch", "processed_by__user")
        .prefetch_related("items__variant__product")
        .get(pk=sale_return.pk)
    )

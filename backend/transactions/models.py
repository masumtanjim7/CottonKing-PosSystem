import uuid
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.validators import MinValueValidator
from django.db import models
from django.utils import timezone

from core.models import TimeStampedModel, get_default_warehouse

User = get_user_model()


def generate_purchase_number() -> str:
    date_part = timezone.localdate().strftime("%Y%m%d")
    suffix = uuid.uuid4().hex[:6].upper()
    return f"PO-{date_part}-{suffix}"


def generate_return_number() -> str:
    date_part = timezone.localdate().strftime("%Y%m%d")
    suffix = uuid.uuid4().hex[:6].upper()
    return f"RET-{date_part}-{suffix}"


def generate_fallback_order_number() -> str:
    date_part = timezone.localdate().strftime("%Y%m%d")
    suffix = uuid.uuid4().hex[:6].upper()
    return f"ORD-{date_part}-{suffix}"


def generate_fallback_top_sheet_number() -> str:
    date_part = timezone.localdate().strftime("%Y%m%d")
    suffix = uuid.uuid4().hex[:6].upper()
    return f"TS-{date_part}-{suffix}"


class CashRegisterShift(TimeStampedModel):
    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        CLOSED = "CLOSED", "Closed"

    branch = models.ForeignKey(
        "core.Branch",
        on_delete=models.PROTECT,
        related_name="shifts",
    )
    cashier = models.ForeignKey(
        "core.StaffProfile",
        on_delete=models.PROTECT,
        related_name="shifts",
    )
    opening_cash = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    expected_cash = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    actual_closing_cash = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
    )
    discrepancy = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.OPEN,
        db_index=True,
    )
    opened_at = models.DateTimeField(auto_now_add=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ["-opened_at"]

    def save(self, *args, **kwargs):
        if not self.branch_id:
            default_wh = get_default_warehouse()
            if default_wh is not None:
                self.branch = default_wh
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"Shift {self.branch.code} | {self.cashier.user.username} [{self.status}]"


class Purchase(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        RECEIVED = "RECEIVED", "Received"
        CANCELLED = "CANCELLED", "Cancelled"

    class PaymentStatus(models.TextChoices):
        UNPAID = "UNPAID", "Unpaid"
        PARTIAL = "PARTIAL", "Partial"
        PAID = "PAID", "Paid"

    purchase_number = models.CharField(
        max_length=50,
        unique=True,
        default=generate_purchase_number,
    )
    branch = models.ForeignKey(
        "core.Branch",
        on_delete=models.PROTECT,
        related_name="purchases",
    )
    vendor = models.ForeignKey(
        "parties.Vendor",
        on_delete=models.PROTECT,
        related_name="purchases",
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.DRAFT,
        db_index=True,
    )
    subtotal = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    discount_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    tax_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    total_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    paid_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    payment_status = models.CharField(
        max_length=20,
        choices=PaymentStatus.choices,
        default=PaymentStatus.UNPAID,
    )
    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_purchases",
    )

    class Meta:
        ordering = ["-created_at"]

    def save(self, *args, **kwargs):
        if not self.purchase_number:
            self.purchase_number = generate_purchase_number()
        if not self.branch_id:
            default_wh = get_default_warehouse()
            if default_wh is not None:
                self.branch = default_wh
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"{self.purchase_number} ({self.vendor.name}) [{self.status}]"


class PurchaseItem(TimeStampedModel):
    purchase = models.ForeignKey(
        Purchase,
        on_delete=models.CASCADE,
        related_name="items",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        on_delete=models.PROTECT,
        related_name="purchase_items",
    )
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    unit_cost = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    line_total = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )

    class Meta:
        ordering = ["created_at"]

    def __str__(self) -> str:
        return f"{self.purchase.purchase_number}: {self.variant.sku} x {self.quantity}"


class FieldOrder(TimeStampedModel):
    """B2B field / sales-rep order queued on the Central PC for Chalan processing."""

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        FULFILLED = "FULFILLED", "Fulfilled"
        CANCELLED = "CANCELLED", "Cancelled"

    order_number = models.CharField(
        max_length=32,
        unique=True,
        db_index=True,
    )
    customer = models.ForeignKey(
        "parties.Customer",
        on_delete=models.PROTECT,
        related_name="field_orders",
    )
    outlet = models.ForeignKey(
        "parties.CustomerOutlet",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="field_orders",
    )
    order_taker = models.ForeignKey(
        "core.StaffProfile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="taken_orders",
    )
    po_number = models.CharField(max_length=64, blank=True)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    is_dismissed_from_display = models.BooleanField(default=False, db_index=True)
    notes = models.TextField(blank=True)
    total_estimated_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["status", "is_dismissed_from_display", "-created_at"]),
        ]

    def save(self, *args, **kwargs):
        if not self.order_number:
            self.order_number = generate_fallback_order_number()
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        outlet_suffix = f" / {self.outlet.name}" if self.outlet_id else ""
        return f"{self.order_number} ({self.customer.name}{outlet_suffix}) [{self.status}]"


class FieldOrderItem(TimeStampedModel):
    order = models.ForeignKey(
        FieldOrder,
        on_delete=models.CASCADE,
        related_name="items",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        on_delete=models.PROTECT,
        related_name="field_order_items",
    )
    scanned_barcode = models.CharField(max_length=64, blank=True)
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    trade_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    mrp = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    line_total = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )

    class Meta:
        ordering = ["created_at"]

    def __str__(self) -> str:
        return f"{self.order.order_number}: {self.variant.sku} x {self.quantity}"


class Sale(TimeStampedModel):
    class SaleType(models.TextChoices):
        RETAIL = "RETAIL", "Retail"
        WHOLESALE = "WHOLESALE", "Wholesale"

    class Status(models.TextChoices):
        COMPLETED = "COMPLETED", "Completed"
        HOLD = "HOLD", "Hold"
        VOID = "VOID", "Void"
        RETURNED = "RETURNED", "Returned"

    class DeliveryStatus(models.TextChoices):
        PENDING = "PENDING", "Pending"
        DISPATCHED = "DISPATCHED", "Dispatched"
        DELIVERED = "DELIVERED", "Delivered"
        RETURNED = "RETURNED", "Returned"

    class GrnStatus(models.TextChoices):
        PENDING = "PENDING", "Pending"
        RECEIVED = "RECEIVED", "Received"
        DISCREPANCY = "DISCREPANCY", "Discrepancy"

    class BillSubmissionStatus(models.TextChoices):
        NOT_SUBMITTED = "NOT_SUBMITTED", "Not Submitted"
        SUBMITTED = "SUBMITTED", "Submitted"
        RETURNED = "RETURNED", "Returned"
        PAID = "PAID", "Paid"

    client_sale_uuid = models.UUIDField(
        unique=True,
        null=True,
        blank=True,
        help_text="Client-generated UUID for offline POS sync idempotency.",
    )
    invoice_number = models.CharField(
        max_length=50,
        unique=True,
        db_index=True,
    )
    branch = models.ForeignKey(
        "core.Branch",
        on_delete=models.PROTECT,
        related_name="sales",
    )
    shift = models.ForeignKey(
        CashRegisterShift,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sales",
    )
    customer = models.ForeignKey(
        "parties.Customer",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sales",
    )
    outlet = models.ForeignKey(
        "parties.CustomerOutlet",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sales",
    )
    cashier = models.ForeignKey(
        "core.StaffProfile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sales",
    )
    field_order = models.ForeignKey(
        FieldOrder,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="chalans",
    )
    po_number = models.CharField(max_length=64, blank=True, db_index=True)
    order_taker = models.ForeignKey(
        "core.StaffProfile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sales_as_order_taker",
    )
    packer = models.ForeignKey(
        "core.StaffProfile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sales_as_packer",
        help_text="Mal Namano / Packing Staff.",
    )
    delivery_staff = models.ForeignKey(
        "core.StaffProfile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sales_as_delivery_staff",
    )
    sale_type = models.CharField(
        max_length=20,
        choices=SaleType.choices,
        default=SaleType.RETAIL,
    )
    subtotal = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    discount_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    vat_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    total_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    paid_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    due_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    change_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.COMPLETED,
        db_index=True,
    )
    chalan_number = models.CharField(
        max_length=50,
        unique=True,
        null=True,
        blank=True,
        db_index=True,
    )
    delivery_status = models.CharField(
        max_length=20,
        choices=DeliveryStatus.choices,
        default=DeliveryStatus.DELIVERED,
        db_index=True,
    )
    delivery_address = models.TextField(blank=True)
    delivered_by = models.CharField(max_length=120, blank=True)
    vehicle_no = models.CharField(max_length=50, blank=True)
    grn_number = models.CharField(max_length=64, blank=True, db_index=True)
    grn_received_date = models.DateField(null=True, blank=True)
    grn_received_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Actual amount accepted by buyer on GRN; original total_amount is never overwritten.",
    )
    grn_discrepancy_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    grn_status = models.CharField(
        max_length=20,
        choices=GrnStatus.choices,
        default=GrnStatus.PENDING,
        db_index=True,
    )
    grn_notes = models.TextField(blank=True)
    bill_submission_status = models.CharField(
        max_length=20,
        choices=BillSubmissionStatus.choices,
        default=BillSubmissionStatus.NOT_SUBMITTED,
        db_index=True,
    )
    bill_submitted_date = models.DateField(null=True, blank=True)
    is_offline_synced = models.BooleanField(default=False)
    has_stock_discrepancy = models.BooleanField(default=False)
    sold_at = models.DateTimeField(default=timezone.now)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ["-sold_at", "-created_at"]
        indexes = [
            models.Index(fields=["branch", "-sold_at"]),
            models.Index(fields=["status", "-sold_at"]),
        ]

    def save(self, *args, **kwargs):
        if not self.branch_id:
            default_wh = get_default_warehouse()
            if default_wh is not None:
                self.branch = default_wh
        if self.chalan_number == "":
            self.chalan_number = None
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"{self.invoice_number} ({self.total_amount}) [{self.status}]"


class SaleItem(TimeStampedModel):
    sale = models.ForeignKey(
        Sale,
        on_delete=models.CASCADE,
        related_name="items",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        on_delete=models.PROTECT,
        related_name="sale_items",
    )
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    unit_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    discount_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    vat_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    line_total = models.DecimalField(
        max_digits=12,
        decimal_places=2,
    )

    class Meta:
        ordering = ["created_at"]

    def __str__(self) -> str:
        return f"{self.sale.invoice_number}: {self.variant.sku} x {self.quantity}"


class SalePayment(TimeStampedModel):
    class Method(models.TextChoices):
        CASH = "CASH", "Cash"
        CARD = "CARD", "Card"
        BKASH = "BKASH", "bKash"
        NAGAD = "NAGAD", "Nagad"
        ROCKET = "ROCKET", "Rocket"
        BANK_TRANSFER = "BANK_TRANSFER", "Bank Transfer"
        DUE = "DUE", "Due"

    sale = models.ForeignKey(
        Sale,
        on_delete=models.CASCADE,
        related_name="payments",
    )
    method = models.CharField(max_length=20, choices=Method.choices)
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    reference_no = models.CharField(max_length=100, blank=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self) -> str:
        return f"{self.sale.invoice_number}: {self.method} {self.amount}"


class SaleReturn(TimeStampedModel):
    class ReturnType(models.TextChoices):
        REFUND = "REFUND", "Refund"
        EXCHANGE = "EXCHANGE", "Exchange"

    class InspectionStatus(models.TextChoices):
        PENDING_INSPECTION = "PENDING_INSPECTION", "Pending Inspection"
        CONFIRMED_RESTOCKED = "CONFIRMED_RESTOCKED", "Confirmed & Restocked"
        REJECTED_DAMAGED = "REJECTED_DAMAGED", "Rejected / Damaged"

    return_number = models.CharField(
        max_length=50,
        unique=True,
        default=generate_return_number,
    )
    original_sale = models.ForeignKey(
        Sale,
        on_delete=models.PROTECT,
        related_name="returns",
    )
    branch = models.ForeignKey(
        "core.Branch",
        on_delete=models.PROTECT,
        related_name="sale_returns",
    )
    processed_by = models.ForeignKey(
        "core.StaffProfile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="processed_returns",
    )
    return_type = models.CharField(
        max_length=20,
        choices=ReturnType.choices,
        default=ReturnType.REFUND,
    )
    total_refund_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    reason = models.TextField(blank=True)
    inspection_status = models.CharField(
        max_length=24,
        choices=InspectionStatus.choices,
        default=InspectionStatus.PENDING_INSPECTION,
        db_index=True,
    )
    inspected_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="inspected_returns",
    )
    inspected_at = models.DateTimeField(null=True, blank=True)
    inspection_notes = models.TextField(blank=True)

    class Meta:
        ordering = ["-created_at"]

    def save(self, *args, **kwargs):
        if not self.return_number:
            self.return_number = generate_return_number()
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"{self.return_number} ({self.original_sale.invoice_number})"


class SaleReturnItem(TimeStampedModel):
    sale_return = models.ForeignKey(
        SaleReturn,
        on_delete=models.CASCADE,
        related_name="items",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        on_delete=models.PROTECT,
        related_name="return_items",
    )
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    approved_restock_qty = models.PositiveIntegerField(default=0)
    damaged_qty = models.PositiveIntegerField(default=0)
    refund_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )

    class Meta:
        ordering = ["created_at"]

    def __str__(self) -> str:
        return f"{self.sale_return.return_number}: {self.variant.sku} x {self.quantity}"


class CustomerPayment(TimeStampedModel):
    """B2B due / installment payment collection from wholesale & retail customers."""

    class Method(models.TextChoices):
        CASH = "CASH", "Cash"
        BANK_TRANSFER = "BANK_TRANSFER", "Bank Transfer"
        CHEQUE = "CHEQUE", "Cheque"
        BKASH = "BKASH", "bKash"
        NAGAD = "NAGAD", "Nagad"
        CARD = "CARD", "Card"

    receipt_number = models.CharField(
        max_length=50,
        unique=True,
        db_index=True,
    )
    customer = models.ForeignKey(
        "parties.Customer",
        on_delete=models.PROTECT,
        related_name="payments",
    )
    sale = models.ForeignKey(
        Sale,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="customer_payments",
    )
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    method = models.CharField(
        max_length=20,
        choices=Method.choices,
        default=Method.CASH,
    )
    reference_no = models.CharField(max_length=100, blank=True)
    payment_date = models.DateField(default=timezone.localdate, db_index=True)
    notes = models.TextField(blank=True)
    received_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="received_customer_payments",
    )

    class Meta:
        ordering = ["-payment_date", "-created_at"]

    def __str__(self) -> str:
        return f"{self.receipt_number} | {self.customer.name} ({self.amount})"


class TopSheet(TimeStampedModel):
    """B2B Bill Submission Top Sheet bundling multiple Chalans/GRNs for client Head Office."""

    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        SUBMITTED = "SUBMITTED", "Submitted"
        RETURNED = "RETURNED", "Returned"
        SETTLED = "SETTLED", "Settled"

    top_sheet_number = models.CharField(
        max_length=32,
        unique=True,
        db_index=True,
    )
    customer = models.ForeignKey(
        "parties.Customer",
        on_delete=models.PROTECT,
        related_name="top_sheets",
    )
    submit_date = models.DateField(default=timezone.localdate, db_index=True)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.SUBMITTED,
        db_index=True,
    )
    total_chalan_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    total_grn_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_top_sheets",
    )

    class Meta:
        ordering = ["-submit_date", "-created_at"]

    def save(self, *args, **kwargs):
        if not self.top_sheet_number:
            self.top_sheet_number = generate_fallback_top_sheet_number()
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"{self.top_sheet_number} | {self.customer.name} ({self.total_grn_amount})"


class TopSheetItem(TimeStampedModel):
    class Status(models.TextChoices):
        SUBMITTED = "SUBMITTED", "Submitted"
        RETURNED_CANCELLED = "RETURNED_CANCELLED", "Returned / Cancelled"

    top_sheet = models.ForeignKey(
        TopSheet,
        on_delete=models.CASCADE,
        related_name="items",
    )
    sale = models.ForeignKey(
        Sale,
        on_delete=models.PROTECT,
        related_name="top_sheet_items",
    )
    status = models.CharField(
        max_length=24,
        choices=Status.choices,
        default=Status.SUBMITTED,
    )
    returned_reason = models.CharField(max_length=255, blank=True)
    returned_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self) -> str:
        return f"{self.top_sheet.top_sheet_number}: {self.sale.chalan_number or self.sale.invoice_number} [{self.status}]"

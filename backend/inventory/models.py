import uuid

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models
from django.utils import timezone

from core.models import TimeStampedModel, get_default_warehouse

User = get_user_model()


def generate_transfer_number() -> str:
    date_part = timezone.localdate().strftime("%Y%m%d")
    suffix = uuid.uuid4().hex[:6].upper()
    return f"TRF-{date_part}-{suffix}"


class BranchStock(TimeStampedModel):
    branch = models.ForeignKey(
        "core.Branch",
        on_delete=models.CASCADE,
        related_name="stock_items",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        on_delete=models.CASCADE,
        related_name="branch_stocks",
    )
    quantity = models.IntegerField(default=0)

    class Meta:
        unique_together = ("branch", "variant")
        ordering = ["branch__code", "variant__sku"]
        verbose_name = "Branch Stock"
        verbose_name_plural = "Branch Stocks"

    def save(self, *args, **kwargs):
        if not self.branch_id:
            default_wh = get_default_warehouse()
            if default_wh is not None:
                self.branch = default_wh
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"{self.branch.code} | {self.variant.sku}: {self.quantity}"


class StockMovement(TimeStampedModel):
    """Immutable inventory audit ledger."""

    class MovementType(models.TextChoices):
        PURCHASE_IN = "PURCHASE_IN", "Purchase In"
        SALE_OUT = "SALE_OUT", "Sale Out"
        TRANSFER_IN = "TRANSFER_IN", "Transfer In"
        TRANSFER_OUT = "TRANSFER_OUT", "Transfer Out"
        ADJUSTMENT = "ADJUSTMENT", "Adjustment"
        RETURN_IN = "RETURN_IN", "Return In"

    branch = models.ForeignKey(
        "core.Branch",
        on_delete=models.PROTECT,
        related_name="stock_movements",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        on_delete=models.PROTECT,
        related_name="stock_movements",
    )
    movement_type = models.CharField(
        max_length=20,
        choices=MovementType.choices,
        db_index=True,
    )
    quantity_change = models.IntegerField()
    balance_after = models.IntegerField()
    reference_id = models.CharField(max_length=100, blank=True, db_index=True)
    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="stock_movements",
    )

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["branch", "variant", "-created_at"]),
            models.Index(fields=["movement_type", "-created_at"]),
        ]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValidationError("StockMovement records are immutable and cannot be modified.")
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        sign = "+" if self.quantity_change > 0 else ""
        return (
            f"{self.movement_type} {sign}{self.quantity_change} "
            f"({self.variant.sku} @ {self.branch.code} -> {self.balance_after})"
        )


class StockTransfer(TimeStampedModel):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        IN_TRANSIT = "IN_TRANSIT", "In Transit"
        RECEIVED = "RECEIVED", "Received"
        CANCELLED = "CANCELLED", "Cancelled"

    transfer_number = models.CharField(
        max_length=50,
        unique=True,
        default=generate_transfer_number,
    )
    from_branch = models.ForeignKey(
        "core.Branch",
        on_delete=models.PROTECT,
        related_name="outgoing_transfers",
    )
    to_branch = models.ForeignKey(
        "core.Branch",
        on_delete=models.PROTECT,
        related_name="incoming_transfers",
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_transfers",
    )
    received_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="received_transfers",
    )

    class Meta:
        ordering = ["-created_at"]

    def clean(self):
        if self.from_branch_id and self.to_branch_id and self.from_branch_id == self.to_branch_id:
            raise ValidationError("Source and destination branches must be different.")

    def save(self, *args, **kwargs):
        if not self.transfer_number:
            self.transfer_number = generate_transfer_number()
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"{self.transfer_number} ({self.from_branch.code} -> {self.to_branch.code}) [{self.status}]"


class StockTransferItem(TimeStampedModel):
    transfer = models.ForeignKey(
        StockTransfer,
        on_delete=models.CASCADE,
        related_name="items",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        on_delete=models.PROTECT,
        related_name="transfer_items",
    )
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])

    class Meta:
        ordering = ["created_at"]

    def __str__(self) -> str:
        return f"{self.transfer.transfer_number}: {self.variant.sku} x {self.quantity}"

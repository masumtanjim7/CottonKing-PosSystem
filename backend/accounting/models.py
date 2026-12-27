import uuid
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.validators import MinValueValidator
from django.db import models
from django.utils import timezone

from core.models import TimeStampedModel, get_default_warehouse

User = get_user_model()


def generate_entry_number() -> str:
    date_part = timezone.localdate().strftime("%Y%m%d")
    suffix = uuid.uuid4().hex[:6].upper()
    return f"JE-{date_part}-{suffix}"


def generate_fallback_expense_number() -> str:
    date_part = timezone.localdate().strftime("%Y%m%d")
    suffix = uuid.uuid4().hex[:6].upper()
    return f"EXP-{date_part}-{suffix}"


class Account(TimeStampedModel):
    class AccountType(models.TextChoices):
        ASSET = "ASSET", "Asset"
        LIABILITY = "LIABILITY", "Liability"
        EQUITY = "EQUITY", "Equity"
        INCOME = "INCOME", "Income"
        EXPENSE = "EXPENSE", "Expense"

    code = models.CharField(max_length=20, unique=True, db_index=True)
    name = models.CharField(max_length=150)
    account_type = models.CharField(
        max_length=20,
        choices=AccountType.choices,
        db_index=True,
    )
    parent = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="children",
    )
    is_system = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["code"]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"


class JournalEntry(TimeStampedModel):
    entry_number = models.CharField(
        max_length=50,
        unique=True,
        default=generate_entry_number,
    )
    date = models.DateField(default=timezone.localdate, db_index=True)
    branch = models.ForeignKey(
        "core.Branch",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="journal_entries",
    )
    reference_type = models.CharField(max_length=30, blank=True, db_index=True)
    reference_id = models.CharField(max_length=100, blank=True, db_index=True)
    description = models.TextField(blank=True)
    is_posted = models.BooleanField(default=True, db_index=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="journal_entries",
    )

    class Meta:
        verbose_name = "Journal Entry"
        verbose_name_plural = "Journal Entries"
        ordering = ["-date", "-created_at"]
        indexes = [
            models.Index(fields=["date", "branch"]),
            models.Index(fields=["reference_type", "reference_id"]),
        ]

    def save(self, *args, **kwargs):
        if not self.entry_number:
            self.entry_number = generate_entry_number()
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"{self.entry_number} ({self.date})"


class JournalLine(TimeStampedModel):
    entry = models.ForeignKey(
        JournalEntry,
        on_delete=models.CASCADE,
        related_name="lines",
    )
    account = models.ForeignKey(
        Account,
        on_delete=models.PROTECT,
        related_name="journal_lines",
    )
    debit = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    credit = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    notes = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self) -> str:
        return f"{self.entry.entry_number} | {self.account.code} D:{self.debit} C:{self.credit}"


class ExpenseCategory(TimeStampedModel):
    name = models.CharField(max_length=120, unique=True)
    account = models.ForeignKey(
        Account,
        on_delete=models.PROTECT,
        related_name="expense_categories",
        limit_choices_to={"account_type": Account.AccountType.EXPENSE},
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        verbose_name = "Expense Category"
        verbose_name_plural = "Expense Categories"
        ordering = ["name"]

    def __str__(self) -> str:
        return f"{self.name} ({self.account.code})"


class Expense(TimeStampedModel):
    class PaymentMethod(models.TextChoices):
        CASH = "CASH", "Cash"
        BANK_TRANSFER = "BANK_TRANSFER", "Bank Transfer"
        BKASH = "BKASH", "bKash"
        NAGAD = "NAGAD", "Nagad"
        CARD = "CARD", "Card"

    expense_number = models.CharField(
        max_length=32,
        unique=True,
        db_index=True,
    )
    branch = models.ForeignKey(
        "core.Branch",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="expenses",
    )
    category = models.ForeignKey(
        ExpenseCategory,
        on_delete=models.PROTECT,
        related_name="expenses",
    )
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        default=PaymentMethod.CASH,
    )
    expense_date = models.DateField(default=timezone.localdate, db_index=True)
    reference_no = models.CharField(max_length=100, blank=True)
    notes = models.TextField(blank=True)
    recorded_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="recorded_expenses",
    )

    class Meta:
        ordering = ["-expense_date", "-created_at"]
        indexes = [
            models.Index(fields=["expense_date", "category"]),
        ]

    def save(self, *args, **kwargs):
        if not self.expense_number:
            self.expense_number = generate_fallback_expense_number()
        if not self.branch_id:
            default_wh = get_default_warehouse()
            if default_wh is not None:
                self.branch = default_wh
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"{self.expense_number} | {self.category.name} ({self.amount})"

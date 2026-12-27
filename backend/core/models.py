import uuid
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone

User = get_user_model()


class TimeStampedModel(models.Model):
    """Abstract base model with UUID primary key and audit timestamps."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class Branch(TimeStampedModel):
    class BranchType(models.TextChoices):
        WAREHOUSE = "WAREHOUSE", "Warehouse"
        OUTLET = "OUTLET", "Outlet"

    name = models.CharField(max_length=150)
    code = models.CharField(max_length=20, unique=True)
    branch_type = models.CharField(
        max_length=20,
        choices=BranchType.choices,
        default=BranchType.OUTLET,
    )
    address = models.TextField(blank=True)
    phone = models.CharField(max_length=30, blank=True)
    email = models.EmailField(blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        verbose_name_plural = "Branches"
        ordering = ["code"]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"


def get_default_warehouse() -> Branch | None:
    """Return CottonKing's active primary WAREHOUSE branch (falling back to any active branch)."""
    return (
        Branch.objects.filter(
            branch_type=Branch.BranchType.WAREHOUSE,
            is_active=True,
        )
        .order_by("code")
        .first()
        or Branch.objects.filter(is_active=True).order_by("code").first()
    )


class StaffProfile(TimeStampedModel):
    class Role(models.TextChoices):
        SUPERADMIN = "SUPERADMIN", "Super Admin"
        ADMIN = "ADMIN", "Admin"
        MANAGER = "MANAGER", "Manager"
        ACCOUNTANT = "ACCOUNTANT", "Accountant"
        CASHIER = "CASHIER", "Cashier"

    user = models.OneToOneField(
        User,
        on_delete=models.CASCADE,
        related_name="staff_profile",
    )
    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.CASHIER,
    )
    branch = models.ForeignKey(
        Branch,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="staff_members",
    )
    phone = models.CharField(max_length=30, blank=True)
    employee_code = models.CharField(
        max_length=30,
        unique=True,
        blank=True,
        null=True,
    )
    pos_pin = models.CharField(
        max_length=6,
        blank=True,
        help_text="Quick cashier switch PIN (up to 6 characters).",
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["user__username"]

    def save(self, *args, **kwargs):
        if self.employee_code == "":
            self.employee_code = None
        super().save(*args, **kwargs)

    @property
    def is_admin_role(self) -> bool:
        return self.role in (self.Role.SUPERADMIN, self.Role.ADMIN)

    def __str__(self) -> str:
        full_name = self.user.get_full_name() or self.user.username
        return f"{full_name} ({self.role})"


class Attendance(TimeStampedModel):
    class Status(models.TextChoices):
        PRESENT = "PRESENT", "Present"
        ABSENT = "ABSENT", "Absent"
        LATE = "LATE", "Late"
        HALF_DAY = "HALF_DAY", "Half Day"
        LEAVE = "LEAVE", "Leave"

    staff = models.ForeignKey(
        StaffProfile,
        on_delete=models.CASCADE,
        related_name="attendances",
    )
    branch = models.ForeignKey(
        Branch,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="attendances",
    )
    date = models.DateField(default=timezone.localdate)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PRESENT,
        db_index=True,
    )
    check_in = models.DateTimeField(null=True, blank=True)
    check_out = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True)

    class Meta:
        unique_together = ("staff", "date")
        ordering = ["-date", "-check_in"]
        indexes = [
            models.Index(fields=["staff", "date"]),
            models.Index(fields=["branch", "date"]),
        ]

    def save(self, *args, **kwargs):
        if not self.branch_id:
            default_branch = self.staff.branch if self.staff_id and self.staff.branch_id else get_default_warehouse()
            if default_branch is not None:
                self.branch = default_branch
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        branch_code = self.branch.code if self.branch_id else "N/A"
        return f"{self.staff.user.username} @ {branch_code} ({self.date}) [{self.status}]"


class BusinessSetting(TimeStampedModel):
    company_name = models.CharField(max_length=150, default="CottonKing")
    currency_symbol = models.CharField(max_length=10, default="৳")
    default_vat_rate = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )
    receipt_header = models.TextField(blank=True)
    receipt_footer = models.TextField(blank=True)
    tax_registration_no = models.CharField(
        max_length=100,
        blank=True,
        help_text="BIN/TIN registration number.",
    )

    class Meta:
        verbose_name = "Business Setting"
        verbose_name_plural = "Business Settings"

    def save(self, *args, **kwargs):
        if self._state.adding:
            existing = BusinessSetting.objects.first()
            if existing is not None:
                self.pk = existing.pk
                self.created_at = existing.created_at
                self._state.adding = False
        super().save(*args, **kwargs)

    @classmethod
    def get_solo(cls) -> "BusinessSetting":
        instance = cls.objects.first()
        if instance is None:
            instance = cls.objects.create()
        return instance

    def __str__(self) -> str:
        return self.company_name

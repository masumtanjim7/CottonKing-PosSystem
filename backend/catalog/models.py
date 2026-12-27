from decimal import Decimal

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils.text import slugify

from core.models import TimeStampedModel


class Category(TimeStampedModel):
    name = models.CharField(max_length=150)
    slug = models.SlugField(max_length=160, unique=True)
    parent = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="children",
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        verbose_name_plural = "Categories"
        ordering = ["name"]

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.name)
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return self.name


class UnitOfMeasure(TimeStampedModel):
    name = models.CharField(max_length=80)
    short_code = models.CharField(max_length=20, unique=True)
    base_multiplier = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal("1.00"),
        validators=[MinValueValidator(Decimal("0.01"))],
    )

    class Meta:
        verbose_name = "Unit of Measure"
        verbose_name_plural = "Units of Measure"
        ordering = ["name"]

    def __str__(self) -> str:
        return f"{self.name} ({self.short_code})"


class Product(TimeStampedModel):
    name = models.CharField(max_length=200)
    category = models.ForeignKey(
        Category,
        on_delete=models.PROTECT,
        related_name="products",
    )
    brand = models.CharField(max_length=120, default="CottonKing")
    uom = models.ForeignKey(
        UnitOfMeasure,
        on_delete=models.PROTECT,
        related_name="products",
    )
    description = models.TextField(blank=True)
    vat_rate = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class ProductVariant(TimeStampedModel):
    product = models.ForeignKey(
        Product,
        on_delete=models.CASCADE,
        related_name="variants",
    )
    sku = models.CharField(max_length=100, unique=True, db_index=True)
    barcode = models.CharField(
        max_length=100,
        unique=True,
        db_index=True,
        blank=True,
        null=True,
    )
    base_barcode = models.CharField(
        max_length=32,
        blank=True,
        db_index=True,
        help_text="Core product barcode without client prefix (e.g., 10234).",
    )
    size = models.CharField(max_length=50, blank=True)
    color = models.CharField(max_length=50, blank=True)
    pack_size = models.CharField(max_length=50, blank=True)
    cost_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    retail_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    wholesale_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    trade_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
        help_text="TP (Trade Price) for B2B wholesale billing.",
    )
    mrp = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
        help_text="Maximum Retail Price.",
    )
    low_stock_threshold = models.IntegerField(
        default=10,
        validators=[MinValueValidator(0)],
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["sku"]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        deferred = self.get_deferred_fields()
        self._initial_retail_price = None if "retail_price" in deferred else self.retail_price
        self._initial_mrp = None if "mrp" in deferred else self.mrp
        self._initial_wholesale_price = None if "wholesale_price" in deferred else self.wholesale_price
        self._initial_trade_price = None if "trade_price" in deferred else self.trade_price

    def save(self, *args, **kwargs):
        if self.barcode == "":
            self.barcode = None

        zero = Decimal("0.00")
        retail = self.retail_price if self.retail_price is not None else zero
        mrp = self.mrp if self.mrp is not None else zero
        wholesale = self.wholesale_price if self.wholesale_price is not None else zero
        trade = self.trade_price if self.trade_price is not None else zero

        # Keep retail_price <-> mrp and wholesale_price <-> trade_price synced
        if self._state.adding:
            if mrp > zero and retail == zero:
                self.retail_price = mrp
            elif retail > zero and mrp == zero:
                self.mrp = retail

            if trade > zero and wholesale == zero:
                self.wholesale_price = trade
            elif wholesale > zero and trade == zero:
                self.trade_price = wholesale
        else:
            mrp_changed = self._initial_mrp is not None and mrp != self._initial_mrp
            retail_changed = self._initial_retail_price is not None and retail != self._initial_retail_price
            if mrp_changed and not retail_changed:
                self.retail_price = mrp
            elif retail_changed and not mrp_changed:
                self.mrp = retail
            elif not mrp_changed and not retail_changed:
                if mrp > zero and retail == zero:
                    self.retail_price = mrp
                elif retail > zero and mrp == zero:
                    self.mrp = retail

            trade_changed = self._initial_trade_price is not None and trade != self._initial_trade_price
            wholesale_changed = (
                self._initial_wholesale_price is not None and wholesale != self._initial_wholesale_price
            )
            if trade_changed and not wholesale_changed:
                self.wholesale_price = trade
            elif wholesale_changed and not trade_changed:
                self.trade_price = wholesale
            elif not trade_changed and not wholesale_changed:
                if trade > zero and wholesale == zero:
                    self.wholesale_price = trade
                elif wholesale > zero and trade == zero:
                    self.trade_price = wholesale

        super().save(*args, **kwargs)
        self._initial_retail_price = self.retail_price
        self._initial_mrp = self.mrp
        self._initial_wholesale_price = self.wholesale_price
        self._initial_trade_price = self.trade_price

    def __str__(self) -> str:
        attrs = [v for v in (self.size, self.color, self.pack_size) if v]
        suffix = f" ({', '.join(attrs)})" if attrs else ""
        return f"{self.sku} - {self.product.name}{suffix}"


class VariantBarcode(TimeStampedModel):
    """Client-specific barcode mapped to a single Mother ProductVariant."""

    variant = models.ForeignKey(
        ProductVariant,
        on_delete=models.CASCADE,
        related_name="barcodes",
    )
    barcode = models.CharField(max_length=64, unique=True, db_index=True)
    customer = models.ForeignKey(
        "parties.Customer",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="mapped_barcodes",
    )
    client_item_name = models.CharField(
        max_length=255,
        blank=True,
        help_text="Optional item display name used in the buyer's software.",
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["barcode"]

    def __str__(self) -> str:
        client = f" [{self.customer.name}]" if self.customer_id else ""
        return f"{self.barcode}{client} -> {self.variant.sku}"

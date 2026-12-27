from decimal import Decimal

from rest_framework import serializers

from core.models import Branch

from .models import Account, Expense, ExpenseCategory, JournalEntry, JournalLine
from .services import ensure_default_accounts


class AccountSerializer(serializers.ModelSerializer):
    parent_code = serializers.CharField(source="parent.code", read_only=True, default=None)
    parent_name = serializers.CharField(source="parent.name", read_only=True, default=None)

    class Meta:
        model = Account
        fields = (
            "id",
            "code",
            "name",
            "account_type",
            "parent",
            "parent_code",
            "parent_name",
            "is_system",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "parent_code", "parent_name", "is_system", "created_at", "updated_at")


class JournalLineSerializer(serializers.ModelSerializer):
    account_code = serializers.CharField(source="account.code", read_only=True)
    account_name = serializers.CharField(source="account.name", read_only=True)
    account_type = serializers.CharField(source="account.account_type", read_only=True)

    class Meta:
        model = JournalLine
        fields = (
            "id",
            "account",
            "account_code",
            "account_name",
            "account_type",
            "debit",
            "credit",
            "notes",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class JournalEntrySerializer(serializers.ModelSerializer):
    branch_code = serializers.CharField(source="branch.code", read_only=True, default=None)
    created_by_username = serializers.CharField(
        source="created_by.username",
        read_only=True,
        default=None,
    )
    lines = JournalLineSerializer(many=True, read_only=True)
    total_debit = serializers.SerializerMethodField()
    total_credit = serializers.SerializerMethodField()

    class Meta:
        model = JournalEntry
        fields = (
            "id",
            "entry_number",
            "date",
            "branch",
            "branch_code",
            "reference_type",
            "reference_id",
            "description",
            "is_posted",
            "created_by",
            "created_by_username",
            "total_debit",
            "total_credit",
            "lines",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_total_debit(self, obj) -> Decimal:
        return sum((line.debit for line in obj.lines.all()), Decimal("0.00"))

    def get_total_credit(self, obj) -> Decimal:
        return sum((line.credit for line in obj.lines.all()), Decimal("0.00"))


class JournalLineInputSerializer(serializers.Serializer):
    account = serializers.PrimaryKeyRelatedField(queryset=Account.objects.filter(is_active=True))
    debit = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        min_value=Decimal("0.00"),
        default=Decimal("0.00"),
    )
    credit = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        min_value=Decimal("0.00"),
        default=Decimal("0.00"),
    )
    notes = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")


class JournalEntryCreateSerializer(serializers.Serializer):
    entry_number = serializers.CharField(max_length=50, required=False, allow_blank=True)
    date = serializers.DateField(required=False)
    branch = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.all(),
        required=False,
        allow_null=True,
    )
    reference_type = serializers.CharField(max_length=30, required=False, default="MANUAL")
    reference_id = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    description = serializers.CharField(required=False, allow_blank=True, default="")
    is_posted = serializers.BooleanField(default=True)
    lines = JournalLineInputSerializer(many=True)

    def validate_lines(self, value):
        if len(value) < 2:
            raise serializers.ValidationError("At least 2 journal lines are required.")
        total_debit = sum((Decimal(item["debit"]) for item in value), Decimal("0.00"))
        total_credit = sum((Decimal(item["credit"]) for item in value), Decimal("0.00"))
        if total_debit != total_credit:
            raise serializers.ValidationError(
                f"Journal entry is not balanced: debits ({total_debit}) != credits ({total_credit})."
            )
        if total_debit <= Decimal("0.00"):
            raise serializers.ValidationError("Total debits and credits must be greater than zero.")
        return value


# ---------------------------------------------------------------------------
# Report Response Serializers (for clean OpenAPI / Swagger schemas)
# ---------------------------------------------------------------------------


class TopSellingVariantSerializer(serializers.Serializer):
    variant_id = serializers.UUIDField()
    sku = serializers.CharField()
    product_name = serializers.CharField()
    quantity_sold = serializers.IntegerField()
    revenue = serializers.DecimalField(max_digits=14, decimal_places=2)


class DailySalesVsPurchasesSerializer(serializers.Serializer):
    date = serializers.DateField()
    sales = serializers.DecimalField(max_digits=14, decimal_places=2)
    purchases = serializers.DecimalField(max_digits=14, decimal_places=2)


class DashboardSummarySerializer(serializers.Serializer):
    branch = serializers.UUIDField(allow_null=True)
    today_sales_total = serializers.DecimalField(max_digits=14, decimal_places=2)
    today_invoice_count = serializers.IntegerField()
    monthly_sales = serializers.DecimalField(max_digits=14, decimal_places=2)
    monthly_invoice_count = serializers.IntegerField()
    total_purchases = serializers.DecimalField(max_digits=14, decimal_places=2)
    low_stock_variant_count = serializers.IntegerField()
    active_open_shifts = serializers.IntegerField()
    top_selling_variants = TopSellingVariantSerializer(many=True)
    sales_vs_purchases_7d = DailySalesVsPurchasesSerializer(many=True)


class TrialBalanceRowSerializer(serializers.Serializer):
    account_id = serializers.UUIDField()
    code = serializers.CharField()
    name = serializers.CharField()
    account_type = serializers.CharField()
    total_debit = serializers.DecimalField(max_digits=14, decimal_places=2)
    total_credit = serializers.DecimalField(max_digits=14, decimal_places=2)
    net_debit = serializers.DecimalField(max_digits=14, decimal_places=2)
    net_credit = serializers.DecimalField(max_digits=14, decimal_places=2)


class TrialBalanceResponseSerializer(serializers.Serializer):
    start_date = serializers.DateField(allow_null=True)
    end_date = serializers.DateField(allow_null=True)
    branch = serializers.UUIDField(allow_null=True)
    accounts = TrialBalanceRowSerializer(many=True)
    total_debit = serializers.DecimalField(max_digits=14, decimal_places=2)
    total_credit = serializers.DecimalField(max_digits=14, decimal_places=2)
    is_balanced = serializers.BooleanField()


class ProfitLossAccountLineSerializer(serializers.Serializer):
    code = serializers.CharField()
    name = serializers.CharField()
    amount = serializers.DecimalField(max_digits=14, decimal_places=2)


class ProfitLossResponseSerializer(serializers.Serializer):
    start_date = serializers.DateField(allow_null=True)
    end_date = serializers.DateField(allow_null=True)
    branch = serializers.UUIDField(allow_null=True)
    income = serializers.DecimalField(max_digits=14, decimal_places=2)
    cogs = serializers.DecimalField(max_digits=14, decimal_places=2)
    gross_profit = serializers.DecimalField(max_digits=14, decimal_places=2)
    operating_expenses = serializers.DecimalField(max_digits=14, decimal_places=2)
    net_profit = serializers.DecimalField(max_digits=14, decimal_places=2)
    income_breakdown = ProfitLossAccountLineSerializer(many=True)
    expense_breakdown = ProfitLossAccountLineSerializer(many=True)


# ---------------------------------------------------------------------------
# Operating Expenses
# ---------------------------------------------------------------------------


class ExpenseCategorySerializer(serializers.ModelSerializer):
    account = serializers.PrimaryKeyRelatedField(
        queryset=Account.objects.filter(account_type=Account.AccountType.EXPENSE, is_active=True),
        required=False,
    )
    account_code = serializers.CharField(source="account.code", read_only=True)
    account_name = serializers.CharField(source="account.name", read_only=True)

    class Meta:
        model = ExpenseCategory
        fields = (
            "id",
            "name",
            "account",
            "account_code",
            "account_name",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "account_code", "account_name", "created_at", "updated_at")

    def validate(self, attrs):
        if self.instance is None and not attrs.get("account"):
            attrs["account"] = ensure_default_accounts()["5100"]
        return attrs


class ExpenseSerializer(serializers.ModelSerializer):
    branch_code = serializers.CharField(source="branch.code", read_only=True, default=None)
    category_name = serializers.CharField(source="category.name", read_only=True)
    account_code = serializers.CharField(source="category.account.code", read_only=True)
    account_name = serializers.CharField(source="category.account.name", read_only=True)
    recorded_by_username = serializers.CharField(
        source="recorded_by.username",
        read_only=True,
        default=None,
    )

    class Meta:
        model = Expense
        fields = (
            "id",
            "expense_number",
            "branch",
            "branch_code",
            "category",
            "category_name",
            "account_code",
            "account_name",
            "amount",
            "payment_method",
            "expense_date",
            "reference_no",
            "notes",
            "recorded_by",
            "recorded_by_username",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class ExpenseCreateSerializer(serializers.Serializer):
    branch = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.all(),
        required=False,
        allow_null=True,
    )
    category = serializers.PrimaryKeyRelatedField(
        queryset=ExpenseCategory.objects.filter(is_active=True)
    )
    amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )
    payment_method = serializers.ChoiceField(
        choices=Expense.PaymentMethod.choices,
        default=Expense.PaymentMethod.CASH,
    )
    expense_date = serializers.DateField(required=False)
    reference_no = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    notes = serializers.CharField(required=False, allow_blank=True, default="")

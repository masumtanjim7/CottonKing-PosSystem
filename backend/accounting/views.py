from datetime import timedelta
from decimal import Decimal
import uuid

import django_filters
from django.db.models import F, Sum
from django.db.models.functions import Coalesce, TruncDate
from django.utils import timezone
from django.utils.dateparse import parse_date
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core.permissions import IsAccountantOrAdminOrReadOnly
from inventory.models import BranchStock
from transactions.models import CashRegisterShift, Purchase, Sale, SaleItem

from .models import Account, Expense, ExpenseCategory, JournalEntry, JournalLine
from .serializers import (
    AccountSerializer,
    DashboardSummarySerializer,
    ExpenseCategorySerializer,
    ExpenseCreateSerializer,
    ExpenseSerializer,
    JournalEntryCreateSerializer,
    JournalEntrySerializer,
    ProfitLossResponseSerializer,
    TrialBalanceResponseSerializer,
)
from .services import create_balanced_entry, record_expense

ZERO = Decimal("0.00")


def _parse_optional_uuid(value: str | None, field_name: str):
    if not value:
        return None
    try:
        return uuid.UUID(value)
    except ValueError:
        raise ValidationError({field_name: f"Invalid UUID for {field_name}."})


def _parse_optional_date(value: str | None, field_name: str):
    if not value:
        return None
    parsed = parse_date(value)
    if parsed is None:
        raise ValidationError({field_name: f"Invalid date format for {field_name}. Expected YYYY-MM-DD."})
    return parsed


@extend_schema(tags=["Accounting"])
class AccountViewSet(viewsets.ModelViewSet):
    queryset = Account.objects.select_related("parent").all()
    serializer_class = AccountSerializer
    permission_classes = [IsAccountantOrAdminOrReadOnly]
    filterset_fields = ["account_type", "is_system", "is_active", "parent"]
    search_fields = ["code", "name"]
    ordering_fields = ["code", "name", "account_type", "created_at"]

    def perform_destroy(self, instance):
        if instance.is_system:
            raise ValidationError("System chart-of-accounts entries cannot be deleted.")
        instance.delete()


@extend_schema(tags=["Accounting"])
class JournalEntryViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = (
        JournalEntry.objects.select_related("branch", "created_by")
        .prefetch_related("lines__account")
        .all()
    )
    serializer_class = JournalEntrySerializer
    permission_classes = [IsAccountantOrAdminOrReadOnly]
    filterset_fields = ["branch", "date", "reference_type", "reference_id", "is_posted"]
    search_fields = ["entry_number", "reference_id", "description", "created_by__username"]
    ordering_fields = ["date", "entry_number", "created_at"]

    @extend_schema(request=JournalEntryCreateSerializer, responses={201: JournalEntrySerializer})
    def create(self, request, *args, **kwargs):
        serializer = JournalEntryCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            entry = create_balanced_entry(
                lines=data["lines"],
                date=data.get("date"),
                branch=data.get("branch"),
                reference_type=data.get("reference_type", "MANUAL"),
                reference_id=data.get("reference_id", ""),
                description=data.get("description", ""),
                created_by=request.user,
                entry_number=data.get("entry_number") or None,
                is_posted=data.get("is_posted", True),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        entry = (
            JournalEntry.objects.select_related("branch", "created_by")
            .prefetch_related("lines__account")
            .get(pk=entry.pk)
        )
        return Response(JournalEntrySerializer(entry).data, status=status.HTTP_201_CREATED)


class ExpenseFilter(django_filters.FilterSet):
    start_date = django_filters.DateFilter(field_name="expense_date", lookup_expr="gte")
    end_date = django_filters.DateFilter(field_name="expense_date", lookup_expr="lte")

    class Meta:
        model = Expense
        fields = ["category", "branch", "payment_method", "start_date", "end_date"]


@extend_schema(tags=["Accounting"])
class ExpenseCategoryViewSet(viewsets.ModelViewSet):
    queryset = ExpenseCategory.objects.select_related("account").all()
    serializer_class = ExpenseCategorySerializer
    permission_classes = [IsAccountantOrAdminOrReadOnly]
    filterset_fields = ["is_active", "account"]
    search_fields = ["name", "account__code", "account__name"]
    ordering_fields = ["name", "created_at"]


@extend_schema(tags=["Accounting"])
class ExpenseViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = Expense.objects.select_related(
        "branch",
        "category",
        "category__account",
        "recorded_by",
    ).all()
    serializer_class = ExpenseSerializer
    permission_classes = [IsAccountantOrAdminOrReadOnly]
    filterset_class = ExpenseFilter
    search_fields = [
        "expense_number",
        "category__name",
        "reference_no",
        "notes",
        "recorded_by__username",
    ]
    ordering_fields = ["expense_date", "amount", "created_at"]

    @extend_schema(request=ExpenseCreateSerializer, responses={201: ExpenseSerializer})
    def create(self, request, *args, **kwargs):
        serializer = ExpenseCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            expense = record_expense(serializer.validated_data, request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(ExpenseSerializer(expense).data, status=status.HTTP_201_CREATED)


class DashboardSummaryView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["Reports"],
        parameters=[
            OpenApiParameter(
                name="branch",
                type=OpenApiTypes.UUID,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Filter dashboard metrics by Branch UUID.",
            )
        ],
        responses={200: DashboardSummarySerializer},
    )
    def get(self, request):
        branch_id = _parse_optional_uuid(request.query_params.get("branch"), "branch")
        today = timezone.localdate()
        month_start = today.replace(day=1)
        seven_days_ago = today - timedelta(days=6)

        sales_qs = Sale.objects.filter(status=Sale.Status.COMPLETED)
        purchases_qs = Purchase.objects.filter(status=Purchase.Status.RECEIVED)
        stock_qs = BranchStock.objects.select_related("variant")
        shifts_qs = CashRegisterShift.objects.filter(status=CashRegisterShift.Status.OPEN)
        sale_items_qs = SaleItem.objects.filter(sale__status=Sale.Status.COMPLETED)

        if branch_id:
            sales_qs = sales_qs.filter(branch_id=branch_id)
            purchases_qs = purchases_qs.filter(branch_id=branch_id)
            stock_qs = stock_qs.filter(branch_id=branch_id)
            shifts_qs = shifts_qs.filter(branch_id=branch_id)
            sale_items_qs = sale_items_qs.filter(sale__branch_id=branch_id)

        today_sales_qs = sales_qs.filter(sold_at__date=today)
        today_sales_total = (
            today_sales_qs.aggregate(total=Coalesce(Sum("total_amount"), ZERO))["total"]
        )
        today_invoice_count = today_sales_qs.count()

        monthly_sales_qs = sales_qs.filter(sold_at__date__gte=month_start, sold_at__date__lte=today)
        monthly_sales = (
            monthly_sales_qs.aggregate(total=Coalesce(Sum("total_amount"), ZERO))["total"]
        )
        monthly_invoice_count = monthly_sales_qs.count()

        total_purchases = (
            purchases_qs.aggregate(total=Coalesce(Sum("total_amount"), ZERO))["total"]
        )

        low_stock_variant_count = stock_qs.filter(
            quantity__lte=F("variant__low_stock_threshold")
        ).count()
        active_open_shifts = shifts_qs.count()

        top_variants_raw = (
            sale_items_qs.values(
                "variant_id",
                sku=F("variant__sku"),
                product_name=F("variant__product__name"),
            )
            .annotate(
                quantity_sold=Coalesce(Sum("quantity"), 0),
                revenue=Coalesce(Sum("line_total"), ZERO),
            )
            .order_by("-quantity_sold", "-revenue")[:5]
        )
        top_selling_variants = list(top_variants_raw)

        daily_sales_map = {
            row["day"]: row["total"]
            for row in (
                sales_qs.filter(sold_at__date__gte=seven_days_ago, sold_at__date__lte=today)
                .annotate(day=TruncDate("sold_at"))
                .values("day")
                .annotate(total=Coalesce(Sum("total_amount"), ZERO))
            )
        }
        daily_purchases_map = {
            row["day"]: row["total"]
            for row in (
                purchases_qs.filter(created_at__date__gte=seven_days_ago, created_at__date__lte=today)
                .annotate(day=TruncDate("created_at"))
                .values("day")
                .annotate(total=Coalesce(Sum("total_amount"), ZERO))
            )
        }

        sales_vs_purchases_7d = []
        for offset in range(7):
            day = seven_days_ago + timedelta(days=offset)
            sales_vs_purchases_7d.append(
                {
                    "date": day,
                    "sales": daily_sales_map.get(day, ZERO),
                    "purchases": daily_purchases_map.get(day, ZERO),
                }
            )

        payload = {
            "branch": branch_id,
            "today_sales_total": today_sales_total,
            "today_invoice_count": today_invoice_count,
            "monthly_sales": monthly_sales,
            "monthly_invoice_count": monthly_invoice_count,
            "total_purchases": total_purchases,
            "low_stock_variant_count": low_stock_variant_count,
            "active_open_shifts": active_open_shifts,
            "top_selling_variants": top_selling_variants,
            "sales_vs_purchases_7d": sales_vs_purchases_7d,
        }
        return Response(DashboardSummarySerializer(payload).data, status=status.HTTP_200_OK)


class TrialBalanceView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["Reports"],
        parameters=[
            OpenApiParameter("start_date", OpenApiTypes.DATE, OpenApiParameter.QUERY, required=False),
            OpenApiParameter("end_date", OpenApiTypes.DATE, OpenApiParameter.QUERY, required=False),
            OpenApiParameter("branch", OpenApiTypes.UUID, OpenApiParameter.QUERY, required=False),
        ],
        responses={200: TrialBalanceResponseSerializer},
    )
    def get(self, request):
        start_date = _parse_optional_date(request.query_params.get("start_date"), "start_date")
        end_date = _parse_optional_date(request.query_params.get("end_date"), "end_date")
        branch_id = _parse_optional_uuid(request.query_params.get("branch"), "branch")

        lines_qs = JournalLine.objects.filter(entry__is_posted=True)
        if start_date:
            lines_qs = lines_qs.filter(entry__date__gte=start_date)
        if end_date:
            lines_qs = lines_qs.filter(entry__date__lte=end_date)
        if branch_id:
            lines_qs = lines_qs.filter(entry__branch_id=branch_id)

        aggregated = (
            lines_qs.values(
                "account_id",
                code=F("account__code"),
                name=F("account__name"),
                account_type=F("account__account_type"),
            )
            .annotate(
                total_debit=Coalesce(Sum("debit"), ZERO),
                total_credit=Coalesce(Sum("credit"), ZERO),
            )
            .order_by("code")
        )

        rows = []
        grand_debit = ZERO
        grand_credit = ZERO

        for row in aggregated:
            td = row["total_debit"]
            tc = row["total_credit"]
            net = td - tc
            net_debit = net if net > ZERO else ZERO
            net_credit = -net if net < ZERO else ZERO
            grand_debit += td
            grand_credit += tc
            rows.append(
                {
                    "account_id": row["account_id"],
                    "code": row["code"],
                    "name": row["name"],
                    "account_type": row["account_type"],
                    "total_debit": td,
                    "total_credit": tc,
                    "net_debit": net_debit,
                    "net_credit": net_credit,
                }
            )

        payload = {
            "start_date": start_date,
            "end_date": end_date,
            "branch": branch_id,
            "accounts": rows,
            "total_debit": grand_debit,
            "total_credit": grand_credit,
            "is_balanced": grand_debit == grand_credit,
        }
        return Response(TrialBalanceResponseSerializer(payload).data, status=status.HTTP_200_OK)


class ProfitLossView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["Reports"],
        parameters=[
            OpenApiParameter("start_date", OpenApiTypes.DATE, OpenApiParameter.QUERY, required=False),
            OpenApiParameter("end_date", OpenApiTypes.DATE, OpenApiParameter.QUERY, required=False),
            OpenApiParameter("branch", OpenApiTypes.UUID, OpenApiParameter.QUERY, required=False),
        ],
        responses={200: ProfitLossResponseSerializer},
    )
    def get(self, request):
        start_date = _parse_optional_date(request.query_params.get("start_date"), "start_date")
        end_date = _parse_optional_date(request.query_params.get("end_date"), "end_date")
        branch_id = _parse_optional_uuid(request.query_params.get("branch"), "branch")

        lines_qs = JournalLine.objects.filter(
            entry__is_posted=True,
            account__account_type__in=[Account.AccountType.INCOME, Account.AccountType.EXPENSE],
        )
        if start_date:
            lines_qs = lines_qs.filter(entry__date__gte=start_date)
        if end_date:
            lines_qs = lines_qs.filter(entry__date__lte=end_date)
        if branch_id:
            lines_qs = lines_qs.filter(entry__branch_id=branch_id)

        aggregated = (
            lines_qs.values(
                code=F("account__code"),
                name=F("account__name"),
                account_type=F("account__account_type"),
            )
            .annotate(
                total_debit=Coalesce(Sum("debit"), ZERO),
                total_credit=Coalesce(Sum("credit"), ZERO),
            )
            .order_by("code")
        )

        income = ZERO
        cogs = ZERO
        operating_expenses = ZERO
        income_breakdown = []
        expense_breakdown = []

        for row in aggregated:
            if row["account_type"] == Account.AccountType.INCOME:
                # Net credit balance: Sales Revenue (+) and Sales Returns (-)
                amount = row["total_credit"] - row["total_debit"]
                income += amount
                income_breakdown.append(
                    {"code": row["code"], "name": row["name"], "amount": amount}
                )
            elif row["account_type"] == Account.AccountType.EXPENSE:
                amount = row["total_debit"] - row["total_credit"]
                if row["code"] == "5000":
                    cogs += amount
                else:
                    operating_expenses += amount
                    expense_breakdown.append(
                        {"code": row["code"], "name": row["name"], "amount": amount}
                    )

        gross_profit = income - cogs
        net_profit = gross_profit - operating_expenses

        payload = {
            "start_date": start_date,
            "end_date": end_date,
            "branch": branch_id,
            "income": income,
            "cogs": cogs,
            "gross_profit": gross_profit,
            "operating_expenses": operating_expenses,
            "net_profit": net_profit,
            "income_breakdown": income_breakdown,
            "expense_breakdown": expense_breakdown,
        }
        return Response(ProfitLossResponseSerializer(payload).data, status=status.HTTP_200_OK)

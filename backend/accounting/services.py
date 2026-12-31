from decimal import Decimal, ROUND_HALF_UP

from django.db import IntegrityError, transaction
from django.utils import timezone

from core.models import ActivityLog, get_default_warehouse
from core.services import log_activity

from .models import Account, Expense, ExpenseCategory, JournalEntry, JournalLine

TWO_PLACES = Decimal("0.01")

DEFAULT_ACCOUNTS = [
    ("1000", "Cash in Hand", Account.AccountType.ASSET),
    ("1010", "Bank & Mobile Banking", Account.AccountType.ASSET),
    ("1100", "Accounts Receivable", Account.AccountType.ASSET),
    ("1200", "Inventory Asset", Account.AccountType.ASSET),
    ("2000", "Accounts Payable", Account.AccountType.LIABILITY),
    ("2100", "VAT Payable", Account.AccountType.LIABILITY),
    ("4000", "Sales Revenue", Account.AccountType.INCOME),
    ("4100", "Sales Returns", Account.AccountType.INCOME),
    ("5000", "Cost of Goods Sold", Account.AccountType.EXPENSE),
    ("5100", "Operating Expenses", Account.AccountType.EXPENSE),
]


def _q(value: Decimal) -> Decimal:
    return Decimal(value).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def ensure_default_accounts() -> dict[str, Account]:
    """Ensure all standard CottonKing Chart of Accounts entries exist."""
    accounts: dict[str, Account] = {}
    for code, name, account_type in DEFAULT_ACCOUNTS:
        account, _ = Account.objects.get_or_create(
            code=code,
            defaults={
                "name": name,
                "account_type": account_type,
                "is_system": True,
                "is_active": True,
            },
        )
        accounts[code] = account
    return accounts


@transaction.atomic
def create_balanced_entry(
    lines: list[dict],
    date=None,
    branch=None,
    reference_type: str = "MANUAL",
    reference_id: str = "",
    description: str = "",
    created_by=None,
    entry_number: str | None = None,
    is_posted: bool = True,
) -> JournalEntry:
    """
    Validate sum(debits) == sum(credits) atomically and create a JournalEntry
    together with its JournalLines.
    """
    if not lines or len(lines) < 2:
        raise ValueError("A journal entry must contain at least 2 lines.")

    prepared_lines = []
    total_debit = Decimal("0.00")
    total_credit = Decimal("0.00")

    for line in lines:
        account = line["account"]
        debit = _q(line.get("debit", Decimal("0.00")))
        credit = _q(line.get("credit", Decimal("0.00")))
        notes = line.get("notes", "") or ""

        if debit < Decimal("0.00") or credit < Decimal("0.00"):
            raise ValueError("Debit and credit amounts must be non-negative.")
        if debit > Decimal("0.00") and credit > Decimal("0.00"):
            raise ValueError("A single journal line cannot have both debit and credit values.")
        if debit == Decimal("0.00") and credit == Decimal("0.00"):
            raise ValueError("Each journal line must have either a positive debit or credit amount.")

        total_debit += debit
        total_credit += credit
        prepared_lines.append(
            {
                "account": account,
                "debit": debit,
                "credit": credit,
                "notes": notes,
            }
        )

    total_debit = _q(total_debit)
    total_credit = _q(total_credit)

    if total_debit != total_credit:
        raise ValueError(
            f"Unbalanced journal entry: total debits ({total_debit}) "
            f"must equal total credits ({total_credit})."
        )

    entry_kwargs = {
        "date": date or timezone.localdate(),
        "branch": branch,
        "reference_type": reference_type or "MANUAL",
        "reference_id": str(reference_id or ""),
        "description": description or "",
        "is_posted": is_posted,
        "created_by": created_by,
    }
    if entry_number:
        entry_kwargs["entry_number"] = entry_number

    entry = JournalEntry.objects.create(**entry_kwargs)
    JournalLine.objects.bulk_create(
        [
            JournalLine(
                entry=entry,
                account=item["account"],
                debit=item["debit"],
                credit=item["credit"],
                notes=item["notes"],
            )
            for item in prepared_lines
        ]
    )
    return entry


@transaction.atomic
def post_sale_entry(sale, user) -> JournalEntry | None:
    """
    Auto-post a COMPLETED Sale to the General Ledger:
      - Debit Cash (1000) / Bank & Mobile Banking (1010) / Accounts Receivable (1100)
      - Credit Sales Revenue (4000) and VAT Payable (2100)
      - Debit Cost of Goods Sold (5000) and Credit Inventory Asset (1200)
    """
    if sale.status != "COMPLETED":
        return None

    existing = JournalEntry.objects.filter(
        reference_type="SALE",
        reference_id=sale.invoice_number,
    ).first()
    if existing is not None:
        return existing

    accounts = ensure_default_accounts()
    lines: list[dict] = []

    total_amount = _q(sale.total_amount)
    vat_amount = _q(sale.vat_amount)
    net_revenue = _q(max(Decimal("0.00"), total_amount - vat_amount))

    if total_amount > Decimal("0.00"):
        cash_total = Decimal("0.00")
        bank_total = Decimal("0.00")
        due_total = Decimal("0.00")

        for payment in sale.payments.all():
            amt = _q(payment.amount)
            if payment.method == "CASH":
                cash_total += amt
            elif payment.method == "DUE":
                due_total += amt
            else:
                bank_total += amt

        # Net cash kept in register after giving back change
        cash_net = _q(max(Decimal("0.00"), cash_total - _q(sale.change_amount)))
        bank_total = _q(bank_total)
        due_total = _q(due_total)

        allocated = _q(cash_net + bank_total + due_total)
        if allocated < total_amount:
            due_total = _q(due_total + (total_amount - allocated))
        elif allocated > total_amount:
            excess = _q(allocated - total_amount)
            reduce_cash = min(cash_net, excess)
            cash_net = _q(cash_net - reduce_cash)
            excess = _q(excess - reduce_cash)
            if excess > Decimal("0.00"):
                bank_total = _q(max(Decimal("0.00"), bank_total - excess))

        if cash_net > Decimal("0.00"):
            lines.append(
                {
                    "account": accounts["1000"],
                    "debit": cash_net,
                    "notes": f"Cash received for {sale.invoice_number}",
                }
            )
        if bank_total > Decimal("0.00"):
            lines.append(
                {
                    "account": accounts["1010"],
                    "debit": bank_total,
                    "notes": f"Card/MFS/Bank payment for {sale.invoice_number}",
                }
            )
        if due_total > Decimal("0.00"):
            lines.append(
                {
                    "account": accounts["1100"],
                    "debit": due_total,
                    "notes": f"Receivable balance for {sale.invoice_number}",
                }
            )

        if net_revenue > Decimal("0.00"):
            lines.append(
                {
                    "account": accounts["4000"],
                    "credit": net_revenue,
                    "notes": f"Sales revenue {sale.invoice_number}",
                }
            )
        if vat_amount > Decimal("0.00"):
            lines.append(
                {
                    "account": accounts["2100"],
                    "credit": vat_amount,
                    "notes": f"Output VAT {sale.invoice_number}",
                }
            )

    # COGS vs Inventory Asset
    total_cogs = _q(
        sum(
            (Decimal(item.variant.cost_price) * item.quantity for item in sale.items.select_related("variant")),
            Decimal("0.00"),
        )
    )
    if total_cogs > Decimal("0.00"):
        lines.append(
            {
                "account": accounts["5000"],
                "debit": total_cogs,
                "notes": f"COGS for {sale.invoice_number}",
            }
        )
        lines.append(
            {
                "account": accounts["1200"],
                "credit": total_cogs,
                "notes": f"Inventory deduction for {sale.invoice_number}",
            }
        )

    if not lines:
        return None

    return create_balanced_entry(
        lines=lines,
        date=timezone.localtime(sale.sold_at).date(),
        branch=sale.branch,
        reference_type="SALE",
        reference_id=sale.invoice_number,
        description=f"Auto-posted sale {sale.invoice_number}",
        created_by=user,
    )


@transaction.atomic
def post_purchase_entry(purchase, user) -> JournalEntry | None:
    """
    Auto-post a RECEIVED Purchase to the General Ledger:
      - Debit Inventory Asset (1200)
      - Credit Cash in Hand (1000) for paid portion and/or Accounts Payable (2000) for unpaid portion
    """
    total_amount = _q(purchase.total_amount)
    if total_amount <= Decimal("0.00"):
        return None

    existing = JournalEntry.objects.filter(
        reference_type="PURCHASE",
        reference_id=purchase.purchase_number,
    ).first()
    if existing is not None:
        return existing

    accounts = ensure_default_accounts()
    paid = _q(min(Decimal(purchase.paid_amount), total_amount))
    unpaid = _q(max(Decimal("0.00"), total_amount - paid))

    lines: list[dict] = [
        {
            "account": accounts["1200"],
            "debit": total_amount,
            "notes": f"Inventory received via {purchase.purchase_number}",
        }
    ]
    if paid > Decimal("0.00"):
        lines.append(
            {
                "account": accounts["1000"],
                "credit": paid,
                "notes": f"Paid to {purchase.vendor.name} for {purchase.purchase_number}",
            }
        )
    if unpaid > Decimal("0.00"):
        lines.append(
            {
                "account": accounts["2000"],
                "credit": unpaid,
                "notes": f"Payable to {purchase.vendor.name} for {purchase.purchase_number}",
            }
        )

    return create_balanced_entry(
        lines=lines,
        date=timezone.localdate(),
        branch=purchase.branch,
        reference_type="PURCHASE",
        reference_id=purchase.purchase_number,
        description=f"Auto-posted purchase {purchase.purchase_number} ({purchase.vendor.name})",
        created_by=user,
    )


@transaction.atomic
def post_return_entry(sale_return, user) -> JournalEntry | None:
    """
    Auto-post a SaleReturn to the General Ledger:
      - Debit Sales Returns (4100), Credit Cash in Hand (1000)
      - Debit Inventory Asset (1200), Credit Cost of Goods Sold (5000)
    """
    existing = JournalEntry.objects.filter(
        reference_type="SALE_RETURN",
        reference_id=sale_return.return_number,
    ).first()
    if existing is not None:
        return existing

    accounts = ensure_default_accounts()
    lines: list[dict] = []

    refund_amount = _q(sale_return.total_refund_amount)
    if refund_amount > Decimal("0.00"):
        lines.append(
            {
                "account": accounts["4100"],
                "debit": refund_amount,
                "notes": f"Sales return {sale_return.return_number}",
            }
        )
        lines.append(
            {
                "account": accounts["1000"],
                "credit": refund_amount,
                "notes": f"Refund paid for {sale_return.return_number}",
            }
        )

    return_cogs = _q(
        sum(
            (Decimal(item.variant.cost_price) * item.quantity for item in sale_return.items.select_related("variant")),
            Decimal("0.00"),
        )
    )
    if return_cogs > Decimal("0.00"):
        lines.append(
            {
                "account": accounts["1200"],
                "debit": return_cogs,
                "notes": f"Inventory restocked for {sale_return.return_number}",
            }
        )
        lines.append(
            {
                "account": accounts["5000"],
                "credit": return_cogs,
                "notes": f"COGS reversal for {sale_return.return_number}",
            }
        )

    if not lines:
        return None

    return create_balanced_entry(
        lines=lines,
        date=timezone.localdate(),
        branch=sale_return.branch,
        reference_type="SALE_RETURN",
        reference_id=sale_return.return_number,
        description=f"Auto-posted return {sale_return.return_number} for {sale_return.original_sale.invoice_number}",
        created_by=user,
    )


@transaction.atomic
def post_customer_payment_entry(payment, user) -> JournalEntry | None:
    """
    Auto-post a B2B CustomerPayment (due / installment collection) to the General Ledger:
      - Debit Cash in Hand (1000) for CASH, or Bank & Mobile Banking (1010) for BANK_TRANSFER/CHEQUE/BKASH/NAGAD/CARD
      - Credit Accounts Receivable (1100)
    """
    amount = _q(payment.amount)
    if amount <= Decimal("0.00"):
        return None

    existing = JournalEntry.objects.filter(
        reference_type="CUSTOMER_PAYMENT",
        reference_id=payment.receipt_number,
    ).first()
    if existing is not None:
        return existing

    accounts = ensure_default_accounts()
    debit_account = accounts["1000"] if payment.method == "CASH" else accounts["1010"]

    branch = payment.sale.branch if payment.sale_id else get_default_warehouse()

    lines = [
        {
            "account": debit_account,
            "debit": amount,
            "notes": f"{payment.method} received from {payment.customer.name} ({payment.receipt_number})",
        },
        {
            "account": accounts["1100"],
            "credit": amount,
            "notes": f"Receivable collection {payment.receipt_number}",
        },
    ]

    return create_balanced_entry(
        lines=lines,
        date=payment.payment_date or timezone.localdate(),
        branch=branch,
        reference_type="CUSTOMER_PAYMENT",
        reference_id=payment.receipt_number,
        description=f"Customer payment {payment.receipt_number} from {payment.customer.name}",
        created_by=user,
    )


@transaction.atomic
def post_grn_discrepancy_entry(sale, discrepancy_amount: Decimal, user) -> JournalEntry | None:
    """
    Auto-post a GRN short-receive allowance to the General Ledger:
      - Debit Sales Returns / Sales Allowance (4100)
      - Credit Accounts Receivable (1100)
    """
    amount = _q(discrepancy_amount)
    if amount <= Decimal("0.00"):
        return None

    ref_id = sale.chalan_number or sale.invoice_number
    existing = JournalEntry.objects.filter(
        reference_type="GRN_DISCREPANCY",
        reference_id=ref_id,
    ).first()
    if existing is not None:
        return existing

    accounts = ensure_default_accounts()
    lines = [
        {
            "account": accounts["4100"],
            "debit": amount,
            "notes": f"GRN short-receive allowance ({sale.grn_number or ref_id})",
        },
        {
            "account": accounts["1100"],
            "credit": amount,
            "notes": f"Receivable reduction for GRN discrepancy on {ref_id}",
        },
    ]

    return create_balanced_entry(
        lines=lines,
        date=sale.grn_received_date or timezone.localdate(),
        branch=sale.branch,
        reference_type="GRN_DISCREPANCY",
        reference_id=ref_id,
        description=f"Auto-posted GRN discrepancy for {ref_id} (GRN: {sale.grn_number})",
        created_by=user,
    )


def generate_expense_number(expense_date=None) -> str:
    dt = expense_date or timezone.localdate()
    prefix = f"EXP-{dt.strftime('%Y%m%d')}-"
    last_exp = (
        Expense.objects.filter(expense_number__startswith=prefix)
        .order_by("-expense_number")
        .values_list("expense_number", flat=True)
        .first()
    )
    next_seq = 1
    if last_exp:
        suffix = last_exp[len(prefix):]
        if suffix.isdigit():
            next_seq = int(suffix) + 1
    return f"{prefix}{next_seq:04d}"


@transaction.atomic
def record_expense(validated_data: dict, user) -> Expense:
    """
    Record an Operating Expense atomically and auto-post a balanced JournalEntry:
      - Debit the category's Expense account (e.g. 5100 Operating Expenses)
      - Credit Cash in Hand (1000) for CASH, or Bank & Mobile Banking (1010) otherwise.
    """
    category: ExpenseCategory = validated_data["category"]
    if category.account.account_type != Account.AccountType.EXPENSE:
        raise ValueError("Expense category must be linked to an EXPENSE account.")

    amount = _q(validated_data["amount"])
    if amount <= Decimal("0.00"):
        raise ValueError("Expense amount must be greater than zero.")

    branch = validated_data.get("branch") or get_default_warehouse()
    payment_method = validated_data.get("payment_method", Expense.PaymentMethod.CASH)
    expense_date = validated_data.get("expense_date") or timezone.localdate()
    reference_no = (validated_data.get("reference_no") or "").strip()
    notes = (validated_data.get("notes") or "").strip()

    expense = None
    for _ in range(5):
        exp_number = generate_expense_number(expense_date)
        try:
            with transaction.atomic():
                expense = Expense.objects.create(
                    expense_number=exp_number,
                    branch=branch,
                    category=category,
                    amount=amount,
                    payment_method=payment_method,
                    expense_date=expense_date,
                    reference_no=reference_no,
                    notes=notes,
                    recorded_by=user,
                )
            break
        except IntegrityError:
            continue

    if expense is None:
        raise ValueError("Unable to generate a unique expense number. Please retry.")

    accounts = ensure_default_accounts()
    credit_account = (
        accounts["1000"]
        if payment_method == Expense.PaymentMethod.CASH
        else accounts["1010"]
    )

    desc_suffix = f" — {notes}" if notes else ""
    create_balanced_entry(
        lines=[
            {
                "account": category.account,
                "debit": amount,
                "notes": f"{category.name} ({expense.expense_number})",
            },
            {
                "account": credit_account,
                "credit": amount,
                "notes": f"Paid via {payment_method}" + (f" ({reference_no})" if reference_no else ""),
            },
        ],
        date=expense_date,
        branch=branch,
        reference_type="EXPENSE",
        reference_id=expense.expense_number,
        description=f"Operating expense: {category.name}{desc_suffix}",
        created_by=user,
    )

    log_activity(
        actor=user,
        category=ActivityLog.Category.EXPENSE,
        action="Operating Expense Recorded",
        description=(
            f"Recorded {category.name} expense of ৳{amount:.2f} via {payment_method}"
            + (f" ({notes})" if notes else "")
        ),
        reference_number=expense.expense_number,
        metadata={
            "expense_id": str(expense.id),
            "category": category.name,
            "amount": f"{amount:.2f}",
            "payment_method": payment_method,
        },
    )

    return Expense.objects.select_related(
        "branch",
        "category",
        "category__account",
        "recorded_by",
    ).get(pk=expense.pk)

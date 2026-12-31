from django.db import IntegrityError, transaction

from core.models import ActivityLog
from core.services import log_activity, notify_low_stock_if_needed

from .models import BranchStock, StockMovement, StockTransfer


@transaction.atomic
def adjust_stock(
    branch,
    variant,
    quantity_change: int,
    movement_type: str,
    user,
    reference_id: str = "",
    notes: str = "",
    allow_negative: bool = False,
) -> StockMovement:
    """
    Atomically adjust BranchStock for (branch, variant) using row-level locking
    and append an immutable StockMovement ledger record.
    """
    if quantity_change == 0:
        raise ValueError("quantity_change must be non-zero.")

    valid_types = {choice[0] for choice in StockMovement.MovementType.choices}
    if movement_type not in valid_types:
        raise ValueError(f"Invalid movement_type: {movement_type}")

    stock = (
        BranchStock.objects.select_for_update()
        .filter(branch=branch, variant=variant)
        .first()
    )
    if stock is None:
        try:
            with transaction.atomic():
                BranchStock.objects.create(branch=branch, variant=variant, quantity=0)
        except IntegrityError:
            pass
        stock = BranchStock.objects.select_for_update().get(
            branch=branch,
            variant=variant,
        )

    new_balance = stock.quantity + quantity_change
    if not allow_negative and new_balance < 0:
        raise ValueError(
            f"Insufficient stock for {variant.sku} at {branch.code}: "
            f"available {stock.quantity}, requested change {quantity_change}."
        )

    stock.quantity = new_balance
    stock.save(update_fields=["quantity", "updated_at"])

    movement = StockMovement.objects.create(
        branch=branch,
        variant=variant,
        movement_type=movement_type,
        quantity_change=quantity_change,
        balance_after=new_balance,
        reference_id=str(reference_id or ""),
        notes=notes or "",
        created_by=user,
    )
    notify_low_stock_if_needed(branch=branch, variant=variant, balance_after=new_balance)
    if movement_type == StockMovement.MovementType.ADJUSTMENT and user is not None:
        sign = "+" if quantity_change > 0 else ""
        log_activity(
            actor=user,
            category=ActivityLog.Category.STOCK_ISSUE,
            action="Stock Adjusted",
            description=(
                f"Adjusted {variant.product.name} ({variant.sku}) by {sign}{quantity_change} "
                f"at {branch.code} (New balance: {new_balance})"
                + (f" — {notes}" if notes else "")
            ),
            reference_number=reference_id or variant.sku,
            metadata={
                "variant_id": str(variant.id),
                "sku": variant.sku,
                "quantity_change": quantity_change,
                "balance_after": new_balance,
            },
        )
    return movement


@transaction.atomic
def dispatch_transfer(transfer: StockTransfer, user) -> StockTransfer:
    """
    Transition a PENDING StockTransfer to IN_TRANSIT and atomically deduct
    stock (TRANSFER_OUT) from from_branch. Raises ValueError on invalid status
    or insufficient stock.
    """
    locked_transfer = (
        StockTransfer.objects.select_for_update()
        .select_related("from_branch", "to_branch")
        .get(pk=transfer.pk)
    )

    if locked_transfer.status != StockTransfer.Status.PENDING:
        raise ValueError(
            f"Only PENDING transfers can be dispatched (current status: {locked_transfer.status})."
        )

    if locked_transfer.from_branch_id == locked_transfer.to_branch_id:
        raise ValueError("Source and destination branches must be different.")

    items = list(
        locked_transfer.items.select_related("variant").order_by("variant_id")
    )
    if not items:
        raise ValueError("Cannot dispatch a stock transfer with no items.")

    for item in items:
        adjust_stock(
            branch=locked_transfer.from_branch,
            variant=item.variant,
            quantity_change=-item.quantity,
            movement_type=StockMovement.MovementType.TRANSFER_OUT,
            user=user,
            reference_id=locked_transfer.transfer_number,
            notes=f"Dispatched transfer {locked_transfer.transfer_number} to {locked_transfer.to_branch.code}",
        )

    locked_transfer.status = StockTransfer.Status.IN_TRANSIT
    locked_transfer.save(update_fields=["status", "updated_at"])
    return locked_transfer


@transaction.atomic
def receive_transfer(transfer: StockTransfer, user) -> StockTransfer:
    """
    Transition an IN_TRANSIT StockTransfer to RECEIVED and atomically add
    stock (TRANSFER_IN) to to_branch.
    """
    locked_transfer = (
        StockTransfer.objects.select_for_update()
        .select_related("from_branch", "to_branch")
        .get(pk=transfer.pk)
    )

    if locked_transfer.status != StockTransfer.Status.IN_TRANSIT:
        raise ValueError(
            f"Only IN_TRANSIT transfers can be received (current status: {locked_transfer.status})."
        )

    items = list(
        locked_transfer.items.select_related("variant").order_by("variant_id")
    )
    if not items:
        raise ValueError("Cannot receive a stock transfer with no items.")

    for item in items:
        adjust_stock(
            branch=locked_transfer.to_branch,
            variant=item.variant,
            quantity_change=item.quantity,
            movement_type=StockMovement.MovementType.TRANSFER_IN,
            user=user,
            reference_id=locked_transfer.transfer_number,
            notes=f"Received transfer {locked_transfer.transfer_number} from {locked_transfer.from_branch.code}",
        )

    locked_transfer.status = StockTransfer.Status.RECEIVED
    locked_transfer.received_by = user
    locked_transfer.save(update_fields=["status", "received_by", "updated_at"])
    return locked_transfer

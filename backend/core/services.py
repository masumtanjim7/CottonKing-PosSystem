from __future__ import annotations

import re
import secrets

from django.contrib.auth import get_user_model

from .models import ActivityLog, Notification, StaffProfile

User = get_user_model()


def generate_temp_password() -> str:
    """Generate a clean temporary password like CK@4829."""
    return f"CK@{secrets.randbelow(9000) + 1000}"


def get_staff_full_name(user) -> str:
    if user is None:
        return "System"
    full = f"{user.first_name} {user.last_name}".strip()
    return full or user.username


def _normalize_phone_digits(raw: str) -> str:
    return re.sub(r"[^\d+]", "", (raw or "").strip())


def find_user_by_identifier(identifier: str):
    """Look up a Django User by case-insensitive username OR StaffProfile.phone."""
    ident = (identifier or "").strip()
    if not ident:
        return None

    user = User.objects.filter(username__iexact=ident).first()
    if user is not None:
        return user

    profile = (
        StaffProfile.objects.select_related("user")
        .filter(phone__iexact=ident)
        .first()
    )
    if profile is not None:
        return profile.user

    # Fallback normalized BD phone match (e.g., 017... vs +88017... or spaced numbers)
    norm = _normalize_phone_digits(ident)
    if norm and len(re.sub(r"\D", "", norm)) >= 8:
        candidates = {norm}
        digits_only = re.sub(r"\D", "", norm)
        candidates.add(digits_only)
        if digits_only.startswith("880") and len(digits_only) == 13:
            candidates.add("0" + digits_only[3:])
            candidates.add("+" + digits_only)
        elif digits_only.startswith("0") and len(digits_only) == 11:
            candidates.add("880" + digits_only[1:])
            candidates.add("+880" + digits_only[1:])

        profile = (
            StaffProfile.objects.select_related("user")
            .filter(phone__in=candidates)
            .first()
        )
        if profile is not None:
            return profile.user

    return None


def create_notification(
    notification_type: str,
    title: str,
    message: str,
    reference_type: str = "",
    reference_id: str = "",
    link_url: str = "",
    created_for_roles: list[str] | None = None,
    deduplicate_unread: bool = False,
) -> Notification:
    """Create a staff notification, optionally deduplicating against unread alerts for the same reference."""
    roles = list(created_for_roles) if created_for_roles else []
    ref_type = (reference_type or "").strip()
    ref_id = str(reference_id or "").strip()

    if deduplicate_unread and ref_type and ref_id:
        existing = Notification.objects.filter(
            notification_type=notification_type,
            reference_type=ref_type,
            reference_id=ref_id,
            is_read=False,
        ).first()
        if existing is not None:
            existing.title = title[:200]
            existing.message = message
            if link_url:
                existing.link_url = link_url
            existing.save(update_fields=["title", "message", "link_url", "updated_at"])
            return existing

    return Notification.objects.create(
        notification_type=notification_type,
        title=title[:200],
        message=message,
        reference_type=ref_type,
        reference_id=ref_id,
        link_url=link_url or "",
        created_for_roles=roles,
    )


def notify_low_stock_if_needed(branch, variant, balance_after: int) -> Notification | None:
    """Trigger deduplicated LOW_STOCK or OUT_OF_STOCK alert when warehouse balance crosses threshold."""
    threshold = variant.low_stock_threshold if variant.low_stock_threshold is not None else 0
    if balance_after > threshold:
        return None

    ref_id = str(variant.id)
    branch_code = getattr(branch, "code", "WH-01")
    product_name = getattr(variant.product, "name", variant.sku)

    if balance_after <= 0:
        # Mark any older unread LOW_STOCK alert for this variant as superseded
        Notification.objects.filter(
            notification_type=Notification.NotificationType.LOW_STOCK,
            reference_type="VARIANT",
            reference_id=ref_id,
            is_read=False,
        ).update(is_read=True)
        return create_notification(
            notification_type=Notification.NotificationType.OUT_OF_STOCK,
            title=f"Out of Stock: {variant.sku}",
            message=(
                f"{product_name} ({variant.sku}) has dropped to {balance_after} unit(s) "
                f"at {branch_code}. Immediate restock required."
            ),
            reference_type="VARIANT",
            reference_id=ref_id,
            link_url="/inventory",
            created_for_roles=["SUPERADMIN", "ADMIN", "MANAGER"],
            deduplicate_unread=True,
        )

    return create_notification(
        notification_type=Notification.NotificationType.LOW_STOCK,
        title=f"Low Stock Alert: {variant.sku}",
        message=(
            f"{product_name} ({variant.sku}) is down to {balance_after} unit(s) "
            f"(threshold: {threshold}) at {branch_code}."
        ),
        reference_type="VARIANT",
        reference_id=ref_id,
        link_url="/inventory",
        created_for_roles=["SUPERADMIN", "ADMIN", "MANAGER"],
        deduplicate_unread=True,
    )


def log_activity(
    actor,
    category: str,
    action: str,
    description: str = "",
    reference_number: str = "",
    metadata: dict | None = None,
) -> ActivityLog:
    """Append an immutable audit log entry for CottonKing operational events."""
    resolved_actor = (
        actor if actor is not None and getattr(actor, "is_authenticated", False) else None
    )
    return ActivityLog.objects.create(
        actor=resolved_actor,
        category=category,
        action=action[:150],
        description=description or "",
        reference_number=str(reference_number or "")[:100],
        metadata=metadata or {},
    )

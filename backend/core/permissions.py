from rest_framework.permissions import BasePermission, SAFE_METHODS

from .models import StaffProfile


def get_or_create_staff_profile(user) -> StaffProfile:
    """Return the user's StaffProfile, creating one with the default role if missing."""
    default_role = (
        StaffProfile.Role.SUPERADMIN
        if user.is_superuser
        else StaffProfile.Role.CASHIER
    )
    profile, _ = StaffProfile.objects.select_related("branch").get_or_create(
        user=user,
        defaults={"role": default_role},
    )
    return profile


def is_superadmin(user) -> bool:
    if not user or not user.is_authenticated:
        return False
    if user.is_superuser:
        return True
    try:
        profile = user.staff_profile
    except StaffProfile.DoesNotExist:
        return False
    return profile.is_active and profile.role == StaffProfile.Role.SUPERADMIN


class IsSuperAdmin(BasePermission):
    """Allow access strictly to active SuperAdmin staff (or Django superusers)."""

    def has_permission(self, request, view) -> bool:
        return is_superadmin(request.user)


def is_admin_or_superadmin(user) -> bool:
    if not user or not user.is_authenticated:
        return False
    if user.is_superuser:
        return True
    try:
        profile = user.staff_profile
    except StaffProfile.DoesNotExist:
        return False
    return profile.is_active and profile.role in (
        StaffProfile.Role.SUPERADMIN,
        StaffProfile.Role.ADMIN,
    )


class IsAdminOrSuperAdmin(BasePermission):
    """Allow access only to active Admin or SuperAdmin staff (or Django superusers)."""

    def has_permission(self, request, view) -> bool:
        return is_admin_or_superadmin(request.user)


class IsAdminOrReadOnly(BasePermission):
    """Allow read-only access to authenticated users, write access to Admins/SuperAdmins."""

    def has_permission(self, request, view) -> bool:
        if not request.user or not request.user.is_authenticated:
            return False
        if request.method in SAFE_METHODS:
            return True
        return is_admin_or_superadmin(request.user)


def is_manager_or_admin(user) -> bool:
    if not user or not user.is_authenticated:
        return False
    if user.is_superuser:
        return True
    try:
        profile = user.staff_profile
    except StaffProfile.DoesNotExist:
        return False
    return profile.is_active and profile.role in (
        StaffProfile.Role.SUPERADMIN,
        StaffProfile.Role.ADMIN,
        StaffProfile.Role.MANAGER,
    )


class IsManagerOrAdmin(BasePermission):
    """Allow access to active SuperAdmins, Admins, and Managers."""

    def has_permission(self, request, view) -> bool:
        return is_manager_or_admin(request.user)


class IsManagerOrAdminOrReadOnly(BasePermission):
    """Allow read-only access to authenticated users, write access to Managers/Admins/SuperAdmins."""

    def has_permission(self, request, view) -> bool:
        if not request.user or not request.user.is_authenticated:
            return False
        if request.method in SAFE_METHODS:
            return True
        return is_manager_or_admin(request.user)


def is_accountant_or_admin(user) -> bool:
    if not user or not user.is_authenticated:
        return False
    if user.is_superuser:
        return True
    try:
        profile = user.staff_profile
    except StaffProfile.DoesNotExist:
        return False
    return profile.is_active and profile.role in (
        StaffProfile.Role.SUPERADMIN,
        StaffProfile.Role.ADMIN,
        StaffProfile.Role.ACCOUNTANT,
    )


class IsAccountantOrAdmin(BasePermission):
    """Allow access to active SuperAdmins, Admins, and Accountants."""

    def has_permission(self, request, view) -> bool:
        return is_accountant_or_admin(request.user)


class IsAccountantOrAdminOrReadOnly(BasePermission):
    """Allow read-only access to authenticated users, write access to Accountants/Admins/SuperAdmins."""

    def has_permission(self, request, view) -> bool:
        if not request.user or not request.user.is_authenticated:
            return False
        if request.method in SAFE_METHODS:
            return True
        return is_accountant_or_admin(request.user)

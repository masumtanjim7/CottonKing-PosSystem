from drf_spectacular.extensions import OpenApiAuthenticationExtension
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import AuthenticationFailed

from .models import StaffProfile


class ActiveStaffJWTAuthentication(JWTAuthentication):
    """JWT authentication that enforces both user.is_active and staff_profile.is_active on every request."""

    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        if not user.is_active:
            raise AuthenticationFailed("User account is inactive.", code="user_inactive")

        if not user.is_superuser:
            try:
                profile = user.staff_profile
            except StaffProfile.DoesNotExist:
                profile = None
            if profile is not None and not profile.is_active:
                raise AuthenticationFailed(
                    "This staff account has been deactivated.",
                    code="staff_inactive",
                )
        return user


class ActiveStaffJWTAuthenticationScheme(OpenApiAuthenticationExtension):
    target_class = "core.authentication.ActiveStaffJWTAuthentication"
    name = "jwtAuth"

    def get_security_definition(self, auto_schema):
        return {
            "type": "http",
            "scheme": "bearer",
            "bearerFormat": "JWT",
        }

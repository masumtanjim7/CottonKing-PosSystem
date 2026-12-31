import math
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, AuthenticationFailed
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken

from .models import ActivityLog, Attendance, Branch, BusinessSetting, Notification, StaffProfile
from .permissions import get_or_create_staff_profile
from .services import (
    find_user_by_identifier,
    generate_temp_password,
    get_staff_full_name,
    log_activity,
)

User = get_user_model()

MAX_FAILED_LOGIN_ATTEMPTS = 5
LOCKOUT_DURATION_MINUTES = 10


class AccountLockedException(APIException):
    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    default_code = "account_locked"
    default_detail = "Account temporarily locked due to too many failed login attempts."

    def __init__(self, remaining_minutes: int):
        detail = {
            "detail": (
                f"Account temporarily locked due to too many failed login attempts. "
                f"Try again in {remaining_minutes} minute{'s' if remaining_minutes != 1 else ''}."
            ),
            "remaining_minutes": remaining_minutes,
        }
        super().__init__(detail=detail, code=self.default_code)


def build_auth_response_payload(user, profile: StaffProfile) -> dict:
    """Issue fresh JWT tokens and return full auth + staff profile payload."""
    refresh = RefreshToken.for_user(user)
    full_name = get_staff_full_name(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": UserSummarySerializer(user).data,
        "staff_profile": AuthStaffProfileSerializer(profile).data,
        "must_change_password": profile.must_change_password,
        "role": profile.role,
        "staff_id": str(profile.id),
        "full_name": full_name,
        "phone": profile.phone,
    }


class BranchSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = Branch
        fields = ("id", "name", "code", "branch_type")


class BranchSerializer(serializers.ModelSerializer):
    class Meta:
        model = Branch
        fields = (
            "id",
            "name",
            "code",
            "branch_type",
            "address",
            "phone",
            "email",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")


class UserSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = (
            "id",
            "username",
            "email",
            "first_name",
            "last_name",
            "is_active",
            "is_superuser",
        )


class AuthStaffProfileSerializer(serializers.ModelSerializer):
    branch = BranchSummarySerializer(read_only=True)
    has_pos_pin = serializers.SerializerMethodField()

    class Meta:
        model = StaffProfile
        fields = (
            "id",
            "role",
            "branch",
            "phone",
            "employee_code",
            "must_change_password",
            "has_pos_pin",
            "is_active",
        )

    def get_has_pos_pin(self, obj) -> bool:
        return bool(obj.pos_pin)


class LoginResponseSerializer(serializers.Serializer):
    access = serializers.CharField()
    refresh = serializers.CharField()
    user = UserSummarySerializer()
    staff_profile = AuthStaffProfileSerializer()
    must_change_password = serializers.BooleanField()
    role = serializers.CharField()
    staff_id = serializers.UUIDField()
    full_name = serializers.CharField()
    phone = serializers.CharField(allow_blank=True)


class CustomTokenObtainPairSerializer(serializers.Serializer):
    identifier = serializers.CharField(required=False, allow_blank=True, write_only=True)
    username = serializers.CharField(required=False, allow_blank=True, write_only=True)
    password = serializers.CharField(write_only=True, style={"input_type": "password"})

    def validate(self, attrs):
        raw_identifier = (attrs.get("identifier") or attrs.get("username") or "").strip()
        password = attrs.get("password") or ""

        if not raw_identifier:
            raise serializers.ValidationError(
                {"identifier": "Username or phone number is required."}
            )
        if not password:
            raise serializers.ValidationError({"password": "Password is required."})

        user = find_user_by_identifier(raw_identifier)
        if user is None:
            raise AuthenticationFailed("Invalid username/phone or password.")

        profile = get_or_create_staff_profile(user)

        if not user.is_active or (not user.is_superuser and not profile.is_active):
            raise AuthenticationFailed(
                "This staff account is inactive. Contact your SuperAdmin."
            )

        now = timezone.now()
        if profile.locked_until and profile.locked_until > now:
            remaining_seconds = (profile.locked_until - now).total_seconds()
            remaining_minutes = max(1, math.ceil(remaining_seconds / 60))
            raise AccountLockedException(remaining_minutes=remaining_minutes)

        if not user.check_password(password):
            profile.failed_login_attempts = (profile.failed_login_attempts or 0) + 1
            if profile.failed_login_attempts >= MAX_FAILED_LOGIN_ATTEMPTS:
                profile.locked_until = now + timedelta(minutes=LOCKOUT_DURATION_MINUTES)
                profile.save(update_fields=["failed_login_attempts", "locked_until", "updated_at"])
                log_activity(
                    actor=user,
                    category=ActivityLog.Category.AUTH,
                    action="Account Locked (Failed Logins)",
                    description=(
                        f"{get_staff_full_name(user)} (@{user.username}) was locked for "
                        f"{LOCKOUT_DURATION_MINUTES} minutes after {profile.failed_login_attempts} "
                        f"consecutive failed login attempts."
                    ),
                    reference_number=user.username,
                )
                raise AccountLockedException(remaining_minutes=LOCKOUT_DURATION_MINUTES)

            profile.save(update_fields=["failed_login_attempts", "updated_at"])
            raise AuthenticationFailed("Invalid username/phone or password.")

        # Successful login: reset brute-force counters
        if profile.failed_login_attempts or profile.locked_until:
            profile.failed_login_attempts = 0
            profile.locked_until = None
            profile.save(update_fields=["failed_login_attempts", "locked_until", "updated_at"])

        return build_auth_response_payload(user, profile)


class ActiveStaffTokenRefreshSerializer(TokenRefreshSerializer):
    """Ensure deactivated users/staff cannot refresh JWT tokens."""

    def validate(self, attrs):
        refresh = self.token_class(attrs["refresh"])
        user_id = refresh.payload.get("user_id")
        user = User.objects.filter(pk=user_id).first()
        if user is None or not user.is_active:
            raise AuthenticationFailed("User account is inactive.")
        if not user.is_superuser:
            profile = StaffProfile.objects.filter(user=user).first()
            if profile is not None and not profile.is_active:
                raise AuthenticationFailed("This staff account has been deactivated.")
        return super().validate(attrs)


class MeSerializer(serializers.Serializer):
    user = serializers.SerializerMethodField()
    role = serializers.SerializerMethodField()
    branch = serializers.SerializerMethodField()
    staff_profile = serializers.SerializerMethodField()
    must_change_password = serializers.SerializerMethodField()
    staff_id = serializers.SerializerMethodField()
    full_name = serializers.SerializerMethodField()
    phone = serializers.SerializerMethodField()

    def _get_profile(self, obj) -> StaffProfile:
        if not hasattr(self, "_cached_profile") or self._cached_profile.user_id != obj.id:
            self._cached_profile = get_or_create_staff_profile(obj)
        return self._cached_profile

    @extend_schema_field(UserSummarySerializer)
    def get_user(self, obj) -> dict:
        return UserSummarySerializer(obj).data

    def get_role(self, obj) -> str:
        return self._get_profile(obj).role

    @extend_schema_field(BranchSummarySerializer(allow_null=True))
    def get_branch(self, obj) -> dict | None:
        branch = self._get_profile(obj).branch
        return BranchSummarySerializer(branch).data if branch else None

    @extend_schema_field(AuthStaffProfileSerializer)
    def get_staff_profile(self, obj) -> dict:
        return AuthStaffProfileSerializer(self._get_profile(obj)).data

    def get_must_change_password(self, obj) -> bool:
        return self._get_profile(obj).must_change_password

    def get_staff_id(self, obj) -> str:
        return str(self._get_profile(obj).id)

    def get_full_name(self, obj) -> str:
        return get_staff_full_name(obj)

    def get_phone(self, obj) -> str:
        return self._get_profile(obj).phone


class StaffProfileSerializer(serializers.ModelSerializer):
    # Read-only nested info
    user = UserSummarySerializer(read_only=True)
    branch_detail = BranchSummarySerializer(source="branch", read_only=True)
    has_pos_pin = serializers.SerializerMethodField()
    full_name = serializers.SerializerMethodField()
    temp_password = serializers.SerializerMethodField()

    # Write fields for managing the linked Django User
    username = serializers.CharField(write_only=True, max_length=150, required=False)
    password = serializers.CharField(
        write_only=True,
        min_length=6,
        required=False,
        allow_blank=True,
        style={"input_type": "password"},
    )
    auto_generate_password = serializers.BooleanField(
        write_only=True,
        required=False,
        default=False,
    )
    email = serializers.EmailField(write_only=True, required=False, allow_blank=True)
    first_name = serializers.CharField(
        write_only=True,
        max_length=150,
        required=False,
        allow_blank=True,
    )
    last_name = serializers.CharField(
        write_only=True,
        max_length=150,
        required=False,
        allow_blank=True,
    )
    pos_pin = serializers.CharField(
        write_only=True,
        max_length=6,
        required=False,
        allow_blank=True,
    )

    class Meta:
        model = StaffProfile
        fields = (
            "id",
            "user",
            "full_name",
            "username",
            "password",
            "auto_generate_password",
            "temp_password",
            "email",
            "first_name",
            "last_name",
            "role",
            "branch",
            "branch_detail",
            "phone",
            "employee_code",
            "pos_pin",
            "has_pos_pin",
            "must_change_password",
            "failed_login_attempts",
            "locked_until",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "user",
            "full_name",
            "temp_password",
            "branch_detail",
            "has_pos_pin",
            "failed_login_attempts",
            "locked_until",
            "created_at",
            "updated_at",
        )

    def get_has_pos_pin(self, obj) -> bool:
        return bool(obj.pos_pin)

    def get_full_name(self, obj) -> str:
        return get_staff_full_name(obj.user)

    def get_temp_password(self, obj) -> str | None:
        return getattr(obj, "_temp_password", None)

    def validate_pos_pin(self, value: str) -> str:
        pin = (value or "").strip()
        if not pin:
            return ""
        if not pin.isdigit() or not (4 <= len(pin) <= 6):
            raise serializers.ValidationError("POS PIN must be 4 to 6 numeric digits.")
        qs = StaffProfile.objects.filter(pos_pin=pin, is_active=True)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError(
                "This POS PIN is already assigned to another active staff member."
            )
        return pin

    def validate_phone(self, value: str) -> str:
        return (value or "").strip()

    def validate_employee_code(self, value: str | None) -> str | None:
        if value == "":
            return None
        return value

    def validate(self, attrs):
        is_create = self.instance is None

        username = attrs.get("username")
        password = attrs.get("password")
        auto_gen = attrs.get("auto_generate_password", False)

        if is_create:
            if not username:
                raise serializers.ValidationError({"username": "This field is required."})
            if not auto_gen and not password:
                raise serializers.ValidationError(
                    {"password": "Provide a password or enable auto_generate_password."}
                )
            if password and len(password) < 6:
                raise serializers.ValidationError(
                    {"password": "Password must be at least 6 characters."}
                )
            if User.objects.filter(username__iexact=username).exists():
                raise serializers.ValidationError(
                    {"username": "A user with that username already exists."}
                )
        elif username is not None:
            if (
                User.objects.exclude(pk=self.instance.user_id)
                .filter(username__iexact=username)
                .exists()
            ):
                raise serializers.ValidationError(
                    {"username": "A user with that username already exists."}
                )

        # Prevent non-superadmins from assigning SUPERADMIN role
        requested_role = attrs.get("role")
        request = self.context.get("request")
        if requested_role == StaffProfile.Role.SUPERADMIN and request and request.user.is_authenticated:
            acting_user = request.user
            is_super = acting_user.is_superuser or (
                hasattr(acting_user, "staff_profile")
                and acting_user.staff_profile.role == StaffProfile.Role.SUPERADMIN
            )
            if not is_super:
                raise serializers.ValidationError(
                    {"role": "Only a Super Admin can assign the SUPERADMIN role."}
                )

        return attrs

    @transaction.atomic
    def create(self, validated_data):
        username = validated_data.pop("username").strip()
        auto_gen = validated_data.pop("auto_generate_password", False)
        raw_password = validated_data.pop("password", "") or ""
        temp_password = None
        if auto_gen or not raw_password:
            temp_password = generate_temp_password()
            raw_password = temp_password
            validated_data["must_change_password"] = True

        email = validated_data.pop("email", "")
        first_name = validated_data.pop("first_name", "")
        last_name = validated_data.pop("last_name", "")
        is_active = validated_data.get("is_active", True)

        user = User.objects.create_user(
            username=username,
            password=raw_password,
            email=email,
            first_name=first_name,
            last_name=last_name,
            is_active=is_active,
        )

        # post_save signal auto-creates the StaffProfile; update it cleanly with provided fields
        profile, _ = StaffProfile.objects.get_or_create(user=user)
        for field, value in validated_data.items():
            setattr(profile, field, value)
        profile.save()
        if temp_password is not None:
            profile._temp_password = temp_password

        request = self.context.get("request")
        actor = request.user if request and request.user.is_authenticated else None
        log_activity(
            actor=actor,
            category=ActivityLog.Category.AUTH,
            action="Staff Account Created",
            description=(
                f"Created staff account for {get_staff_full_name(user)} (@{user.username}) "
                f"with role {profile.role}."
            ),
            reference_number=user.username,
            metadata={"role": profile.role, "auto_generated_password": bool(temp_password)},
        )
        return profile

    @transaction.atomic
    def update(self, instance, validated_data):
        user = instance.user
        user_updated = False

        for user_field in ("username", "email", "first_name", "last_name"):
            if user_field in validated_data:
                setattr(user, user_field, validated_data.pop(user_field))
                user_updated = True

        password = validated_data.pop("password", None)
        if password:
            user.set_password(password)
            user_updated = True

        if "is_active" in validated_data:
            user.is_active = validated_data["is_active"]
            user_updated = True

        if user_updated:
            user.save()

        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()
        return instance


class AttendanceSerializer(serializers.ModelSerializer):
    staff_name = serializers.SerializerMethodField()
    staff_employee_code = serializers.CharField(
        source="staff.employee_code",
        read_only=True,
    )
    branch_detail = BranchSummarySerializer(source="branch", read_only=True)

    class Meta:
        model = Attendance
        fields = (
            "id",
            "staff",
            "staff_name",
            "staff_employee_code",
            "branch",
            "branch_detail",
            "date",
            "status",
            "check_in",
            "check_out",
            "notes",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "staff_name", "staff_employee_code", "branch_detail", "created_at", "updated_at")

    def get_staff_name(self, obj) -> str:
        return obj.staff.user.get_full_name() or obj.staff.user.username


class AttendanceBulkItemSerializer(serializers.Serializer):
    staff = serializers.PrimaryKeyRelatedField(queryset=StaffProfile.objects.all())
    status = serializers.ChoiceField(choices=Attendance.Status.choices)
    check_in = serializers.DateTimeField(required=False, allow_null=True)
    check_out = serializers.DateTimeField(required=False, allow_null=True)
    notes = serializers.CharField(required=False, allow_blank=True, default="")


class AttendanceBulkMarkSerializer(serializers.Serializer):
    date = serializers.DateField(required=False)
    branch = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        required=False,
        allow_null=True,
    )
    entries = AttendanceBulkItemSerializer(many=True)

    def validate_entries(self, value):
        if not value:
            raise serializers.ValidationError("At least one attendance entry is required.")
        return value


class AttendanceBulkMarkResponseSerializer(serializers.Serializer):
    date = serializers.DateField()
    updated_count = serializers.IntegerField()
    records = AttendanceSerializer(many=True)


class AttendanceDayCellSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    status = serializers.ChoiceField(choices=Attendance.Status.choices)
    check_in = serializers.DateTimeField(allow_null=True)
    check_out = serializers.DateTimeField(allow_null=True)
    notes = serializers.CharField()


class AttendanceMonthSummarySerializer(serializers.Serializer):
    present = serializers.IntegerField()
    absent = serializers.IntegerField()
    late = serializers.IntegerField()
    half_day = serializers.IntegerField()
    leave = serializers.IntegerField()


class AttendanceSheetEmployeeRowSerializer(serializers.Serializer):
    staff_id = serializers.UUIDField()
    staff_name = serializers.CharField()
    username = serializers.CharField()
    employee_code = serializers.CharField(allow_null=True)
    role = serializers.CharField()
    branch_code = serializers.CharField(allow_null=True)
    days = serializers.DictField(child=AttendanceDayCellSerializer())
    summary = AttendanceMonthSummarySerializer()


class AttendanceSheetResponseSerializer(serializers.Serializer):
    month = serializers.CharField()
    year = serializers.IntegerField()
    month_number = serializers.IntegerField()
    days_in_month = serializers.IntegerField()
    dates = serializers.ListField(child=serializers.CharField())
    employees = AttendanceSheetEmployeeRowSerializer(many=True)


class AttendanceCheckInSerializer(serializers.Serializer):
    branch = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        required=False,
        allow_null=True,
        help_text="Optional branch UUID. Defaults to the logged-in staff member's assigned branch.",
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")


class AttendanceCheckOutSerializer(serializers.Serializer):
    notes = serializers.CharField(required=False, allow_blank=True, default="")


class BusinessSettingSerializer(serializers.ModelSerializer):
    class Meta:
        model = BusinessSetting
        fields = (
            "id",
            "company_name",
            "currency_symbol",
            "default_vat_rate",
            "receipt_header",
            "receipt_footer",
            "tax_registration_no",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")


class StaffDirectoryOptionSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source="user.username", read_only=True)
    name = serializers.SerializerMethodField()

    class Meta:
        model = StaffProfile
        fields = ("id", "name", "username", "role", "employee_code")
        read_only_fields = fields

    def get_name(self, obj) -> str:
        full = f"{obj.user.first_name} {obj.user.last_name}".strip()
        return full or obj.user.username


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = (
            "id",
            "notification_type",
            "title",
            "message",
            "reference_type",
            "reference_id",
            "link_url",
            "is_read",
            "created_for_roles",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class NotificationMarkAllReadResponseSerializer(serializers.Serializer):
    marked_count = serializers.IntegerField()


class ActivityLogSerializer(serializers.ModelSerializer):
    actor_username = serializers.CharField(
        source="actor.username",
        read_only=True,
        default=None,
    )
    actor_name = serializers.SerializerMethodField()

    class Meta:
        model = ActivityLog
        fields = (
            "id",
            "actor",
            "actor_username",
            "actor_name",
            "category",
            "action",
            "description",
            "reference_number",
            "metadata",
            "created_at",
        )
        read_only_fields = fields

    def get_actor_name(self, obj) -> str:
        if obj.actor is None:
            return "System"
        full = f"{obj.actor.first_name} {obj.actor.last_name}".strip()
        return full or obj.actor.username


class StaffResetPasswordResponseSerializer(serializers.Serializer):
    username = serializers.CharField()
    phone = serializers.CharField(allow_blank=True)
    full_name = serializers.CharField()
    role = serializers.CharField()
    temp_password = serializers.CharField()


class ForgotPasswordRequestSerializer(serializers.Serializer):
    identifier = serializers.CharField(max_length=150)


class ForgotPasswordResponseSerializer(serializers.Serializer):
    detail = serializers.CharField()


class ChangePasswordRequestSerializer(serializers.Serializer):
    current_password = serializers.CharField(
        required=False,
        allow_blank=True,
        write_only=True,
        style={"input_type": "password"},
    )
    new_password = serializers.CharField(
        min_length=6,
        write_only=True,
        style={"input_type": "password"},
    )
    pos_pin = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=6,
        write_only=True,
    )

    def validate_pos_pin(self, value: str) -> str:
        pin = (value or "").strip()
        if not pin:
            return ""
        if not pin.isdigit() or not (4 <= len(pin) <= 6):
            raise serializers.ValidationError("POS PIN must be 4 to 6 numeric digits.")
        return pin


class ChangePasswordResponseSerializer(serializers.Serializer):
    detail = serializers.CharField()
    must_change_password = serializers.BooleanField()
    has_pos_pin = serializers.BooleanField()
    staff_profile = AuthStaffProfileSerializer()


class PinSwitchRequestSerializer(serializers.Serializer):
    pos_pin = serializers.CharField(min_length=4, max_length=6, write_only=True)

    def validate_pos_pin(self, value: str) -> str:
        pin = (value or "").strip()
        if not pin.isdigit() or not (4 <= len(pin) <= 6):
            raise serializers.ValidationError("POS PIN must be 4 to 6 numeric digits.")
        return pin

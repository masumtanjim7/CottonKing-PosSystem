from django.contrib.auth import get_user_model
from django.db import transaction
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from .models import ActivityLog, Attendance, Branch, BusinessSetting, Notification, StaffProfile
from .permissions import get_or_create_staff_profile

User = get_user_model()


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

    class Meta:
        model = StaffProfile
        fields = (
            "id",
            "role",
            "branch",
            "phone",
            "employee_code",
            "is_active",
        )


class LoginResponseSerializer(serializers.Serializer):
    access = serializers.CharField()
    refresh = serializers.CharField()
    user = UserSummarySerializer()
    staff_profile = AuthStaffProfileSerializer()


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    def validate(self, attrs):
        data = super().validate(attrs)
        profile = get_or_create_staff_profile(self.user)

        if not self.user.is_superuser and not profile.is_active:
            raise AuthenticationFailed("This staff account is inactive.")

        data["user"] = UserSummarySerializer(self.user).data
        data["staff_profile"] = AuthStaffProfileSerializer(profile).data
        return data


class MeSerializer(serializers.Serializer):
    user = serializers.SerializerMethodField()
    role = serializers.SerializerMethodField()
    branch = serializers.SerializerMethodField()
    staff_profile = serializers.SerializerMethodField()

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


class StaffProfileSerializer(serializers.ModelSerializer):
    # Read-only nested info
    user = UserSummarySerializer(read_only=True)
    branch_detail = BranchSummarySerializer(source="branch", read_only=True)
    has_pos_pin = serializers.SerializerMethodField()

    # Write fields for managing the linked Django User
    username = serializers.CharField(write_only=True, max_length=150, required=False)
    password = serializers.CharField(
        write_only=True,
        min_length=6,
        required=False,
        style={"input_type": "password"},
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
            "username",
            "password",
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
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "user", "branch_detail", "has_pos_pin", "created_at", "updated_at")

    def get_has_pos_pin(self, obj) -> bool:
        return bool(obj.pos_pin)

    def validate_pos_pin(self, value: str) -> str:
        if value and not value.isdigit():
            raise serializers.ValidationError("POS PIN must contain digits only.")
        return value

    def validate_employee_code(self, value: str | None) -> str | None:
        if value == "":
            return None
        return value

    def validate(self, attrs):
        is_create = self.instance is None

        username = attrs.get("username")
        password = attrs.get("password")

        if is_create:
            if not username:
                raise serializers.ValidationError({"username": "This field is required."})
            if not password:
                raise serializers.ValidationError({"password": "This field is required."})
            if User.objects.filter(username=username).exists():
                raise serializers.ValidationError(
                    {"username": "A user with that username already exists."}
                )
        elif username is not None:
            if User.objects.exclude(pk=self.instance.user_id).filter(username=username).exists():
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
        username = validated_data.pop("username")
        password = validated_data.pop("password")
        email = validated_data.pop("email", "")
        first_name = validated_data.pop("first_name", "")
        last_name = validated_data.pop("last_name", "")
        is_active = validated_data.get("is_active", True)

        user = User.objects.create_user(
            username=username,
            password=password,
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

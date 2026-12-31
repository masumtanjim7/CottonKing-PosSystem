import calendar
from datetime import date as dt_date

import django_filters
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenRefreshView

from .models import (
    ActivityLog,
    Attendance,
    Branch,
    BusinessSetting,
    Notification,
    StaffProfile,
    get_default_warehouse,
)
from .permissions import (
    IsAdminOrReadOnly,
    IsAdminOrSuperAdmin,
    IsSuperAdmin,
    get_or_create_staff_profile,
)
from .serializers import (
    ActiveStaffTokenRefreshSerializer,
    ActivityLogSerializer,
    AttendanceBulkMarkResponseSerializer,
    AttendanceBulkMarkSerializer,
    AttendanceCheckInSerializer,
    AttendanceCheckOutSerializer,
    AttendanceSerializer,
    AttendanceSheetResponseSerializer,
    BranchSerializer,
    BusinessSettingSerializer,
    ChangePasswordRequestSerializer,
    ChangePasswordResponseSerializer,
    CustomTokenObtainPairSerializer,
    ForgotPasswordRequestSerializer,
    ForgotPasswordResponseSerializer,
    LoginResponseSerializer,
    MeSerializer,
    NotificationMarkAllReadResponseSerializer,
    NotificationSerializer,
    PinSwitchRequestSerializer,
    StaffDirectoryOptionSerializer,
    StaffProfileSerializer,
    StaffResetPasswordResponseSerializer,
    build_auth_response_payload,
)
from .services import (
    create_notification,
    find_user_by_identifier,
    generate_temp_password,
    get_staff_full_name,
    log_activity,
)


class LoginView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Auth"],
        request=CustomTokenObtainPairSerializer,
        responses={200: LoginResponseSerializer},
    )
    def post(self, request):
        serializer = CustomTokenObtainPairSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(serializer.validated_data, status=status.HTTP_200_OK)


@extend_schema(tags=["Auth"])
class RefreshView(TokenRefreshView):
    permission_classes = [AllowAny]
    serializer_class = ActiveStaffTokenRefreshSerializer


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Auth"], responses={200: MeSerializer})
    def get(self, request):
        serializer = MeSerializer(request.user)
        return Response(serializer.data, status=status.HTTP_200_OK)


class ForgotPasswordView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Auth"],
        request=ForgotPasswordRequestSerializer,
        responses={200: ForgotPasswordResponseSerializer},
    )
    def post(self, request):
        serializer = ForgotPasswordRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        identifier = serializer.validated_data["identifier"].strip()

        user = find_user_by_identifier(identifier)
        if user is not None and user.is_active:
            profile = get_or_create_staff_profile(user)
            if user.is_superuser or profile.is_active:
                full_name = get_staff_full_name(user)
                create_notification(
                    notification_type=Notification.NotificationType.PASSWORD_RESET_REQUEST,
                    title=f"Password Reset Requested: {full_name}",
                    message=(
                        f"{full_name} ({profile.role}) requested a password reset "
                        f"for @{user.username}{f' ({profile.phone})' if profile.phone else ''}. "
                        f"Open Staff Directory to generate a temporary password."
                    ),
                    reference_type="STAFF",
                    reference_id=str(profile.id),
                    link_url="/staff",
                    created_for_roles=[StaffProfile.Role.SUPERADMIN],
                    deduplicate_unread=True,
                )
                log_activity(
                    actor=user,
                    category=ActivityLog.Category.AUTH,
                    action="Password Reset Requested",
                    description=(
                        f"{full_name} (@{user.username}, {profile.role}) submitted an in-app "
                        f"password reset request."
                    ),
                    reference_number=user.username,
                )

        # Always return generic response so account existence is never leaked
        return Response(
            {
                "detail": (
                    "If an active account matches that username or phone number, "
                    "the SuperAdmin has been notified to reset your password."
                )
            },
            status=status.HTTP_200_OK,
        )


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["Auth"],
        request=ChangePasswordRequestSerializer,
        responses={200: ChangePasswordResponseSerializer},
    )
    def post(self, request):
        serializer = ChangePasswordRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        user = request.user
        profile = get_or_create_staff_profile(user)
        current_password = data.get("current_password") or ""
        new_password = data["new_password"]
        pos_pin = data.get("pos_pin")

        if not profile.must_change_password:
            if not current_password:
                return Response(
                    {"detail": "Current password is required."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if not user.check_password(current_password):
                return Response(
                    {"detail": "Current password is incorrect."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        elif current_password and not user.check_password(current_password):
            return Response(
                {"detail": "Current password is incorrect."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if pos_pin:
            pin_taken = (
                StaffProfile.objects.filter(pos_pin=pos_pin, is_active=True)
                .exclude(pk=profile.pk)
                .exists()
            )
            if pin_taken:
                return Response(
                    {"detail": "This POS PIN is already in use by another active staff member."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        with transaction.atomic():
            user.set_password(new_password)
            user.save(update_fields=["password"])

            was_forced = profile.must_change_password
            profile.must_change_password = False
            update_fields = ["must_change_password", "updated_at"]
            if pos_pin is not None and pos_pin != "":
                profile.pos_pin = pos_pin
                update_fields.append("pos_pin")
            profile.save(update_fields=update_fields)

            log_activity(
                actor=user,
                category=ActivityLog.Category.AUTH,
                action=(
                    "First-Time Password Set"
                    if was_forced
                    else "Password Changed"
                ),
                description=(
                    f"{get_staff_full_name(user)} (@{user.username}) updated their password"
                    + (" and POS PIN." if pos_pin else ".")
                ),
                reference_number=user.username,
            )

        from .serializers import AuthStaffProfileSerializer

        return Response(
            {
                "detail": "Password updated successfully.",
                "must_change_password": False,
                "has_pos_pin": bool(profile.pos_pin),
                "staff_profile": AuthStaffProfileSerializer(profile).data,
            },
            status=status.HTTP_200_OK,
        )


class PinSwitchView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["Auth"],
        request=PinSwitchRequestSerializer,
        responses={200: LoginResponseSerializer},
    )
    def post(self, request):
        serializer = PinSwitchRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        pin = serializer.validated_data["pos_pin"]

        target_profile = (
            StaffProfile.objects.select_related("user", "branch")
            .filter(pos_pin=pin, is_active=True, user__is_active=True)
            .first()
        )
        if target_profile is None:
            return Response(
                {"detail": "Invalid POS PIN or inactive staff account."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        now = timezone.now()
        if target_profile.locked_until and target_profile.locked_until > now:
            return Response(
                {"detail": "Target staff account is temporarily locked."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        target_user = target_profile.user
        log_activity(
            actor=request.user,
            category=ActivityLog.Category.AUTH,
            action="POS Operator Switched (PIN)",
            description=(
                f"Switched active session from {get_staff_full_name(request.user)} "
                f"(@{request.user.username}) to {get_staff_full_name(target_user)} "
                f"(@{target_user.username}, {target_profile.role})."
            ),
            reference_number=target_user.username,
            metadata={
                "from_username": request.user.username,
                "to_username": target_user.username,
                "to_role": target_profile.role,
            },
        )

        payload = build_auth_response_payload(target_user, target_profile)
        return Response(payload, status=status.HTTP_200_OK)


@extend_schema(tags=["Branches"])
class BranchViewSet(viewsets.ModelViewSet):
    queryset = Branch.objects.all()
    serializer_class = BranchSerializer
    permission_classes = [IsAdminOrReadOnly]
    filterset_fields = ["branch_type", "is_active"]
    search_fields = ["name", "code", "phone", "email", "address"]
    ordering_fields = ["code", "name", "created_at"]


@extend_schema(tags=["Staff"])
class StaffProfileViewSet(viewsets.ModelViewSet):
    queryset = StaffProfile.objects.select_related("user", "branch").all()
    serializer_class = StaffProfileSerializer
    permission_classes = [IsAdminOrSuperAdmin]
    filterset_fields = ["role", "branch", "is_active"]
    search_fields = [
        "user__username",
        "user__first_name",
        "user__last_name",
        "user__email",
        "employee_code",
        "phone",
    ]
    ordering_fields = ["user__username", "role", "created_at"]

    def perform_destroy(self, instance):
        if instance.user_id == self.request.user.id:
            raise ValidationError("You cannot delete your own staff account.")
        # Deleting the linked User cascades cleanly to StaffProfile without leaving orphans.
        instance.user.delete()

    @extend_schema(responses={200: StaffDirectoryOptionSerializer(many=True)})
    @action(
        detail=False,
        methods=["get"],
        url_path="directory",
        permission_classes=[IsAuthenticated],
    )
    def directory_action(self, request):
        """Lightweight active staff list for POS/Order dropdowns (Order Taker, Packer, Delivery)."""
        qs = (
            StaffProfile.objects.select_related("user")
            .filter(is_active=True, user__is_active=True)
            .order_by("user__first_name", "user__username")
        )
        serializer = StaffDirectoryOptionSerializer(qs, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(
        request=None,
        responses={200: StaffResetPasswordResponseSerializer},
    )
    @action(
        detail=True,
        methods=["post"],
        url_path="reset-password",
        permission_classes=[IsSuperAdmin],
    )
    def reset_password_action(self, request, pk=None):
        """SuperAdmin-only 1-click temporary password reset + lockout clear."""
        profile = self.get_object()
        target_user = profile.user
        temp_password = generate_temp_password()

        with transaction.atomic():
            target_user.set_password(temp_password)
            target_user.save(update_fields=["password"])

            profile.must_change_password = True
            profile.failed_login_attempts = 0
            profile.locked_until = None
            profile.save(
                update_fields=[
                    "must_change_password",
                    "failed_login_attempts",
                    "locked_until",
                    "updated_at",
                ]
            )

            full_name = get_staff_full_name(target_user)
            log_activity(
                actor=request.user,
                category=ActivityLog.Category.AUTH,
                action="Password Reset by SuperAdmin",
                description=(
                    f"Generated temporary password and forced first-login change for "
                    f"{full_name} (@{target_user.username}, {profile.role})."
                ),
                reference_number=target_user.username,
            )

        return Response(
            {
                "username": target_user.username,
                "phone": profile.phone,
                "full_name": full_name,
                "role": profile.role,
                "temp_password": temp_password,
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        request=None,
        responses={200: StaffProfileSerializer},
    )
    @action(
        detail=True,
        methods=["post"],
        url_path="toggle-active",
        permission_classes=[IsSuperAdmin],
    )
    def toggle_active_action(self, request, pk=None):
        """SuperAdmin-only atomic activation/deactivation toggle (preserves all history)."""
        profile = self.get_object()
        target_user = profile.user

        if target_user.id == request.user.id:
            return Response(
                {"detail": "You cannot deactivate your own SuperAdmin account."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        new_state = not (profile.is_active and target_user.is_active)
        with transaction.atomic():
            target_user.is_active = new_state
            target_user.save(update_fields=["is_active"])

            profile.is_active = new_state
            update_fields = ["is_active", "updated_at"]
            if new_state:
                profile.failed_login_attempts = 0
                profile.locked_until = None
                update_fields.extend(["failed_login_attempts", "locked_until"])
            profile.save(update_fields=update_fields)

            full_name = get_staff_full_name(target_user)
            log_activity(
                actor=request.user,
                category=ActivityLog.Category.AUTH,
                action="Staff Account Activated" if new_state else "Staff Account Deactivated",
                description=(
                    f"{full_name} (@{target_user.username}, {profile.role}) was "
                    f"{'reactivated' if new_state else 'deactivated (active sessions invalidated)'}."
                ),
                reference_number=target_user.username,
            )

        return Response(
            StaffProfileSerializer(profile, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


@extend_schema(tags=["Attendance"])
class AttendanceViewSet(viewsets.ModelViewSet):
    serializer_class = AttendanceSerializer
    permission_classes = [IsSuperAdmin]
    filterset_fields = ["staff", "branch", "date", "status"]
    search_fields = [
        "staff__user__username",
        "staff__employee_code",
        "branch__code",
        "branch__name",
        "notes",
    ]
    ordering_fields = ["date", "check_in", "check_out", "status"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Attendance.objects.none()
        return Attendance.objects.select_related("staff", "staff__user", "branch").all()

    @extend_schema(
        parameters=[
            OpenApiParameter(
                name="month",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Month in YYYY-MM format (defaults to current month).",
            )
        ],
        responses={200: AttendanceSheetResponseSerializer},
    )
    @action(detail=False, methods=["get"], url_path="sheet")
    def sheet_action(self, request):
        month_param = request.query_params.get("month")
        today = timezone.localdate()
        if month_param:
            parts = month_param.strip().split("-")
            if len(parts) != 2 or not parts[0].isdigit() or not parts[1].isdigit():
                return Response(
                    {"detail": "Invalid month format. Expected YYYY-MM."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            year, month_num = int(parts[0]), int(parts[1])
            if not (1 <= month_num <= 12):
                return Response(
                    {"detail": "Month must be between 01 and 12."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            year, month_num = today.year, today.month

        days_in_month = calendar.monthrange(year, month_num)[1]
        month_str = f"{year:04d}-{month_num:02d}"
        dates = [dt_date(year, month_num, d).isoformat() for d in range(1, days_in_month + 1)]

        active_staff = list(
            StaffProfile.objects.select_related("user", "branch")
            .filter(is_active=True)
            .order_by("user__username")
        )
        month_records = (
            Attendance.objects.filter(date__year=year, date__month=month_num)
            .select_related("staff")
        )

        records_by_staff: dict = {}
        for rec in month_records:
            records_by_staff.setdefault(rec.staff_id, {})[rec.date.isoformat()] = {
                "id": rec.id,
                "status": rec.status,
                "check_in": rec.check_in,
                "check_out": rec.check_out,
                "notes": rec.notes,
            }

        employees = []
        for staff in active_staff:
            days_map = records_by_staff.get(staff.id, {})
            summary = {
                "present": 0,
                "absent": 0,
                "late": 0,
                "half_day": 0,
                "leave": 0,
            }
            for cell in days_map.values():
                st = cell["status"]
                if st == Attendance.Status.PRESENT:
                    summary["present"] += 1
                elif st == Attendance.Status.ABSENT:
                    summary["absent"] += 1
                elif st == Attendance.Status.LATE:
                    summary["late"] += 1
                elif st == Attendance.Status.HALF_DAY:
                    summary["half_day"] += 1
                elif st == Attendance.Status.LEAVE:
                    summary["leave"] += 1

            employees.append(
                {
                    "staff_id": staff.id,
                    "staff_name": staff.user.get_full_name() or staff.user.username,
                    "username": staff.user.username,
                    "employee_code": staff.employee_code,
                    "role": staff.role,
                    "branch_code": staff.branch.code if staff.branch_id else None,
                    "days": days_map,
                    "summary": summary,
                }
            )

        return Response(
            {
                "month": month_str,
                "year": year,
                "month_number": month_num,
                "days_in_month": days_in_month,
                "dates": dates,
                "employees": employees,
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        request=AttendanceBulkMarkSerializer,
        responses={200: AttendanceBulkMarkResponseSerializer},
    )
    @action(detail=False, methods=["post"], url_path="bulk-mark")
    def bulk_mark_action(self, request):
        serializer = AttendanceBulkMarkSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        target_date = data.get("date") or timezone.localdate()
        override_branch = data.get("branch")
        default_wh = get_default_warehouse()

        updated_records = []
        with transaction.atomic():
            for entry in data["entries"]:
                staff = entry["staff"]
                att_status = entry["status"]
                branch = override_branch or staff.branch or default_wh

                defaults = {
                    "branch": branch,
                    "status": att_status,
                    "notes": entry.get("notes", ""),
                }
                if "check_in" in entry:
                    defaults["check_in"] = entry["check_in"]
                elif att_status in (Attendance.Status.ABSENT, Attendance.Status.LEAVE):
                    defaults["check_in"] = None

                if "check_out" in entry:
                    defaults["check_out"] = entry["check_out"]
                elif att_status in (Attendance.Status.ABSENT, Attendance.Status.LEAVE):
                    defaults["check_out"] = None

                record, _ = Attendance.objects.update_or_create(
                    staff=staff,
                    date=target_date,
                    defaults=defaults,
                )
                updated_records.append(record)

        refreshed = Attendance.objects.select_related(
            "staff", "staff__user", "branch"
        ).filter(id__in=[r.id for r in updated_records])

        return Response(
            {
                "date": target_date,
                "updated_count": len(updated_records),
                "records": AttendanceSerializer(refreshed, many=True).data,
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        request=AttendanceCheckInSerializer,
        responses={201: AttendanceSerializer},
    )
    @action(detail=False, methods=["post"], url_path="check-in")
    def check_in(self, request):
        serializer = AttendanceCheckInSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        profile = get_or_create_staff_profile(request.user)
        branch = serializer.validated_data.get("branch") or profile.branch or get_default_warehouse()
        if branch is None:
            return Response(
                {"detail": "Branch is required because no default warehouse is configured."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        today = timezone.localdate()
        existing = Attendance.objects.filter(staff=profile, date=today).first()
        if existing is not None and existing.check_in is not None and existing.check_out is None:
            return Response(
                {"detail": "You already have an active check-in for today. Please check out first."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        attendance, _ = Attendance.objects.update_or_create(
            staff=profile,
            date=today,
            defaults={
                "branch": branch,
                "status": Attendance.Status.PRESENT,
                "check_in": timezone.now(),
                "check_out": None,
                "notes": serializer.validated_data.get("notes", ""),
            },
        )
        return Response(
            AttendanceSerializer(attendance).data,
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        request=AttendanceCheckOutSerializer,
        responses={200: AttendanceSerializer},
    )
    @action(detail=False, methods=["post"], url_path="check-out")
    def check_out(self, request):
        serializer = AttendanceCheckOutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        profile = get_or_create_staff_profile(request.user)
        open_record = (
            Attendance.objects.select_related("staff", "staff__user", "branch")
            .filter(staff=profile, check_in__isnull=False, check_out__isnull=True)
            .order_by("-date", "-check_in")
            .first()
        )
        if open_record is None:
            return Response(
                {"detail": "No active check-in found to check out from."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        open_record.check_out = timezone.now()
        notes = serializer.validated_data.get("notes", "").strip()
        if notes:
            open_record.notes = f"{open_record.notes}\n{notes}".strip() if open_record.notes else notes
        open_record.save(update_fields=["check_out", "notes", "updated_at"])

        return Response(
            AttendanceSerializer(open_record).data,
            status=status.HTTP_200_OK,
        )


class BusinessSettingView(APIView):
    permission_classes = [IsAdminOrReadOnly]

    @extend_schema(tags=["Settings"], responses={200: BusinessSettingSerializer})
    def get(self, request):
        setting = BusinessSetting.get_solo()
        serializer = BusinessSettingSerializer(setting)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Settings"],
        request=BusinessSettingSerializer,
        responses={200: BusinessSettingSerializer},
    )
    def patch(self, request):
        setting = BusinessSetting.get_solo()
        serializer = BusinessSettingSerializer(setting, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_200_OK)


class NotificationFilter(django_filters.FilterSet):
    unread_only = django_filters.BooleanFilter(method="filter_unread_only")

    class Meta:
        model = Notification
        fields = ["notification_type", "is_read", "reference_type", "unread_only"]

    def filter_unread_only(self, queryset, name, value):
        if value is True:
            return queryset.filter(is_read=False)
        return queryset


@extend_schema(tags=["Notifications"])
class NotificationViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = Notification.objects.all()
    serializer_class = NotificationSerializer
    permission_classes = [IsAuthenticated]
    filterset_class = NotificationFilter
    search_fields = ["title", "message", "reference_id"]
    ordering_fields = ["created_at", "is_read", "notification_type"]

    def _scoped_queryset(self):
        base = Notification.objects.all()
        user = getattr(self.request, "user", None)
        if not user or not user.is_authenticated:
            return base.none()
        if user.is_superuser:
            return base
        profile = get_or_create_staff_profile(user)
        if profile.role == StaffProfile.Role.SUPERADMIN:
            return base
        return base.filter(
            Q(created_for_roles=[]) | Q(created_for_roles__contains=[profile.role])
        )

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Notification.objects.none()
        return self._scoped_queryset()

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        unread_count = self._scoped_queryset().filter(is_read=False).count()
        if isinstance(response.data, dict):
            response.data["unread_count"] = unread_count
        return response

    @extend_schema(request=None, responses={200: NotificationSerializer})
    @action(detail=True, methods=["post"], url_path="mark-read")
    def mark_read_action(self, request, pk=None):
        notification = self.get_object()
        if not notification.is_read:
            notification.is_read = True
            notification.save(update_fields=["is_read", "updated_at"])
        return Response(NotificationSerializer(notification).data, status=status.HTTP_200_OK)

    @extend_schema(request=None, responses={200: NotificationMarkAllReadResponseSerializer})
    @action(detail=False, methods=["post"], url_path="mark-all-read")
    def mark_all_read_action(self, request):
        marked = self._scoped_queryset().filter(is_read=False).update(is_read=True)
        return Response({"marked_count": marked}, status=status.HTTP_200_OK)


class ActivityLogFilter(django_filters.FilterSet):
    start_date = django_filters.DateFilter(field_name="created_at__date", lookup_expr="gte")
    end_date = django_filters.DateFilter(field_name="created_at__date", lookup_expr="lte")
    q = django_filters.CharFilter(method="filter_q")

    class Meta:
        model = ActivityLog
        fields = ["category", "actor", "start_date", "end_date", "q"]

    def filter_q(self, queryset, name, value):
        term = (value or "").strip()
        if not term:
            return queryset
        return queryset.filter(
            Q(action__icontains=term)
            | Q(description__icontains=term)
            | Q(reference_number__icontains=term)
            | Q(actor__username__icontains=term)
            | Q(actor__first_name__icontains=term)
            | Q(actor__last_name__icontains=term)
        )


@extend_schema(tags=["Activity Log"])
class ActivityLogViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = ActivityLog.objects.select_related("actor").all()
    serializer_class = ActivityLogSerializer
    permission_classes = [IsAuthenticated]
    filterset_class = ActivityLogFilter
    search_fields = ["action", "description", "reference_number", "actor__username"]
    ordering_fields = ["created_at", "category"]

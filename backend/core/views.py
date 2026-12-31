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
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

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
    ActivityLogSerializer,
    AttendanceBulkMarkResponseSerializer,
    AttendanceBulkMarkSerializer,
    AttendanceCheckInSerializer,
    AttendanceCheckOutSerializer,
    AttendanceSerializer,
    AttendanceSheetResponseSerializer,
    BranchSerializer,
    BusinessSettingSerializer,
    CustomTokenObtainPairSerializer,
    LoginResponseSerializer,
    MeSerializer,
    NotificationMarkAllReadResponseSerializer,
    NotificationSerializer,
    StaffDirectoryOptionSerializer,
    StaffProfileSerializer,
)


@extend_schema(tags=["Auth"], responses={200: LoginResponseSerializer})
class LoginView(TokenObtainPairView):
    permission_classes = [AllowAny]
    serializer_class = CustomTokenObtainPairSerializer


@extend_schema(tags=["Auth"])
class RefreshView(TokenRefreshView):
    permission_classes = [AllowAny]


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Auth"], responses={200: MeSerializer})
    def get(self, request):
        serializer = MeSerializer(request.user)
        return Response(serializer.data, status=status.HTTP_200_OK)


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
            .filter(is_active=True)
            .order_by("user__first_name", "user__username")
        )
        serializer = StaffDirectoryOptionSerializer(qs, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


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

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        unread_count = Notification.objects.filter(is_read=False).count()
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
        marked = Notification.objects.filter(is_read=False).update(is_read=True)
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

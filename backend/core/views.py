from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from .models import Attendance, Branch, BusinessSetting, StaffProfile
from .permissions import (
    IsAdminOrReadOnly,
    IsAdminOrSuperAdmin,
    get_or_create_staff_profile,
    is_admin_or_superadmin,
)
from .serializers import (
    AttendanceCheckInSerializer,
    AttendanceCheckOutSerializer,
    AttendanceSerializer,
    BranchSerializer,
    BusinessSettingSerializer,
    CustomTokenObtainPairSerializer,
    LoginResponseSerializer,
    MeSerializer,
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


@extend_schema(tags=["Attendance"])
class AttendanceViewSet(viewsets.ModelViewSet):
    serializer_class = AttendanceSerializer
    permission_classes = [IsAuthenticated]
    filterset_fields = ["staff", "branch", "date"]
    search_fields = [
        "staff__user__username",
        "staff__employee_code",
        "branch__code",
        "branch__name",
        "notes",
    ]
    ordering_fields = ["date", "check_in", "check_out"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Attendance.objects.none()

        qs = Attendance.objects.select_related("staff", "staff__user", "branch")
        user = self.request.user
        if is_admin_or_superadmin(user):
            return qs

        profile = get_or_create_staff_profile(user)
        if profile.role == StaffProfile.Role.ACCOUNTANT:
            return qs
        if profile.role == StaffProfile.Role.MANAGER and profile.branch_id:
            return qs.filter(branch_id=profile.branch_id)
        return qs.filter(staff=profile)

    def get_permissions(self):
        if self.action in ("list", "retrieve", "check_in", "check_out"):
            return [IsAuthenticated()]
        return [IsAdminOrSuperAdmin()]

    @extend_schema(
        request=AttendanceCheckInSerializer,
        responses={201: AttendanceSerializer},
    )
    @action(detail=False, methods=["post"], url_path="check-in")
    def check_in(self, request):
        serializer = AttendanceCheckInSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        profile = get_or_create_staff_profile(request.user)
        branch = serializer.validated_data.get("branch") or profile.branch
        if branch is None:
            return Response(
                {"detail": "Branch is required because no default branch is assigned to your profile."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        today = timezone.localdate()
        open_record = Attendance.objects.filter(
            staff=profile,
            date=today,
            check_out__isnull=True,
        ).first()
        if open_record is not None:
            return Response(
                {"detail": "You already have an active check-in for today. Please check out first."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        attendance = Attendance.objects.create(
            staff=profile,
            branch=branch,
            date=today,
            check_in=timezone.now(),
            notes=serializer.validated_data.get("notes", ""),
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
            .filter(staff=profile, check_out__isnull=True)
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

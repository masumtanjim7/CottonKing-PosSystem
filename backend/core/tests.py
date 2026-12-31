from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from .models import ActivityLog, Attendance, Branch, BusinessSetting, Notification, StaffProfile
from .services import create_notification, log_activity

User = get_user_model()


class CoreModelsAndSignalsTest(TestCase):
    def test_staff_profile_auto_created_for_regular_and_superuser(self):
        regular = User.objects.create_user(username="cashier1", password="password123")
        self.assertTrue(hasattr(regular, "staff_profile"))
        self.assertEqual(regular.staff_profile.role, StaffProfile.Role.CASHIER)

        superu = User.objects.create_superuser(
            username="root", email="root@cottonking.com", password="password123"
        )
        self.assertTrue(hasattr(superu, "staff_profile"))
        self.assertEqual(superu.staff_profile.role, StaffProfile.Role.SUPERADMIN)

    def test_business_setting_singleton(self):
        s1 = BusinessSetting.get_solo()
        self.assertEqual(s1.company_name, "CottonKing")
        self.assertEqual(s1.currency_symbol, "৳")
        self.assertEqual(s1.default_vat_rate, Decimal("0.00"))

        s2 = BusinessSetting(company_name="CottonKing Retail")
        s2.save()
        self.assertEqual(BusinessSetting.objects.count(), 1)
        self.assertEqual(BusinessSetting.get_solo().company_name, "CottonKing Retail")


class CoreAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.branch = Branch.objects.create(
            name="Dhanmondi Outlet",
            code="BR-01",
            branch_type=Branch.BranchType.OUTLET,
            address="Road 27, Dhanmondi, Dhaka",
            phone="+8801700000001",
        )
        self.admin_user = User.objects.create_superuser(
            username="admin", email="admin@cottonking.com", password="password123"
        )
        self.admin_user.staff_profile.branch = self.branch
        self.admin_user.staff_profile.save()

        self.cashier_user = User.objects.create_user(
            username="cashier", email="cashier@cottonking.com", password="password123"
        )
        self.cashier_user.staff_profile.role = StaffProfile.Role.CASHIER
        self.cashier_user.staff_profile.branch = self.branch
        self.cashier_user.staff_profile.save()

    def _authenticate(self, username: str, password: str = "password123") -> dict:
        resp = self.client.post(
            "/api/v1/auth/login/",
            {"username": username, "password": password},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['access']}")
        return resp.data

    def test_auth_login_refresh_and_me(self):
        login_data = self._authenticate("cashier")
        self.assertIn("access", login_data)
        self.assertIn("refresh", login_data)
        self.assertEqual(login_data["user"]["username"], "cashier")
        self.assertEqual(login_data["staff_profile"]["role"], StaffProfile.Role.CASHIER)
        self.assertEqual(login_data["staff_profile"]["branch"]["code"], "BR-01")

        # Refresh token
        refresh_resp = self.client.post(
            "/api/v1/auth/refresh/",
            {"refresh": login_data["refresh"]},
            format="json",
        )
        self.assertEqual(refresh_resp.status_code, status.HTTP_200_OK)
        self.assertIn("access", refresh_resp.data)

        # Me endpoint
        me_resp = self.client.get("/api/v1/auth/me/")
        self.assertEqual(me_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(me_resp.data["user"]["username"], "cashier")
        self.assertEqual(me_resp.data["role"], StaffProfile.Role.CASHIER)
        self.assertEqual(me_resp.data["branch"]["code"], "BR-01")

    def test_branch_permissions_and_crud(self):
        # Cashier can read, cannot write
        self._authenticate("cashier")
        list_resp = self.client.get("/api/v1/core/branches/")
        self.assertEqual(list_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(list_resp.data["count"], 1)

        create_denied = self.client.post(
            "/api/v1/core/branches/",
            {"name": "Main Warehouse", "code": "WH-01", "branch_type": "WAREHOUSE"},
            format="json",
        )
        self.assertEqual(create_denied.status_code, status.HTTP_403_FORBIDDEN)

        # Admin can create/update/delete
        self._authenticate("admin")
        create_resp = self.client.post(
            "/api/v1/core/branches/",
            {"name": "Main Warehouse", "code": "WH-01", "branch_type": "WAREHOUSE"},
            format="json",
        )
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)
        branch_id = create_resp.data["id"]

        patch_resp = self.client.patch(
            f"/api/v1/core/branches/{branch_id}/",
            {"phone": "+8801700000099"},
            format="json",
        )
        self.assertEqual(patch_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_resp.data["phone"], "+8801700000099")

    def test_staff_management_creates_user_and_profile(self):
        # Cashier denied
        self._authenticate("cashier")
        self.assertEqual(
            self.client.get("/api/v1/core/staff/").status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Admin creates a new manager
        self._authenticate("admin")
        resp = self.client.post(
            "/api/v1/core/staff/",
            {
                "username": "manager1",
                "password": "securepassword",
                "email": "manager1@cottonking.com",
                "first_name": "Rafiq",
                "last_name": "Ahmed",
                "role": "MANAGER",
                "branch": str(self.branch.id),
                "employee_code": "EMP-001",
                "pos_pin": "4321",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data["user"]["username"], "manager1")
        self.assertEqual(resp.data["role"], "MANAGER")
        self.assertEqual(resp.data["employee_code"], "EMP-001")
        self.assertTrue(resp.data["has_pos_pin"])
        self.assertNotIn("pos_pin", resp.data)

        # Verify created manager can log in immediately
        mgr_login = self._authenticate("manager1", "securepassword")
        self.assertEqual(mgr_login["staff_profile"]["role"], "MANAGER")

    def test_attendance_superadmin_only_sheet_and_bulk_mark(self):
        # Non-superadmin (cashier) is denied attendance sheet/list/bulk-mark
        self._authenticate("cashier")
        self.assertEqual(
            self.client.get("/api/v1/core/attendance/").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.get("/api/v1/core/attendance/sheet/").status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Regular ADMIN (non-SUPERADMIN) is also denied
        regular_admin = User.objects.create_user(username="branch_admin", password="password123")
        regular_admin.staff_profile.role = StaffProfile.Role.ADMIN
        regular_admin.staff_profile.save()
        self._authenticate("branch_admin")
        self.assertEqual(
            self.client.get("/api/v1/core/attendance/sheet/").status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # SuperAdmin can bulk-mark attendance (including ABSENT with null check_in) and fetch monthly sheet
        self._authenticate("admin")
        bulk_resp = self.client.post(
            "/api/v1/core/attendance/bulk-mark/",
            {
                "date": "2026-12-15",
                "entries": [
                    {
                        "staff": str(self.cashier_user.staff_profile.id),
                        "status": "ABSENT",
                        "notes": "Unplanned absence",
                    },
                    {
                        "staff": str(self.admin_user.staff_profile.id),
                        "status": "PRESENT",
                        "notes": "On time",
                    },
                ],
            },
            format="json",
        )
        self.assertEqual(bulk_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(bulk_resp.data["updated_count"], 2)

        sheet_resp = self.client.get("/api/v1/core/attendance/sheet/?month=2026-12")
        self.assertEqual(sheet_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(sheet_resp.data["month"], "2026-12")
        self.assertEqual(sheet_resp.data["days_in_month"], 31)
        by_user = {row["username"]: row for row in sheet_resp.data["employees"]}
        self.assertEqual(by_user["cashier"]["summary"]["absent"], 1)
        self.assertEqual(by_user["cashier"]["days"]["2026-12-15"]["status"], "ABSENT")
        self.assertIsNone(by_user["cashier"]["days"]["2026-12-15"]["check_in"])
        self.assertEqual(by_user["admin"]["summary"]["present"], 1)

        # SuperAdmin can also check in & check out
        in_resp = self.client.post(
            "/api/v1/core/attendance/check-in/",
            {"notes": "Morning shift"},
            format="json",
        )
        self.assertEqual(in_resp.status_code, status.HTTP_201_CREATED)
        out_resp = self.client.post(
            "/api/v1/core/attendance/check-out/",
            {"notes": "Shift closed"},
            format="json",
        )
        self.assertEqual(out_resp.status_code, status.HTTP_200_OK)
        self.assertIsNotNone(out_resp.data["check_out"])

    def test_business_settings_get_and_patch(self):
        self._authenticate("cashier")
        get_resp = self.client.get("/api/v1/core/settings/")
        self.assertEqual(get_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(get_resp.data["company_name"], "CottonKing")
        self.assertEqual(get_resp.data["currency_symbol"], "৳")

        # Cashier cannot patch settings
        patch_denied = self.client.patch(
            "/api/v1/core/settings/",
            {"default_vat_rate": "7.50"},
            format="json",
        )
        self.assertEqual(patch_denied.status_code, status.HTTP_403_FORBIDDEN)

        # Admin can patch settings
        self._authenticate("admin")
        patch_ok = self.client.patch(
            "/api/v1/core/settings/",
            {
                "default_vat_rate": "7.50",
                "tax_registration_no": "BIN-123456789",
                "receipt_footer": "Thank you for shopping at CottonKing!",
            },
            format="json",
        )
        self.assertEqual(patch_ok.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_ok.data["default_vat_rate"], "7.50")
        self.assertEqual(patch_ok.data["tax_registration_no"], "BIN-123456789")

    def test_openapi_schema_includes_all_endpoints(self):
        resp = self.client.get("/api/schema/?format=json")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        paths = resp.json()["paths"]
        expected_paths = [
            "/api/v1/auth/login/",
            "/api/v1/auth/refresh/",
            "/api/v1/auth/me/",
            "/api/v1/core/branches/",
            "/api/v1/core/staff/",
            "/api/v1/core/attendance/",
            "/api/v1/core/attendance/check-in/",
            "/api/v1/core/attendance/check-out/",
            "/api/v1/core/settings/",
            "/api/v1/core/notifications/",
            "/api/v1/core/notifications/{id}/mark-read/",
            "/api/v1/core/notifications/mark-all-read/",
            "/api/v1/core/activity-logs/",
        ]
        for expected in expected_paths:
            self.assertIn(expected, paths)

    def test_notifications_and_activity_logs_api(self):
        self._authenticate("admin")

        # Create deduplicated unread low-stock notification + new order notification
        n1 = create_notification(
            notification_type=Notification.NotificationType.LOW_STOCK,
            title="Low Stock: CK-TEST-1",
            message="Only 3 pcs remaining",
            reference_type="VARIANT",
            reference_id="var-1",
            link_url="/inventory",
            deduplicate_unread=True,
        )
        n1_dup = create_notification(
            notification_type=Notification.NotificationType.LOW_STOCK,
            title="Low Stock: CK-TEST-1",
            message="Only 2 pcs remaining",
            reference_type="VARIANT",
            reference_id="var-1",
            link_url="/inventory",
            deduplicate_unread=True,
        )
        self.assertEqual(n1.id, n1_dup.id)
        self.assertEqual(Notification.objects.count(), 1)

        n2 = create_notification(
            notification_type=Notification.NotificationType.NEW_ORDER,
            title="New Field Order: ORD-001",
            message="Shwapno Mirpur 10",
            reference_type="FIELD_ORDER",
            reference_id="ord-1",
            link_url="/orders",
        )

        list_resp = self.client.get("/api/v1/core/notifications/?unread_only=true")
        self.assertEqual(list_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(list_resp.data["unread_count"], 2)
        self.assertEqual(list_resp.data["count"], 2)

        # Mark single notification read
        mr = self.client.post(f"/api/v1/core/notifications/{n1.id}/mark-read/")
        self.assertEqual(mr.status_code, status.HTTP_200_OK)
        self.assertTrue(mr.data["is_read"])

        after_one = self.client.get("/api/v1/core/notifications/?unread_only=true")
        self.assertEqual(after_one.data["unread_count"], 1)
        self.assertEqual(after_one.data["results"][0]["id"], str(n2.id))

        # Mark all read
        mar = self.client.post("/api/v1/core/notifications/mark-all-read/")
        self.assertEqual(mar.status_code, status.HTTP_200_OK)
        self.assertEqual(mar.data["marked_count"], 1)
        self.assertEqual(
            self.client.get("/api/v1/core/notifications/?unread_only=true").data["unread_count"],
            0,
        )

        # Activity logs
        log_activity(
            actor=self.admin_user,
            category=ActivityLog.Category.SALE_CHALAN,
            action="Chalan Dispatched",
            description="Chalan CH-20261231-0001 dispatched to Shwapno",
            reference_number="CH-20261231-0001",
        )
        log_activity(
            actor=self.admin_user,
            category=ActivityLog.Category.RETURN,
            action="Return Confirmed & Restocked",
            description="Restocked 2 good pcs",
            reference_number="RET-20261231-0001",
        )

        act_resp = self.client.get("/api/v1/core/activity-logs/?category=SALE_CHALAN&q=Shwapno")
        self.assertEqual(act_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(act_resp.data["count"], 1)
        self.assertEqual(act_resp.data["results"][0]["reference_number"], "CH-20261231-0001")

    def test_auth_phone_login_lockout_lifecycle_forgot_password_and_pin_switch(self):
        # 1. SuperAdmin creates a staff member with auto_generate_password=True
        self._authenticate("admin")
        create_resp = self.client.post(
            "/api/v1/core/staff/",
            {
                "username": "sales_rahim",
                "auto_generate_password": True,
                "first_name": "Rahim",
                "last_name": "Uddin",
                "role": "CASHIER",
                "phone": "01711223344",
                "pos_pin": "2580",
            },
            format="json",
        )
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)
        staff_id = create_resp.data["id"]
        temp_pw = create_resp.data["temp_password"]
        self.assertIsNotNone(temp_pw)
        self.assertTrue(temp_pw.startswith("CK@"))
        self.assertTrue(create_resp.data["must_change_password"])

        # 2. Login by phone number (normalized +88 prefix works too!)
        self.client.credentials()
        phone_login = self.client.post(
            "/api/v1/auth/login/",
            {"identifier": "+8801711223344", "password": temp_pw},
            format="json",
        )
        self.assertEqual(phone_login.status_code, status.HTTP_200_OK)
        self.assertTrue(phone_login.data["must_change_password"])
        self.assertEqual(phone_login.data["role"], "CASHIER")
        self.assertEqual(phone_login.data["staff_id"], staff_id)
        self.assertEqual(phone_login.data["full_name"], "Rahim Uddin")
        self.assertEqual(phone_login.data["phone"], "01711223344")

        rahim_access = phone_login.data["access"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {rahim_access}")

        # 3. GET /api/v1/core/me/ returns full profile fields
        core_me = self.client.get("/api/v1/core/me/")
        self.assertEqual(core_me.status_code, status.HTTP_200_OK)
        self.assertTrue(core_me.data["must_change_password"])
        self.assertEqual(core_me.data["full_name"], "Rahim Uddin")

        # 4. First-time forced password change clears must_change_password & updates POS PIN
        chg_resp = self.client.post(
            "/api/v1/core/auth/change-password/",
            {"new_password": "NewStrongPassword1!", "pos_pin": "9876"},
            format="json",
        )
        self.assertEqual(chg_resp.status_code, status.HTTP_200_OK)
        self.assertFalse(chg_resp.data["must_change_password"])
        self.assertTrue(chg_resp.data["has_pos_pin"])

        # 5. Brute-force lockout on 5 consecutive failed logins -> 429 Too Many Requests
        self.client.credentials()
        for attempt in range(4):
            bad = self.client.post(
                "/api/v1/auth/login/",
                {"identifier": "SALES_RAHIM", "password": "wrongpassword"},
                format="json",
            )
            self.assertEqual(bad.status_code, status.HTTP_401_UNAUTHORIZED)

        fifth_bad = self.client.post(
            "/api/v1/auth/login/",
            {"identifier": "SALES_RAHIM", "password": "wrongpassword"},
            format="json",
        )
        self.assertEqual(fifth_bad.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertIn("remaining_minutes", fifth_bad.data)

        # Even valid password is blocked while locked
        blocked = self.client.post(
            "/api/v1/auth/login/",
            {"identifier": "sales_rahim", "password": "NewStrongPassword1!"},
            format="json",
        )
        self.assertEqual(blocked.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

        # 6. Forgot Password (AllowAny) returns generic 200 and alerts SUPERADMIN only
        fp_real = self.client.post(
            "/api/v1/core/auth/forgot-password/",
            {"identifier": "01711223344"},
            format="json",
        )
        self.assertEqual(fp_real.status_code, status.HTTP_200_OK)
        fp_fake = self.client.post(
            "/api/v1/core/auth/forgot-password/",
            {"identifier": "nobody_exists_here"},
            format="json",
        )
        self.assertEqual(fp_fake.status_code, status.HTTP_200_OK)
        self.assertEqual(fp_real.data["detail"], fp_fake.data["detail"])

        # Cashier does NOT see SUPERADMIN-only password reset notification
        self._authenticate("cashier")
        cashier_notifs = self.client.get("/api/v1/core/notifications/")
        self.assertEqual(
            [
                n
                for n in cashier_notifs.data["results"]
                if n["notification_type"] == "PASSWORD_RESET_REQUEST"
            ],
            [],
        )

        # SuperAdmin DOES see it
        self._authenticate("admin")
        admin_notifs = self.client.get("/api/v1/core/notifications/")
        reset_notifs = [
            n
            for n in admin_notifs.data["results"]
            if n["notification_type"] == "PASSWORD_RESET_REQUEST"
        ]
        self.assertEqual(len(reset_notifs), 1)

        # 7. SuperAdmin 1-click Reset Password clears lockout & returns new temp_password
        reset_resp = self.client.post(f"/api/v1/core/staff/{staff_id}/reset-password/")
        self.assertEqual(reset_resp.status_code, status.HTTP_200_OK)
        new_temp_pw = reset_resp.data["temp_password"]
        self.assertTrue(new_temp_pw.startswith("CK@"))
        self.assertEqual(reset_resp.data["username"], "sales_rahim")

        # 8. Quick POS PIN Switch from admin -> sales_rahim using PIN 9876
        pin_resp = self.client.post(
            "/api/v1/core/auth/pin-switch/",
            {"pos_pin": "9876"},
            format="json",
        )
        self.assertEqual(pin_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(pin_resp.data["user"]["username"], "sales_rahim")
        switched_access = pin_resp.data["access"]

        # 9. SuperAdmin 1-click Deactivate immediately invalidates active JWT session
        self._authenticate("admin")
        # Cannot deactivate self
        self_toggle = self.client.post(
            f"/api/v1/core/staff/{self.admin_user.staff_profile.id}/toggle-active/"
        )
        self.assertEqual(self_toggle.status_code, status.HTTP_400_BAD_REQUEST)

        toggle_off = self.client.post(f"/api/v1/core/staff/{staff_id}/toggle-active/")
        self.assertEqual(toggle_off.status_code, status.HTTP_200_OK)
        self.assertFalse(toggle_off.data["is_active"])

        # Existing JWT for Rahim immediately fails with 401!
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {switched_access}")
        revoked_me = self.client.get("/api/v1/core/me/")
        self.assertEqual(revoked_me.status_code, status.HTTP_401_UNAUTHORIZED)

        # Auth ActivityLogs recorded
        self.assertTrue(
            ActivityLog.objects.filter(
                category=ActivityLog.Category.AUTH,
                reference_number="sales_rahim",
            ).count()
            >= 4
        )

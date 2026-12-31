import type { StaffProfile, StaffRole, UserSummary } from "@/types/pos";

export const ROLE_ALLOWED_ROUTES: Record<StaffRole, readonly string[]> = {
  SUPERADMIN: [
    "/dashboard",
    "/pos",
    "/orders",
    "/products",
    "/inventory",
    "/sales",
    "/returns",
    "/grn-topsheet",
    "/purchases",
    "/parties",
    "/accounting",
    "/staff",
    "/notifications",
    "/activity-log",
    "/settings",
  ],
  ADMIN: [
    "/dashboard",
    "/pos",
    "/orders",
    "/products",
    "/inventory",
    "/sales",
    "/returns",
    "/grn-topsheet",
    "/purchases",
    "/parties",
    "/staff",
    "/notifications",
    "/activity-log",
  ],
  MANAGER: [
    "/dashboard",
    "/pos",
    "/orders",
    "/products",
    "/inventory",
    "/sales",
    "/returns",
    "/grn-topsheet",
    "/purchases",
    "/parties",
    "/staff",
    "/notifications",
    "/activity-log",
  ],
  ACCOUNTANT: [
    "/dashboard",
    "/sales",
    "/grn-topsheet",
    "/purchases",
    "/parties",
    "/accounting",
  ],
  CASHIER: ["/pos", "/orders"],
};

export function resolveEffectiveRole(
  user: UserSummary | null,
  staffProfile: StaffProfile | null
): StaffRole {
  if (user?.is_superuser || staffProfile?.role === "SUPERADMIN") {
    return "SUPERADMIN";
  }
  return staffProfile?.role || "CASHIER";
}

export function canAccessRoute(
  pathname: string,
  user: UserSummary | null,
  staffProfile: StaffProfile | null
): boolean {
  const role = resolveEffectiveRole(user, staffProfile);
  const allowed = ROLE_ALLOWED_ROUTES[role];
  return allowed.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
}

export function getDefaultRouteForRole(
  user: UserSummary | null,
  staffProfile: StaffProfile | null
): string {
  const role = resolveEffectiveRole(user, staffProfile);
  if (role === "CASHIER") return "/pos";
  if (role === "ACCOUNTANT") return "/accounting";
  return "/dashboard";
}

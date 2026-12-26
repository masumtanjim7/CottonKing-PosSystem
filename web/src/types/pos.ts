export type StaffRole =
  | "SUPERADMIN"
  | "ADMIN"
  | "MANAGER"
  | "ACCOUNTANT"
  | "CASHIER";

export type BranchType = "WAREHOUSE" | "OUTLET";

export interface BranchSummary {
  id: string;
  name: string;
  code: string;
  branch_type: BranchType;
}

export interface Branch extends BranchSummary {
  address: string;
  phone: string;
  email: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserSummary {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  is_active: boolean;
  is_superuser: boolean;
}

export interface StaffProfile {
  id: string;
  role: StaffRole;
  branch: BranchSummary | null;
  phone: string;
  employee_code: string | null;
  is_active: boolean;
}

export interface LoginResponse {
  access: string;
  refresh: string;
  user: UserSummary;
  staff_profile: StaffProfile;
}

export interface MeResponse {
  user: UserSummary;
  role: StaffRole;
  branch: BranchSummary | null;
  staff_profile: StaffProfile;
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface TopSellingVariant {
  variant_id: string;
  sku: string;
  product_name: string;
  quantity_sold: number;
  revenue: string;
}

export interface DailySalesVsPurchases {
  date: string;
  sales: string;
  purchases: string;
}

export interface DashboardSummary {
  branch: string | null;
  today_sales_total: string;
  today_invoice_count: number;
  monthly_sales: string;
  monthly_invoice_count: number;
  total_purchases: string;
  low_stock_variant_count: number;
  active_open_shifts: number;
  top_selling_variants: TopSellingVariant[];
  sales_vs_purchases_7d: DailySalesVsPurchases[];
}

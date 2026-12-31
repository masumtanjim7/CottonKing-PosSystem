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
  must_change_password?: boolean;
  has_pos_pin?: boolean;
  is_active: boolean;
}

export interface LoginResponse {
  access: string;
  refresh: string;
  user: UserSummary;
  staff_profile: StaffProfile;
  must_change_password?: boolean;
  role?: StaffRole;
  staff_id?: string;
  full_name?: string;
  phone?: string;
}

export interface MeResponse {
  user: UserSummary;
  role: StaffRole;
  branch: BranchSummary | null;
  staff_profile: StaffProfile;
  must_change_password?: boolean;
  staff_id?: string;
  full_name?: string;
  phone?: string;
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

export interface VariantBarcodeAPI {
  id: string;
  variant: string;
  variant_sku: string;
  product_name: string;
  barcode: string;
  customer: string | null;
  customer_name: string | null;
  customer_barcode_prefix: string | null;
  client_item_name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProductVariantAPI {
  id: string;
  product: string;
  product_name: string;
  product_brand: string;
  category_name: string;
  uom_short_code: string;
  vat_rate: string;
  sku: string;
  barcode: string | null;
  base_barcode: string;
  size: string;
  color: string;
  pack_size: string;
  cost_price: string;
  retail_price: string;
  wholesale_price: string;
  trade_price: string;
  mrp: string;
  low_stock_threshold: number;
  is_active: boolean;
  barcodes?: VariantBarcodeAPI[];
}

export interface BarcodeLookupResponse extends ProductVariantAPI {
  warehouse_stock: number;
  matched_barcode: string;
  matched_via: "CLIENT_BARCODE" | "MOTHER_BARCODE";
  matched_customer: {
    id: string;
    name: string;
    barcode_prefix: string;
  } | null;
  matched_client_item_name: string;
}

export interface GenerateClientBarcodesResponse {
  variant_id: string;
  base_barcode: string;
  created_count: number;
  skipped_count: number;
  created: VariantBarcodeAPI[];
  skipped: Array<{
    customer_id: string;
    customer_name: string;
    barcode: string;
    reason: string;
  }>;
}

export interface BranchStockAPI {
  id: string;
  branch: string;
  branch_code: string;
  branch_name: string;
  variant: string;
  sku: string;
  barcode: string | null;
  base_barcode?: string;
  product_name: string;
  size: string;
  color: string;
  pack_size: string;
  cost_price?: string;
  trade_price?: string;
  mrp?: string;
  quantity: number;
  low_stock_threshold: number;
  is_low_stock: boolean;
  created_at: string;
  updated_at: string;
}

export interface CategoryAPI {
  id: string;
  name: string;
  slug: string;
  parent: string | null;
  parent_name: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UnitOfMeasureAPI {
  id: string;
  name: string;
  short_code: string;
  base_multiplier: string;
  created_at: string;
  updated_at: string;
}

export interface ProductAPI {
  id: string;
  name: string;
  category: string;
  category_name: string;
  brand: string;
  uom: string;
  uom_short_code: string;
  description: string;
  vat_rate: string;
  is_active: boolean;
  variants: ProductVariantAPI[];
  created_at: string;
  updated_at: string;
}

export type StockMovementType =
  | "PURCHASE_IN"
  | "SALE_OUT"
  | "TRANSFER_IN"
  | "TRANSFER_OUT"
  | "ADJUSTMENT"
  | "RETURN_IN";

export interface StockMovementAPI {
  id: string;
  branch: string;
  branch_code: string;
  branch_name: string;
  variant: string;
  sku: string;
  barcode: string | null;
  product_name: string;
  movement_type: StockMovementType;
  quantity_change: number;
  balance_after: number;
  reference_id: string;
  notes: string;
  created_by: number | null;
  created_by_username: string | null;
  created_at: string;
  updated_at: string;
}

export type StockTransferStatus =
  | "PENDING"
  | "IN_TRANSIT"
  | "RECEIVED"
  | "CANCELLED";

export interface StockTransferItemAPI {
  id: string;
  variant: string;
  sku: string;
  barcode: string | null;
  product_name: string;
  quantity: number;
  created_at: string;
  updated_at: string;
}

export interface StockTransferAPI {
  id: string;
  transfer_number: string;
  from_branch: string;
  from_branch_code: string;
  from_branch_name: string;
  to_branch: string;
  to_branch_code: string;
  to_branch_name: string;
  status: StockTransferStatus;
  notes: string;
  created_by: number | null;
  created_by_username: string | null;
  received_by: number | null;
  received_by_username: string | null;
  items: StockTransferItemAPI[];
  created_at: string;
  updated_at: string;
}

export interface CustomerOutletAPI {
  id: string;
  customer: string;
  customer_name: string;
  name: string;
  outlet_code: string;
  contact_person: string;
  phone: string;
  address: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CustomerAPI {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  barcode_prefix: string;
  group: string | null;
  group_name: string | null;
  group_discount_percent: string | null;
  loyalty_points: number;
  credit_balance: string;
  is_active: boolean;
  outlets?: CustomerOutletAPI[];
}

export interface BusinessSetting {
  id: string;
  company_name: string;
  currency_symbol: string;
  default_vat_rate: string;
  receipt_header: string;
  receipt_footer: string;
  tax_registration_no: string;
}

export interface CashRegisterShift {
  id: string;
  branch: string;
  branch_code: string;
  branch_name: string;
  cashier: string;
  cashier_username: string;
  opening_cash: string;
  expected_cash: string;
  actual_closing_cash: string | null;
  discrepancy: string;
  status: "OPEN" | "CLOSED";
  opened_at: string;
  closed_at: string | null;
  notes: string;
}

export type SaleType = "RETAIL" | "WHOLESALE";

export type DeliveryStatus = "PENDING" | "DISPATCHED" | "DELIVERED" | "RETURNED";

export type GrnStatus = "PENDING" | "RECEIVED" | "DISCREPANCY";

export type BillSubmissionStatus =
  | "NOT_SUBMITTED"
  | "SUBMITTED"
  | "RETURNED"
  | "PAID";

export type TopSheetStatus = "DRAFT" | "SUBMITTED" | "RETURNED" | "SETTLED";

export type TopSheetItemStatus = "SUBMITTED" | "RETURNED_CANCELLED";

export type PaymentMethod =
  | "CASH"
  | "CARD"
  | "BKASH"
  | "NAGAD"
  | "ROCKET"
  | "BANK_TRANSFER"
  | "DUE";

export type CustomerPaymentMethod =
  | "CASH"
  | "BANK_TRANSFER"
  | "CHEQUE"
  | "BKASH"
  | "NAGAD"
  | "CARD";

export interface SaleItemInput {
  variant: string;
  quantity: number;
  unit_price: string;
  discount_amount: string;
  vat_amount: string;
}

export interface SalePaymentInput {
  method: PaymentMethod;
  amount: string;
  reference_no: string;
}

export interface StaffDirectoryOption {
  id: string;
  name: string;
  username: string;
  role: StaffRole;
  employee_code: string | null;
}

export type FieldOrderStatus = "PENDING" | "FULFILLED" | "CANCELLED";

export interface FieldOrderItemAPI {
  id: string;
  variant: string;
  sku: string;
  product_name: string;
  size: string;
  color: string;
  pack_size: string;
  scanned_barcode: string;
  quantity: number;
  trade_price: string;
  mrp: string;
  line_total: string;
  created_at: string;
  updated_at: string;
}

export interface FieldOrderAPI {
  id: string;
  order_number: string;
  customer: string;
  customer_name: string;
  customer_phone: string;
  customer_barcode_prefix: string;
  outlet: string | null;
  outlet_name: string | null;
  outlet_code: string | null;
  outlet_address: string | null;
  order_taker: string | null;
  order_taker_name: string | null;
  po_number: string;
  status: FieldOrderStatus;
  is_dismissed_from_display: boolean;
  notes: string;
  total_estimated_amount: string;
  chalan_numbers: string[];
  items: FieldOrderItemAPI[];
  created_at: string;
  updated_at: string;
}

export interface SaleCreatePayload {
  client_sale_uuid: string;
  branch?: string | null;
  shift: string | null;
  customer: string | null;
  outlet?: string | null;
  field_order?: string | null;
  po_number?: string;
  order_taker?: string | null;
  packer?: string | null;
  delivery_staff?: string | null;
  sale_type: SaleType;
  discount_amount: string;
  status: "COMPLETED" | "HOLD";
  delivery_status?: DeliveryStatus;
  delivery_address?: string;
  delivered_by?: string;
  vehicle_no?: string;
  is_offline_synced: boolean;
  sold_at: string;
  notes: string;
  items: SaleItemInput[];
  payments: SalePaymentInput[];
}

export interface SaleItemResponse {
  id: string;
  variant: string;
  sku: string;
  barcode: string | null;
  product_name: string;
  size?: string;
  color?: string;
  pack_size?: string;
  quantity: number;
  unit_price: string;
  discount_amount: string;
  vat_amount: string;
  line_total: string;
}

export interface SalePaymentResponse {
  id: string;
  method: PaymentMethod;
  amount: string;
  reference_no: string;
}

export interface SaleResponse {
  id: string;
  client_sale_uuid: string | null;
  invoice_number: string;
  chalan_number: string | null;
  branch: string;
  branch_code: string;
  branch_name: string;
  shift: string | null;
  customer: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  outlet: string | null;
  outlet_name: string | null;
  outlet_code: string | null;
  cashier: string | null;
  cashier_username: string | null;
  field_order?: string | null;
  field_order_number?: string | null;
  po_number?: string;
  order_taker?: string | null;
  order_taker_name?: string | null;
  packer?: string | null;
  packer_name?: string | null;
  delivery_staff?: string | null;
  delivery_staff_name?: string | null;
  sale_type: SaleType;
  subtotal: string;
  discount_amount: string;
  vat_amount: string;
  total_amount: string;
  paid_amount: string;
  due_amount: string;
  change_amount: string;
  status: "COMPLETED" | "HOLD" | "VOID" | "RETURNED";
  delivery_status: DeliveryStatus;
  delivery_address: string;
  delivered_by: string;
  vehicle_no: string;
  grn_number?: string;
  grn_received_date?: string | null;
  grn_received_amount?: string | null;
  grn_discrepancy_amount?: string;
  grn_status?: GrnStatus;
  grn_notes?: string;
  bill_submission_status?: BillSubmissionStatus;
  bill_submitted_date?: string | null;
  top_sheet_number?: string | null;
  is_offline_synced: boolean;
  has_stock_discrepancy: boolean;
  sold_at: string;
  notes: string;
  items: SaleItemResponse[];
  payments: SalePaymentResponse[];
}

export interface SaleBatchSyncResponse {
  synced_count: number;
  discrepancy_count: number;
  synced: SaleResponse[];
  errors: Array<{
    index: number;
    client_sale_uuid: string | null;
    detail: string;
  }>;
}

export interface ReceiptData {
  invoice_number: string;
  chalan_number?: string | null;
  field_order_number?: string | null;
  po_number?: string;
  order_taker_name?: string | null;
  packer_name?: string | null;
  delivery_staff_name?: string | null;
  is_offline: boolean;
  client_sale_uuid: string;
  sold_at: string;
  branch_name: string;
  branch_code: string;
  cashier_name: string;
  customer_name: string;
  customer_phone: string;
  outlet_name?: string | null;
  delivery_status?: DeliveryStatus;
  delivery_address?: string;
  delivered_by?: string;
  vehicle_no?: string;
  sale_type: SaleType;
  items: Array<{
    sku: string;
    product_name: string;
    variant_label: string;
    quantity: number;
    unit_price: number;
    discount_amount: number;
    vat_amount: number;
    line_total: number;
  }>;
  subtotal: number;
  discount_amount: number;
  vat_amount: number;
  total_amount: number;
  payments: Array<{
    method: PaymentMethod;
    amount: number;
    reference_no: string;
  }>;
  paid_amount: number;
  due_amount?: number;
  change_amount: number;
  store_name: string;
  receipt_header: string;
  receipt_footer: string;
  tax_registration_no: string;
}

export interface CustomerPaymentAPI {
  id: string;
  receipt_number: string;
  customer: string;
  customer_name: string;
  customer_phone: string;
  sale: string | null;
  sale_invoice_number: string | null;
  amount: string;
  method: CustomerPaymentMethod;
  reference_no: string;
  payment_date: string;
  notes: string;
  received_by: number | null;
  received_by_username: string | null;
  created_at: string;
  updated_at: string;
}

export interface MissingGrnSaleAPI {
  id: string;
  chalan_number: string | null;
  invoice_number: string;
  po_number: string;
  customer_name: string | null;
  outlet_name: string | null;
  sold_at: string;
  total_amount: string;
}

export interface MissingGrnAlertResponse {
  missing_count: number;
  chalans: MissingGrnSaleAPI[];
}

export interface TopSheetItemAPI {
  id: string;
  sale: string;
  chalan_number: string | null;
  invoice_number: string;
  outlet_name: string | null;
  po_number: string;
  grn_number: string;
  grn_status: GrnStatus;
  sold_at: string;
  original_amount: string;
  grn_received_amount: string | null;
  payable_amount: string;
  status: TopSheetItemStatus;
  returned_reason: string;
  returned_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TopSheetAPI {
  id: string;
  top_sheet_number: string;
  customer: string;
  customer_name: string;
  customer_phone: string;
  submit_date: string;
  status: TopSheetStatus;
  total_chalan_amount: string;
  total_grn_amount: string;
  active_item_count: number;
  notes: string;
  created_by: number | null;
  created_by_username: string | null;
  items: TopSheetItemAPI[];
  created_at: string;
  updated_at: string;
}

export type ReturnType = "REFUND" | "EXCHANGE";

export type ReturnInspectionStatus =
  | "PENDING_INSPECTION"
  | "CONFIRMED_RESTOCKED"
  | "REJECTED_DAMAGED";

export interface SaleReturnItemAPI {
  id: string;
  variant: string;
  sku: string;
  product_name: string;
  size?: string;
  color?: string;
  pack_size?: string;
  quantity: number;
  approved_restock_qty: number;
  damaged_qty: number;
  refund_amount: string;
  created_at: string;
  updated_at: string;
}

export interface SaleReturnAPI {
  id: string;
  return_number: string;
  original_sale: string;
  original_invoice_number: string;
  original_chalan_number?: string | null;
  customer_name?: string | null;
  outlet_name?: string | null;
  branch: string;
  branch_code: string;
  processed_by: string | null;
  processed_by_username: string | null;
  return_type: ReturnType;
  total_refund_amount: string;
  reason: string;
  inspection_status: ReturnInspectionStatus;
  inspected_by: number | null;
  inspected_by_username: string | null;
  inspected_at: string | null;
  inspection_notes: string;
  items: SaleReturnItemAPI[];
  created_at: string;
  updated_at: string;
}

export type PurchaseStatus = "DRAFT" | "RECEIVED" | "CANCELLED";
export type PurchasePaymentStatus = "UNPAID" | "PARTIAL" | "PAID";

export interface PurchaseItemAPI {
  id: string;
  variant: string;
  sku: string;
  product_name: string;
  quantity: number;
  unit_cost: string;
  line_total: string;
  created_at: string;
  updated_at: string;
}

export interface PurchaseAPI {
  id: string;
  purchase_number: string;
  branch: string;
  branch_code: string;
  vendor: string;
  vendor_name: string;
  status: PurchaseStatus;
  subtotal: string;
  discount_amount: string;
  tax_amount: string;
  total_amount: string;
  paid_amount: string;
  payment_status: PurchasePaymentStatus;
  notes: string;
  created_by: number | null;
  created_by_username: string | null;
  items: PurchaseItemAPI[];
  created_at: string;
  updated_at: string;
}

export interface CustomerGroupAPI {
  id: string;
  name: string;
  default_discount_percent: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface VendorGroupAPI {
  id: string;
  name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface VendorAPI {
  id: string;
  name: string;
  company_name: string;
  phone: string;
  email: string;
  address: string;
  group: string | null;
  group_name: string | null;
  payable_balance: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type AccountType =
  | "ASSET"
  | "LIABILITY"
  | "EQUITY"
  | "INCOME"
  | "EXPENSE";

export interface AccountAPI {
  id: string;
  code: string;
  name: string;
  account_type: AccountType;
  parent: string | null;
  parent_code: string | null;
  parent_name: string | null;
  is_system: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface JournalLineAPI {
  id: string;
  account: string;
  account_code: string;
  account_name: string;
  account_type: AccountType;
  debit: string;
  credit: string;
  notes: string;
}

export interface JournalEntryAPI {
  id: string;
  entry_number: string;
  date: string;
  branch: string | null;
  branch_code: string | null;
  reference_type: string;
  reference_id: string;
  description: string;
  is_posted: boolean;
  created_by: number | null;
  created_by_username: string | null;
  total_debit: string;
  total_credit: string;
  lines: JournalLineAPI[];
  created_at: string;
  updated_at: string;
}

export interface TrialBalanceRowAPI {
  account_id: string;
  code: string;
  name: string;
  account_type: AccountType;
  total_debit: string;
  total_credit: string;
  net_debit: string;
  net_credit: string;
}

export interface TrialBalanceResponse {
  start_date: string | null;
  end_date: string | null;
  branch: string | null;
  accounts: TrialBalanceRowAPI[];
  total_debit: string;
  total_credit: string;
  is_balanced: boolean;
}

export interface ProfitLossLineAPI {
  code: string;
  name: string;
  amount: string;
}

export interface ProfitLossResponse {
  start_date: string | null;
  end_date: string | null;
  branch: string | null;
  income: string;
  cogs: string;
  gross_profit: string;
  operating_expenses: string;
  net_profit: string;
  income_breakdown: ProfitLossLineAPI[];
  expense_breakdown: ProfitLossLineAPI[];
}

export type ExpensePaymentMethod =
  | "CASH"
  | "BANK_TRANSFER"
  | "BKASH"
  | "NAGAD"
  | "CARD";

export interface ExpenseCategoryAPI {
  id: string;
  name: string;
  account: string;
  account_code: string;
  account_name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ExpenseAPI {
  id: string;
  expense_number: string;
  branch: string | null;
  branch_code: string | null;
  category: string;
  category_name: string;
  account_code: string;
  account_name: string;
  amount: string;
  payment_method: ExpensePaymentMethod;
  expense_date: string;
  reference_no: string;
  notes: string;
  recorded_by: number | null;
  recorded_by_username: string | null;
  created_at: string;
  updated_at: string;
}

export interface StaffMemberAPI {
  id: string;
  user: UserSummary;
  full_name?: string;
  role: StaffRole;
  branch: string | null;
  branch_detail: BranchSummary | null;
  phone: string;
  employee_code: string | null;
  has_pos_pin: boolean;
  must_change_password?: boolean;
  failed_login_attempts?: number;
  locked_until?: string | null;
  temp_password?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface StaffResetPasswordResponse {
  username: string;
  phone: string;
  full_name: string;
  role: StaffRole;
  temp_password: string;
}

export type AttendanceStatus =
  | "PRESENT"
  | "ABSENT"
  | "LATE"
  | "HALF_DAY"
  | "LEAVE";

export interface AttendanceAPI {
  id: string;
  staff: string;
  staff_name: string;
  staff_employee_code: string | null;
  branch: string | null;
  branch_detail: BranchSummary | null;
  date: string;
  status: AttendanceStatus;
  check_in: string | null;
  check_out: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface AttendanceDayCell {
  id: string;
  status: AttendanceStatus;
  check_in: string | null;
  check_out: string | null;
  notes: string;
}

export interface AttendanceMonthSummary {
  present: number;
  absent: number;
  late: number;
  half_day: number;
  leave: number;
}

export interface AttendanceSheetEmployeeRow {
  staff_id: string;
  staff_name: string;
  username: string;
  employee_code: string | null;
  role: StaffRole;
  branch_code: string | null;
  days: Record<string, AttendanceDayCell>;
  summary: AttendanceMonthSummary;
}

export interface AttendanceSheetResponse {
  month: string;
  year: number;
  month_number: number;
  days_in_month: number;
  dates: string[];
  employees: AttendanceSheetEmployeeRow[];
}

export type NotificationType =
  | "LOW_STOCK"
  | "OUT_OF_STOCK"
  | "NEW_ORDER"
  | "RETURN_PENDING"
  | "DELIVERY_UPDATE"
  | "PASSWORD_RESET_REQUEST";

export interface NotificationAPI {
  id: string;
  notification_type: NotificationType;
  title: string;
  message: string;
  reference_type: string;
  reference_id: string;
  link_url: string;
  is_read: boolean;
  created_for_roles: string[];
  created_at: string;
  updated_at: string;
}

export interface NotificationListResponse extends PaginatedResponse<NotificationAPI> {
  unread_count: number;
}

export type ActivityLogCategory =
  | "AUTH"
  | "ORDER"
  | "SALE_CHALAN"
  | "DELIVERY"
  | "STOCK_ISSUE"
  | "RETURN"
  | "GRN"
  | "PAYMENT"
  | "EXPENSE"
  | "SYSTEM";

export interface ActivityLogAPI {
  id: string;
  actor: number | null;
  actor_username: string | null;
  actor_name: string;
  category: ActivityLogCategory;
  action: string;
  description: string;
  reference_number: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

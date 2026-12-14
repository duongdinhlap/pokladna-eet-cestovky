export type AppRole = "admin" | "staff";
export type EetEnv = "playground" | "production";
export type PaymentMethod = "hotove" | "karta" | "qr" | "prevod" | "brana";
export type PaymentKind = "full" | "deposit" | "final";
export type EetStatus = "pending" | "ok" | "error" | "not_required";
export type VatMode = "p89" | "21" | "12" | "0" | "none";
export type Paper = "58" | "80" | "a4";

export const EET_METHODS: PaymentMethod[] = ["hotove", "karta", "qr"];
export const PAYMENT_METHODS: PaymentMethod[] = ["hotove", "karta", "qr", "prevod", "brana"];

export interface Settings {
  id: 1;
  brand_name: string;
  company_name: string;
  sidlo: string;
  ico: string;
  dic: string;
  vat_payer: boolean;
  register_note: string;
  email: string;
  phone: string;
  web: string;
  receipt_thanks: string;
  eet_env: EetEnv;
  default_paper: Paper;
  idle_logout_minutes: number;
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  address: string;
  icp: string | null;
  eet_unit: string | null;
  pos_id: string;
  active: boolean;
  sort_order: number;
}

export interface Service {
  id: string;
  name: string;
  default_price: number;
  sort_order: number;
  active: boolean;
  icon: string;
  vat_mode: VatMode;
}

export interface SaleItem {
  name: string;
  price: number;
  qty: number;
  line_total: number;
  vat_mode: VatMode;
  service_id?: string | null;
}

export interface Snapshot {
  brand_name: string;
  company_name: string;
  sidlo: string;
  ico: string;
  dic: string;
  vat_payer: boolean;
  register_note: string;
  email: string;
  phone: string;
  web: string;
  receipt_thanks?: string;
  branch: { name: string; address: string; icp: string | null; eet_unit: string | null; pos_id: string };
}

export interface Sale {
  id: string;
  receipt_number: string;
  created_at: string;
  created_by: string | null;
  branch_id: string;
  total_amount: number;
  payment_method: PaymentMethod;
  payment_kind: PaymentKind;
  items: SaleItem[];
  note: string | null;
  customer_name: string | null;
  customer_email: string | null;
  booking_ref: string | null;
  travel_date: string | null;
  pax: number | null;
  order_total: number | null;
  booking_paid_before: number | null;
  cash_given: number | null;
  cash_change: number | null;
  storno_of: string | null;
  storno_reason: string | null;
  snapshot: Snapshot;
  eet_env: EetEnv;
  eet_status: EetStatus;
  eet_pok: string | null;
  eet_test: boolean | null;
  eet_attempts: number;
  eet_last_attempt_at: string | null;
  eet_last_error: string | null;
  eet_warnings: string[] | null;
  eet_dat_prij: string | null;
}

export interface BookingSummary {
  booking_ref: string;
  paid: number;
  order_total: number | null;
  customer_name: string | null;
  travel_date: string | null;
  pax: number | null;
  payments: { id: string; receipt_number: string; created_at: string; total_amount: number; payment_method: PaymentMethod; payment_kind: PaymentKind }[];
}

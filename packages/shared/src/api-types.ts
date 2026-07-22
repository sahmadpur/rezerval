import type { z } from "zod";
import type {
  bookingCreateSchema,
  businessRegistrationSchema,
  loginPasswordSchema,
  registerCompleteSchema,
  registerStartSchema,
  registerVerifySchema,
  serviceSchema,
  workingHoursSchema,
} from "./validation";

// --- Request DTOs (inferred from validation.ts schemas) -------------------------

export type RegisterStartRequest = z.infer<typeof registerStartSchema>;
export type RegisterVerifyRequest = z.infer<typeof registerVerifySchema>;
export type RegisterCompleteRequest = z.infer<typeof registerCompleteSchema>;
export type LoginPasswordRequest = z.infer<typeof loginPasswordSchema>;
export type BusinessRegistrationRequest = z.infer<typeof businessRegistrationSchema>;
export type ServiceInput = z.infer<typeof serviceSchema>;
export type WorkingHoursInput = z.infer<typeof workingHoursSchema>;
export type BookingCreateRequest = z.infer<typeof bookingCreateSchema>;

// --- Shared enums (mirrors apps/api/prisma/schema.prisma) -----------------------

export type Role = "CUSTOMER" | "BUSINESS_OWNER" | "ADMIN";
export type Locale = "az" | "ru" | "en";
export type Plan = "STANDARD" | "PREMIUM";
export type BusinessCategory =
  | "BARBER"
  | "DOCTOR"
  | "PSYCHOLOGIST"
  | "DENTIST"
  | "TUTOR"
  | "COACH"
  | "BEAUTY"
  | "OTHER";
export type BookingStatus =
  | "PENDING"
  | "CONFIRMED"
  | "COMPLETED"
  | "CANCELLED_BY_CUSTOMER"
  | "CANCELLED_BY_BUSINESS"
  | "NO_SHOW";
export type SubscriptionStatus = "TRIAL" | "ACTIVE" | "GRACE" | "LOCKED";
export type InvoiceStatus = "PAID" | "FREE_PERIOD" | "UNPAID" | "OVERDUE" | "VOID";

// --- Response DTOs ----------------------------------------------------------------

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  roles: Role[];
  preferredLanguage: Locale;
  profileComplete: boolean;
}

export interface SlotDto {
  startsAtIso: string;
  staffId?: string;
}

export interface BookingDto {
  id: string;
  businessId: string;
  serviceId: string;
  staffId?: string | null;
  customerId?: string | null;
  walkInName?: string | null;
  walkInPhone?: string | null;
  startsAtIso: string;
  endsAtIso: string;
  status: BookingStatus;
  priceAzn: number;
  createdAtIso: string;
}

export interface BusinessPublicServiceDto {
  id: string;
  nameAz: string;
  nameRu?: string | null;
  nameEn?: string | null;
  durationMin: number;
  priceAzn: number;
  bufferMin: number;
}

export interface BusinessPublicDto {
  id: string;
  slug: string;
  publicName: string;
  category: BusinessCategory;
  city: string;
  street: string;
  lat?: number | null;
  lng?: number | null;
  logoPath?: string | null;
  descriptionAz?: string | null;
  descriptionRu?: string | null;
  descriptionEn?: string | null;
  services: BusinessPublicServiceDto[];
}

export interface InvoiceDto {
  id: string;
  number: string;
  subscriptionId: string;
  periodStartIso: string;
  periodEndIso: string;
  plan: Plan;
  amountAzn: number;
  vatPercent: number;
  status: InvoiceStatus;
  pdfPath?: string | null;
  issuedAtIso: string;
  dueAtIso?: string | null;
  paidAtIso?: string | null;
}

export interface SubscriptionDto {
  id: string;
  businessId: string;
  plan: Plan;
  pendingPlan?: Plan | null;
  trialEndsAtIso: string;
  billingAnchorDay: number;
  status: SubscriptionStatus;
  discountPercent: number;
  currentPeriodEndIso: string;
  /**
   * Trial banner fields (Task 4.2), populated only while `status === "TRIAL"`
   * -- `null` otherwise (subscription is active/grace/locked, or the trial
   * has technically elapsed but the next billing run hasn't caught up yet).
   */
  freeMonthsLeft: number | null;
  /** `dd.MM.yyyy`, Asia/Baku. */
  firstPaymentDate: string | null;
  /** e.g. `"30.00 AZN"`. */
  firstPaymentAmount: string | null;
}

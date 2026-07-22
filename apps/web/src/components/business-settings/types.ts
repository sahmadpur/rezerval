import type { BusinessCategory, Plan, SubscriptionDto } from "@rezerval/shared";

/** A single service owned by the business, as returned by `GET /businesses/mine`. */
export interface BusinessOwnerServiceDto {
  id: string;
  nameAz: string;
  nameRu?: string | null;
  nameEn?: string | null;
  durationMin: number;
  priceAzn: number;
  bufferMin: number;
  isActive: boolean;
}

/** A staff member and the services they perform. */
export interface BusinessOwnerStaffDto {
  id: string;
  name: string;
  isActive: boolean;
  serviceIds: string[];
}

/** One weekday's working-hours row. `weekday` follows JS `Date#getDay()`: 0 = Sunday .. 6 = Saturday. */
export interface WorkingHoursDay {
  weekday: number;
  startMin: number;
  endMin: number;
  breakStartMin?: number;
  breakEndMin?: number;
}

/** A staff member's custom schedule that overrides `businessHours` for that person. */
export interface StaffHoursOverride {
  staffId: string;
  hours: WorkingHoursDay[];
}

/** Canonical, UI-facing shape of working hours — always this shape after `normalizeWorkingHours`. */
export interface NormalizedWorkingHours {
  businessHours: WorkingHoursDay[];
  staffOverrides: StaffHoursOverride[];
}

/** Full business payload from `GET /businesses/mine`, owner-scoped. */
export interface BusinessOwnerDto {
  id: string;
  slug: string;
  publicName: string;
  legalName: string;
  voen: string;
  legalForm: string;
  category: BusinessCategory;
  contactFullName: string;
  phone: string;
  email: string;
  city: string;
  street: string;
  lat?: number | null;
  lng?: number | null;
  logoPath?: string | null;
  descriptionAz?: string | null;
  descriptionRu?: string | null;
  descriptionEn?: string | null;
  requireCustomerFin: boolean;
  autoConfirmBookings: boolean;
  cancellationPolicyHours: number;
  plan: Plan;
  services: BusinessOwnerServiceDto[];
  staff: BusinessOwnerStaffDto[];
  /** Raw, possibly non-canonical shape — always pass through `normalizeWorkingHours` before use. */
  workingHours: unknown;
  subscription: SubscriptionDto;
}

/** Fields PATCHable via `PATCH /businesses/mine` from the Profile tab. */
export interface ProfilePatch {
  publicName: string;
  descriptionAz?: string;
  descriptionRu?: string;
  descriptionEn?: string;
  city: string;
  street: string;
  lat?: number;
  lng?: number;
  logoPath?: string;
  contactFullName: string;
  phone: string;
  email: string;
}

/** Fields PATCHable via `PATCH /businesses/mine` from the Policies tab. */
export interface PoliciesPatch {
  cancellationPolicyHours: number;
  autoConfirmBookings: boolean;
  requireCustomerFin: boolean;
}

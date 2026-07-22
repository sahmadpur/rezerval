import { z } from 'zod';
import { InvoiceStatus } from '@prisma/client';
import {
  businessCategorySchema,
  emailSchema,
  legalFormSchema,
  planSchema,
} from '@rezerval/shared';

/** `POST /admin/subscriptions/:id/extend-trial` -- 1..12 calendar months. */
export const extendTrialSchema = z.object({
  months: z.number().int().min(1).max(12),
});
export type ExtendTrialRequest = z.infer<typeof extendTrialSchema>;

/** `POST /admin/subscriptions/:id/discount` -- 0..100, clamped by the schema itself. */
export const discountSchema = z.object({
  percent: z.number().int().min(0).max(100),
});
export type DiscountRequest = z.infer<typeof discountSchema>;

/**
 * `POST /admin/businesses` -- minimal admin-created business (no service
 * wizard). Creates the owner user (no password -- OTP login) if
 * `ownerEmail` isn't already registered.
 */
export const createAdminBusinessSchema = z.object({
  ownerEmail: emailSchema,
  publicName: z.string().min(1, 'Public name is required'),
  legalName: z.string().min(1, 'Legal name is required'),
  voen: z.string().regex(/^\d{10}$/, 'VÖEN must be exactly 10 digits'),
  category: businessCategorySchema,
  legalForm: legalFormSchema,
  plan: planSchema,
  withTrial: z.boolean(),
  isTestAccount: z.boolean(),
});
export type CreateAdminBusinessRequest = z.infer<
  typeof createAdminBusinessSchema
>;

/** `GET /admin/invoices?status=&page=` -- both params optional. */
export const listAdminInvoicesQuerySchema = z.object({
  status: z.nativeEnum(InvoiceStatus).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
});
export type ListAdminInvoicesQuery = z.infer<
  typeof listAdminInvoicesQuerySchema
>;

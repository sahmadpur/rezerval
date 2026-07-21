import { z } from 'zod';
import {
  businessCategorySchema,
  emailSchema,
  localeSchema,
  phoneAzSchema,
} from '@rezerval/shared';

/**
 * `PATCH /businesses/mine` editable settings (Task 2.1 contract): publicName,
 * description*, address, logoPath, requireCustomerFin, autoConfirmBookings,
 * cancellationPolicyHours, contact fields. Deliberately excludes voen,
 * legalName, legalForm, category, plan, services, staff, workingHours --
 * those are either immutable post-registration or owned by later tasks
 * (2.2 services/staff/hours, 4.x billing/plan changes).
 *
 * `.strict()` so an attempt to smuggle a non-settings field (e.g. `voen`)
 * through this endpoint is a 400, not a silently-ignored no-op.
 */
export const businessSettingsUpdateSchema = z
  .object({
    publicName: z.string().min(1, 'Public name is required').optional(),
    descriptionAz: z.string().optional(),
    descriptionRu: z.string().optional(),
    descriptionEn: z.string().optional(),
    city: z.string().min(1, 'City is required').optional(),
    street: z.string().min(1, 'Street is required').optional(),
    lat: z.number().optional(),
    lng: z.number().optional(),
    logoPath: z.string().optional(),
    requireCustomerFin: z.boolean().optional(),
    autoConfirmBookings: z.boolean().optional(),
    cancellationPolicyHours: z.number().int().min(0).max(168).optional(),
    contactFullName: z
      .string()
      .min(1, 'Contact full name is required')
      .optional(),
    phone: phoneAzSchema.optional(),
    email: emailSchema.optional(),
  })
  .strict();
export type BusinessSettingsUpdateRequest = z.infer<
  typeof businessSettingsUpdateSchema
>;

/** `GET /public/businesses?category=&city=&query=&page=` query params. */
export const businessDirectoryQuerySchema = z.object({
  category: businessCategorySchema.optional(),
  city: z.string().min(1).optional(),
  query: z.string().min(1).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
});
export type BusinessDirectoryQuery = z.infer<
  typeof businessDirectoryQuerySchema
>;

/** `GET /public/businesses/:slug?locale=` query params. */
export const businessProfileQuerySchema = z.object({
  locale: localeSchema.optional().default('az'),
});
export type BusinessProfileQuery = z.infer<typeof businessProfileQuerySchema>;

import { z } from "zod";

// --- Primitive field schemas -------------------------------------------------

/** Azerbaijani mobile phone: +994 followed by exactly 9 digits. */
export const phoneAzSchema = z
  .string()
  .regex(/^\+994\d{9}$/, "Phone must match +994XXXXXXXXX");

/** VÖEN (tax id): exactly 10 digits. */
export const voenSchema = z.string().regex(/^\d{10}$/, "VÖEN must be exactly 10 digits");

/** FIN (personal id): exactly 7 uppercase alphanumeric characters. */
export const finSchema = z
  .string()
  .regex(/^[A-Z0-9]{7}$/, "FIN must be exactly 7 uppercase alphanumeric characters");

export const emailSchema = z.string().email();

/** No composition rules beyond minimum length (YAGNI). */
export const passwordSchema = z.string().min(8, "Password must be at least 8 characters");

/** One-time password: exactly 6 digits. */
export const otpCodeSchema = z.string().regex(/^\d{6}$/, "OTP code must be exactly 6 digits");

export const localeSchema = z.enum(["az", "ru", "en"]);

export const legalFormSchema = z.enum(["FIZIKI_SHEXS", "MMC", "OTHER"]);

export const businessCategorySchema = z.enum([
  "BARBER",
  "DOCTOR",
  "PSYCHOLOGIST",
  "DENTIST",
  "TUTOR",
  "COACH",
  "BEAUTY",
  "OTHER",
]);

export const planSchema = z.enum(["STANDARD", "PREMIUM"]);

// --- Auth flows ---------------------------------------------------------------

export const registerStartSchema = z.object({
  email: emailSchema,
});

export const registerVerifySchema = z.object({
  email: emailSchema,
  code: otpCodeSchema,
});

export const registerCompleteSchema = z.object({
  email: emailSchema,
  code: otpCodeSchema,
  password: passwordSchema,
  fullName: z.string().min(1, "Full name is required"),
  phone: phoneAzSchema,
  preferredLanguage: localeSchema,
  dateOfBirth: z.string().datetime().optional(),
  gender: z.string().optional(),
});

export const loginPasswordSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
  rememberMe: z.boolean().optional(),
});

// --- Business wizard ------------------------------------------------------------

export const serviceSchema = z.object({
  nameAz: z.string().min(1, "Service name (az) is required"),
  nameRu: z.string().optional(),
  nameEn: z.string().optional(),
  durationMin: z.number().int().min(5).max(480),
  priceAzn: z.number().min(0),
  bufferMin: z.number().int().min(0).max(120).default(0),
});

export const workingHoursSchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    startMin: z.number().int().min(0).max(1439),
    endMin: z.number().int().min(1).max(1440),
    breakStartMin: z.number().int().min(0).max(1440).optional(),
    breakEndMin: z.number().int().min(0).max(1440).optional(),
  })
  .refine((data) => data.startMin < data.endMin, {
    message: "startMin must be before endMin",
    path: ["endMin"],
  })
  .refine(
    (data) => {
      const hasStart = data.breakStartMin !== undefined;
      const hasEnd = data.breakEndMin !== undefined;
      // both or neither must be present
      if (hasStart !== hasEnd) return false;
      if (!hasStart || !hasEnd) return true;
      return (
        data.breakStartMin! < data.breakEndMin! &&
        data.breakStartMin! >= data.startMin &&
        data.breakEndMin! <= data.endMin
      );
    },
    {
      message:
        "break must be fully inside the working hours range, with breakStartMin < breakEndMin, and both must be provided together",
      path: ["breakStartMin"],
    },
  );

export const businessRegistrationSchema = z.object({
  publicName: z.string().min(1, "Public name is required"),
  legalName: z.string().min(1, "Legal name is required"),
  voen: voenSchema,
  legalForm: legalFormSchema,
  category: businessCategorySchema,
  contactFullName: z.string().min(1, "Contact full name is required"),
  phone: phoneAzSchema,
  email: emailSchema,
  city: z.string().min(1, "City is required"),
  street: z.string().min(1, "Street is required"),
  lat: z.number().optional(),
  lng: z.number().optional(),
  logoPath: z.string().optional(),
  descriptionAz: z.string().optional(),
  descriptionRu: z.string().optional(),
  descriptionEn: z.string().optional(),
  requireCustomerFin: z.boolean().default(false),
  autoConfirmBookings: z.boolean().default(true),
  cancellationPolicyHours: z.number().int().min(0).max(168).default(2),
  plan: planSchema,
  services: z.array(serviceSchema).min(1, "At least one service is required"),
  workingHours: z.array(workingHoursSchema),
  staff: z
    .array(
      z.object({
        name: z.string().min(1, "Staff name is required"),
        serviceIndexes: z.array(z.number().int().min(0)),
      }),
    )
    .optional(),
});

// --- Booking --------------------------------------------------------------------

export const bookingCreateSchema = z.object({
  businessSlug: z.string().min(1),
  serviceId: z.string().min(1),
  staffId: z.string().min(1).optional(),
  startsAtIso: z.string().datetime(),
  fin: finSchema.optional(),
});

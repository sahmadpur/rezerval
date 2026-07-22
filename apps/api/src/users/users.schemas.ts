import { z } from 'zod';
import { localeSchema } from '@rezerval/shared';

export const updateLanguageSchema = z.object({
  preferredLanguage: localeSchema,
});
export type UpdateLanguageRequest = z.infer<typeof updateLanguageSchema>;

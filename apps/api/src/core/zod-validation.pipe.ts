import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/**
 * If `value` is a plain object with a string `email` property, returns a
 * shallow copy with that property trimmed + lowercased. Otherwise returns
 * `value` unchanged.
 *
 * This runs *before* zod validation (not after) so that a request body like
 * `{ email: "  FOO@Bar.com  " }` is normalized before it hits a schema's
 * `z.string().email()` check -- zod's email format rejects surrounding
 * whitespace, so normalizing only on success would reject otherwise-valid
 * requests. Centralizing this here (rather than in each auth handler) is
 * what makes normalization consistent across every `/auth/*` and
 * `/users/*` entry point that takes an `email` field.
 */
function normalizeEmailField(value: unknown): unknown {
  if (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    'email' in value
  ) {
    const record = value as Record<string, unknown>;
    if (typeof record.email === 'string') {
      return { ...record, email: record.email.trim().toLowerCase() };
    }
  }
  return value;
}

/**
 * Validates (and, per the schema's `.transform()`/`.default()` rules,
 * coerces) a request body/param/query against a zod schema. On failure,
 * throws a `BadRequestException` whose response body already matches the
 * project-wide API error shape: `{ statusCode, error, message, details }`.
 *
 * Usage: `@Body(new ZodValidationPipe(someSchema)) dto: SomeType`.
 */
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodType) {}

  // `PipeTransform.transform`'s 2nd param (`ArgumentMetadata`) isn't needed
  // -- one schema is bound per pipe instance -- and TS allows an
  // implementation to take fewer params than the interface declares.
  transform(value: unknown): unknown {
    const result = this.schema.safeParse(normalizeEmailField(value));
    if (!result.success) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Validation failed',
        details: result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    return result.data;
  }
}

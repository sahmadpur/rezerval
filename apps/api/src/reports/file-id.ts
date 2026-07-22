export type ReportKind = 'excel' | 'pdf';

/** The one filename shape this module ever produces or accepts:
 * `report_<from>_<to>.xlsx|pdf`, both dates `YYYY-MM-DD`. */
const FILENAME_PATTERN =
  /^report_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.(xlsx|pdf)$/;

export function reportFilename(
  kind: ReportKind,
  from: string,
  to: string,
): string {
  const ext = kind === 'excel' ? 'xlsx' : 'pdf';
  return `report_${from}_${to}.${ext}`;
}

export function isValidReportFilename(filename: string): boolean {
  return FILENAME_PATTERN.test(filename);
}

export interface DecodedFileId {
  businessId: string;
  filename: string;
}

/**
 * `GET /reports/download/:fileId` design note: rather than a separate
 * "stored file record" table, `fileId` is an opaque, base64url-encoded
 * `"<businessId>:<filename>"` pair. `ReportsController.download` decodes
 * it, rejects anything that doesn't decode to a strictly-shaped report
 * filename (closing path traversal regardless of what garbage a forged
 * `fileId` decodes to -- see {@link isValidReportFilename}), and only then
 * compares the *decoded* `businessId` against the caller's own
 * `req.business.id` (resolved by `OwnerGuard`) before building
 * `storage/reports/<businessId>/<filename>` and streaming it. That
 * businessId comparison -- not which directory happens to be readable --
 * is what makes this "own business only": a caller can't reach another
 * business's report even by guessing/forging a `fileId` naming that
 * business's real file, because the check is against the *encoded*
 * businessId inside the id itself, not against whatever directory the
 * caller's own session resolves to.
 */
export function encodeFileId(businessId: string, filename: string): string {
  return Buffer.from(`${businessId}:${filename}`, 'utf8').toString('base64url');
}

/** Inverse of {@link encodeFileId}. Returns `null` (never throws) for any
 * input that isn't exactly a `businessId:report_...xlsx|pdf` pair -- callers
 * should treat `null` as "not found", not attempt any further parsing. */
export function decodeFileId(fileId: string): DecodedFileId | null {
  const decoded = Buffer.from(fileId, 'base64url').toString('utf8');
  const separatorIdx = decoded.indexOf(':');
  if (separatorIdx <= 0) return null;

  const businessId = decoded.slice(0, separatorIdx);
  const filename = decoded.slice(separatorIdx + 1);
  if (!isValidReportFilename(filename)) return null;

  return { businessId, filename };
}

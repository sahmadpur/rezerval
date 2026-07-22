import {
  decodeFileId,
  encodeFileId,
  isValidReportFilename,
  reportFilename,
} from './file-id';

describe('reportFilename', () => {
  it('builds the xlsx filename', () => {
    expect(reportFilename('excel', '2026-01-01', '2026-01-31')).toBe(
      'report_2026-01-01_2026-01-31.xlsx',
    );
  });

  it('builds the pdf filename', () => {
    expect(reportFilename('pdf', '2026-01-01', '2026-01-31')).toBe(
      'report_2026-01-01_2026-01-31.pdf',
    );
  });
});

describe('isValidReportFilename', () => {
  it('accepts well-formed report filenames', () => {
    expect(isValidReportFilename('report_2026-01-01_2026-01-31.xlsx')).toBe(
      true,
    );
    expect(isValidReportFilename('report_2026-01-01_2026-01-31.pdf')).toBe(
      true,
    );
  });

  it('rejects anything else, including path traversal attempts', () => {
    expect(isValidReportFilename('../../etc/passwd')).toBe(false);
    expect(isValidReportFilename('report_2026-01-01_2026-01-31.exe')).toBe(
      false,
    );
    expect(isValidReportFilename('report_bad_bad.xlsx')).toBe(false);
    expect(isValidReportFilename('')).toBe(false);
  });
});

describe('encodeFileId / decodeFileId', () => {
  it('round-trips businessId + filename', () => {
    const fileId = encodeFileId('biz_123', 'report_2026-01-01_2026-01-31.xlsx');
    expect(decodeFileId(fileId)).toEqual({
      businessId: 'biz_123',
      filename: 'report_2026-01-01_2026-01-31.xlsx',
    });
  });

  it('returns null for a forged fileId decoding to a path-traversal filename', () => {
    const forged = Buffer.from('biz_123:../../../etc/passwd', 'utf8').toString(
      'base64url',
    );
    expect(decodeFileId(forged)).toBeNull();
  });

  it('returns null for arbitrary garbage input (never throws)', () => {
    expect(decodeFileId('not-valid-base64url-!!!')).toBeNull();
    expect(decodeFileId('')).toBeNull();
  });

  it('returns null when there is no businessId (no colon separator, or empty businessId)', () => {
    const noSeparator = Buffer.from(
      'report_2026-01-01_2026-01-31.xlsx',
      'utf8',
    ).toString('base64url');
    expect(decodeFileId(noSeparator)).toBeNull();

    const emptyBusinessId = Buffer.from(
      ':report_2026-01-01_2026-01-31.xlsx',
      'utf8',
    ).toString('base64url');
    expect(decodeFileId(emptyBusinessId)).toBeNull();
  });

  it('decoded businessId differs between two distinct encodings for the same filename (cross-business isolation at the encoding level)', () => {
    const filename = 'report_2026-01-01_2026-01-31.xlsx';
    const a = decodeFileId(encodeFileId('biz_A', filename));
    const b = decodeFileId(encodeFileId('biz_B', filename));
    expect(a?.businessId).toBe('biz_A');
    expect(b?.businessId).toBe('biz_B');
    expect(a?.businessId).not.toBe(b?.businessId);
  });
});

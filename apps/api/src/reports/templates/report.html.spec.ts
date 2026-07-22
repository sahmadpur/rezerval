import { Locale } from '@prisma/client';
import { buildReportHtml, type ReportHtmlData } from './report.html';

function baseData(overrides: Partial<ReportHtmlData> = {}): ReportHtmlData {
  return {
    businessName: 'Test Barbershop',
    logoDataUri: null,
    periodStart: new Date('2026-01-01T00:00:00.000Z'),
    periodEnd: new Date('2026-01-31T00:00:00.000Z'),
    kpis: {
      totalAppointments: 10,
      completionRatePct: 66.7,
      noShowRatePct: 8.3,
    },
    revenueCompletedAzn: '450.00',
    weekChartSvg: '<svg data-testid="week-chart"></svg>',
    topServicesChartSvg: '<svg data-testid="top-services-chart"></svg>',
    rows: [
      {
        startsAt: new Date('2026-01-10T08:00:00.000Z'),
        serviceNameAz: 'Saç kəsimi',
        staffName: 'Anar',
        customerName: 'Vüqar',
        phone: '+994501112233',
        status: 'COMPLETED',
        priceAzn: '30.00',
      },
    ],
    ...overrides,
  };
}

describe('buildReportHtml', () => {
  it('renders a well-formed HTML document', () => {
    const html = buildReportHtml(baseData(), Locale.az);
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<html lang="az">');
    expect(html).toContain('</html>');
  });

  it('renders KPI values and revenue', () => {
    const html = buildReportHtml(baseData(), Locale.en);
    expect(html).toContain('10');
    expect(html).toContain('66.7%');
    expect(html).toContain('8.3%');
    expect(html).toContain('450.00 AZN');
  });

  it('states the completion-rate/no-show-rate/revenue definitions on the report', () => {
    const html = buildReportHtml(baseData(), Locale.en);
    expect(html.toLowerCase()).toContain('pending');
    expect(html.toLowerCase()).toContain('completed');
  });

  it('embeds the pre-built chart SVGs verbatim', () => {
    const html = buildReportHtml(baseData(), Locale.az);
    expect(html).toContain('data-testid="week-chart"');
    expect(html).toContain('data-testid="top-services-chart"');
  });

  it('falls back to the business name as cover text when there is no logo', () => {
    const html = buildReportHtml(baseData({ logoDataUri: null }), Locale.en);
    expect(html).toContain('Test Barbershop');
    expect(html).not.toContain('<img');
  });

  it('renders the logo image when logoDataUri is set, instead of the name as a heading', () => {
    const html = buildReportHtml(
      baseData({ logoDataUri: 'data:image/png;base64,AAAA' }),
      Locale.en,
    );
    expect(html).toContain(
      '<img class="logo" src="data:image/png;base64,AAAA"',
    );
    expect(html).not.toContain('<h1 class="business-name">');
  });

  it('renders the appointment table with the same columns as the Excel export, in order', () => {
    const html = buildReportHtml(baseData(), Locale.en);
    const theadIdx = html.indexOf('<thead>');
    const theadEnd = html.indexOf('</thead>');
    const thead = html.slice(theadIdx, theadEnd);
    const headers = [...thead.matchAll(/<th>([^<]+)<\/th>/g)].map((m) => m[1]);
    expect(headers).toEqual([
      'Date',
      'Time',
      'Service',
      'Staff',
      'Customer',
      'Phone',
      'Status',
      'Price',
    ]);

    expect(html).toContain('10.01.2026');
    expect(html).toContain('12:00'); // 08:00 UTC -> Baku (UTC+4) 12:00
    expect(html).toContain('Anar');
    expect(html).toContain('Vüqar');
    expect(html).toContain('+994501112233');
    expect(html).toContain('30.00 AZN');
  });

  it('escapes HTML-significant characters in user-originated strings (business/service/staff/customer names)', () => {
    const data = baseData({
      businessName: '<b>Evil</b> Salon',
      rows: [
        {
          startsAt: new Date('2026-01-10T08:00:00.000Z'),
          serviceNameAz: '<script>alert(1)</script>',
          staffName: 'A & B',
          customerName: '"Quoted" \'Name\'',
          phone: '+994501112233',
          status: 'COMPLETED',
          priceAzn: '30.00',
        },
      ],
    });
    const html = buildReportHtml(data, Locale.en);
    expect(html).not.toContain('<b>Evil</b>');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('A &amp; B');
    expect(html).toContain('&quot;Quoted&quot; &#39;Name&#39;');
  });

  it('localizes labels per locale (az/ru/en all render distinct title text)', () => {
    const az = buildReportHtml(baseData(), Locale.az);
    const ru = buildReportHtml(baseData(), Locale.ru);
    const en = buildReportHtml(baseData(), Locale.en);
    expect(az).toContain('Hesabat');
    expect(ru).toContain('Отчёт');
    expect(en).toContain('<title>Report');
  });

  it('renders an empty table body (no rows) without throwing', () => {
    const html = buildReportHtml(baseData({ rows: [] }), Locale.en);
    expect(html).toContain('<tbody>');
    expect(html).toContain('</tbody>');
  });
});

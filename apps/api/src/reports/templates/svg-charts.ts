import { escapeHtml } from '../../billing/templates/invoice.html';

/**
 * Pure inline-SVG chart builders for the PDF report (Task 5.2) -- no
 * external chart library, no I/O, no DOM. Each function returns a
 * self-contained `<svg>...</svg>` string that `templates/report.html.ts`
 * embeds directly into the report HTML before it's rendered to PDF by the
 * shared `HtmlToPdfService`.
 *
 * `escapeHtml` (reused from the invoice template -- same five
 * HTML/XML-significant characters) is applied to every label: labels come
 * from tenant data (service/staff names, ISO-week strings we generate
 * ourselves), and this SVG is inlined into HTML fed to a shared,
 * process-wide Chromium page, so the same injection risk applies as any
 * other tenant-controlled string in that HTML (see the doc comment on
 * `escapeHtml` itself).
 */

export interface ChartDatum {
  label: string;
  value: number;
}

const BAR_COLOR = '#2563eb';
const AXIS_COLOR = '#71717a';
const LABEL_COLOR = '#3f3f46';

function emptyChart(width: number, height: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"></svg>`;
}

/**
 * Vertical bar chart (used for "appointments per ISO week"). Bar heights
 * are exactly proportional to `value / max(values)`: doubling a value
 * exactly doubles its bar's pixel height, so the chart is not just
 * visually suggestive but numerically checkable.
 */
export function barChartSvg(data: ChartDatum[]): string {
  const width = 600;
  const height = 260;
  const paddingX = 20;
  const paddingTop = 20;
  const paddingBottom = 40;

  if (data.length === 0) return emptyChart(width, height);

  const max = Math.max(...data.map((d) => d.value), 1);
  const chartHeight = height - paddingTop - paddingBottom;
  const plotWidth = width - paddingX * 2;
  const slotWidth = plotWidth / data.length;
  const barWidth = slotWidth * 0.6;

  const bars = data
    .map((d, i) => {
      const barHeight = (d.value / max) * chartHeight;
      const x = paddingX + i * slotWidth + (slotWidth - barWidth) / 2;
      const y = height - paddingBottom - barHeight;
      const labelX = x + barWidth / 2;
      return [
        `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${barWidth.toFixed(2)}" height="${barHeight.toFixed(2)}" fill="${BAR_COLOR}" />`,
        `<text x="${labelX.toFixed(2)}" y="${(y - 4).toFixed(2)}" font-size="10" fill="${LABEL_COLOR}" text-anchor="middle">${d.value}</text>`,
        `<text x="${labelX.toFixed(2)}" y="${(height - paddingBottom + 14).toFixed(2)}" font-size="9" fill="${LABEL_COLOR}" text-anchor="middle">${escapeHtml(d.label)}</text>`,
      ].join('');
    })
    .join('');

  const axis = `<line x1="${paddingX}" y1="${height - paddingBottom}" x2="${width - paddingX}" y2="${height - paddingBottom}" stroke="${AXIS_COLOR}" stroke-width="1" />`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${axis}${bars}</svg>`;
}

/**
 * Horizontal bar chart (used for "top 5 services by count"). Bar widths are
 * exactly proportional to `value / max(values)`, same rationale as
 * {@link barChartSvg}.
 */
export function hbarChartSvg(data: ChartDatum[]): string {
  const width = 600;
  const rowHeight = 32;
  const paddingLeft = 140;
  const paddingRight = 40;
  const paddingTop = 10;
  const paddingBottom = 10;

  if (data.length === 0) return emptyChart(width, rowHeight);

  const height = paddingTop + paddingBottom + data.length * rowHeight;
  const max = Math.max(...data.map((d) => d.value), 1);
  const plotWidth = width - paddingLeft - paddingRight;

  const bars = data
    .map((d, i) => {
      const barWidth = (d.value / max) * plotWidth;
      const y = paddingTop + i * rowHeight;
      const barHeight = rowHeight * 0.6;
      const barY = y + (rowHeight - barHeight) / 2;
      return [
        `<text x="${paddingLeft - 8}" y="${(y + rowHeight / 2 + 4).toFixed(2)}" font-size="11" fill="${LABEL_COLOR}" text-anchor="end">${escapeHtml(d.label)}</text>`,
        `<rect x="${paddingLeft}" y="${barY.toFixed(2)}" width="${barWidth.toFixed(2)}" height="${barHeight.toFixed(2)}" fill="${BAR_COLOR}" />`,
        `<text x="${(paddingLeft + barWidth + 6).toFixed(2)}" y="${(y + rowHeight / 2 + 4).toFixed(2)}" font-size="11" fill="${LABEL_COLOR}">${d.value}</text>`,
      ].join('');
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${bars}</svg>`;
}

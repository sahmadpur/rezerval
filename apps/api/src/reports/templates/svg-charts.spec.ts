import { barChartSvg, hbarChartSvg } from './svg-charts';

function rectAttrs(
  svg: string,
): { x: number; y: number; width: number; height: number }[] {
  const rects = [...svg.matchAll(/<rect ([^/]+)\/>/g)];
  return rects.map((m) => {
    const attrs: Record<string, number> = {};
    for (const attrMatch of m[1].matchAll(/(\w+)="([-\d.]+)"/g)) {
      attrs[attrMatch[1]] = Number(attrMatch[2]);
    }
    return {
      x: attrs.x,
      y: attrs.y,
      width: attrs.width,
      height: attrs.height,
    };
  });
}

describe('barChartSvg', () => {
  it('produces a well-formed <svg> root element', () => {
    const svg = barChartSvg([{ label: 'W01', value: 3 }]);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(
      true,
    );
    expect(svg.trim().endsWith('</svg>')).toBe(true);
    expect((svg.match(/<svg/g) ?? []).length).toBe(1);
    expect((svg.match(/<\/svg>/g) ?? []).length).toBe(1);
  });

  it('renders one <rect> per data point', () => {
    const svg = barChartSvg([
      { label: 'W01', value: 3 },
      { label: 'W02', value: 5 },
      { label: 'W03', value: 1 },
    ]);
    expect(rectAttrs(svg)).toHaveLength(3);
  });

  it('bar heights are exactly proportional to value (doubling the value doubles the height)', () => {
    const svg = barChartSvg([
      { label: 'a', value: 10 },
      { label: 'b', value: 5 },
    ]);
    const [a, b] = rectAttrs(svg);
    expect(a.height).toBeCloseTo(b.height * 2, 5);
  });

  it('the tallest bar in a set touches the max available chart height (proportional scaling, not clipped)', () => {
    const svg = barChartSvg([
      { label: 'a', value: 2 },
      { label: 'b', value: 4 },
      { label: 'c', value: 1 },
    ]);
    const heights = rectAttrs(svg).map((r) => r.height);
    const max = Math.max(...heights);
    expect(heights).toEqual([max / 2, max, max / 4]);
  });

  it('escapes HTML-significant characters in labels', () => {
    const svg = barChartSvg([{ label: '<script>&"\'</script>', value: 1 }]);
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;&amp;&quot;&#39;&lt;/script&gt;');
  });

  it('returns a valid, empty-but-well-formed svg for no data points (no NaN/Infinity)', () => {
    const svg = barChartSvg([]);
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('Infinity');
  });

  it('never emits NaN/Infinity even when every value is 0', () => {
    const svg = barChartSvg([
      { label: 'a', value: 0 },
      { label: 'b', value: 0 },
    ]);
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('Infinity');
  });
});

describe('hbarChartSvg', () => {
  it('produces a well-formed <svg> root element', () => {
    const svg = hbarChartSvg([{ label: 'Haircut', value: 7 }]);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(
      true,
    );
    expect(svg.trim().endsWith('</svg>')).toBe(true);
  });

  it('renders one <rect> per data point', () => {
    const svg = hbarChartSvg([
      { label: 'Haircut', value: 7 },
      { label: 'Beard trim', value: 3 },
    ]);
    expect(rectAttrs(svg)).toHaveLength(2);
  });

  it('bar widths are exactly proportional to value', () => {
    const svg = hbarChartSvg([
      { label: 'Haircut', value: 9 },
      { label: 'Beard trim', value: 3 },
    ]);
    const [a, b] = rectAttrs(svg);
    expect(a.width).toBeCloseTo(b.width * 3, 5);
  });

  it('escapes HTML-significant characters in labels', () => {
    const svg = hbarChartSvg([{ label: 'Mani<b>kür</b> & Pedikür', value: 1 }]);
    expect(svg).not.toContain('<b>kür</b>');
    expect(svg).toContain('Mani&lt;b&gt;kür&lt;/b&gt; &amp; Pedikür');
  });

  it('returns a valid, empty-but-well-formed svg for no data points', () => {
    const svg = hbarChartSvg([]);
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect(svg).not.toContain('NaN');
  });
});

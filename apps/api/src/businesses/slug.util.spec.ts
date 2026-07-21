import { slugify } from './slug.util';

describe('slugify', () => {
  it('transliterates Azerbaijani-specific characters (ə→e ı→i ş→s ç→c ğ→g ö→o ü→u)', () => {
    expect(slugify('Səlim Bərbər')).toBe('selim-berber');
  });

  it('lowercases and hyphenates spaces', () => {
    expect(slugify('Demo Barbershop')).toBe('demo-barbershop');
  });

  it('handles the full Azerbaijani special-character set together (single-letter mapping, no digraphs)', () => {
    expect(slugify('Şəkər Çörəyi Ğüşçü Öyün')).toBe('seker-coreyi-guscu-oyun');
  });

  it('collapses non-alphanumeric runs into a single hyphen', () => {
    expect(slugify('Ağ  Şəhər -- Salon!!')).toBe('ag-seher-salon');
  });

  it('trims leading and trailing hyphens', () => {
    expect(slugify('  -Merkezi Salon-  ')).toBe('merkezi-salon');
  });

  it('handles uppercase dotted/dotless I forms', () => {
    expect(slugify('İDMAN Studio')).toBe('idman-studio');
    expect(slugify('Işıq Salonu')).toBe('isiq-salonu');
  });

  it('preserves digits', () => {
    expect(slugify('Salon 24/7')).toBe('salon-24-7');
  });
});

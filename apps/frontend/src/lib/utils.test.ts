import { formatDateSafe, formatCurrency } from './utils';

describe('formatDateSafe', () => {
  it('formats a valid Date instance', () => {
    const date = new Date('2024-03-15T12:00:00.000Z');
    const result = formatDateSafe(date);
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
    expect(result).not.toBe('—');
  });

  it('formats a valid ISO date string', () => {
    const result = formatDateSafe('2024-03-15T12:00:00.000Z');
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
    expect(result).not.toBe('—');
  });

  it('formats a numeric timestamp', () => {
    const timestamp = new Date('2024-03-15T12:00:00.000Z').getTime();
    const result = formatDateSafe(timestamp);
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
    expect(result).not.toBe('—');
  });

  it('returns a fallback for null without throwing', () => {
    expect(() => formatDateSafe(null)).not.toThrow();
    const result = formatDateSafe(null);
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('returns a fallback for undefined without throwing', () => {
    expect(() => formatDateSafe(undefined)).not.toThrow();
    const result = formatDateSafe(undefined);
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('returns a fallback for an empty string without throwing', () => {
    expect(() => formatDateSafe('')).not.toThrow();
    const result = formatDateSafe('');
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('returns a fallback for an invalid date string without throwing', () => {
    expect(() => formatDateSafe('not-a-date')).not.toThrow();
    const result = formatDateSafe('not-a-date');
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('returns a fallback for an invalid Date instance without throwing', () => {
    expect(() => formatDateSafe(new Date('invalid'))).not.toThrow();
    const result = formatDateSafe(new Date('invalid'));
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('returns a consistent fallback for all invalid inputs', () => {
    const fallbacks = [
      formatDateSafe(null),
      formatDateSafe(undefined),
      formatDateSafe(''),
      formatDateSafe('not-a-date'),
      formatDateSafe(new Date('invalid')),
    ];
    fallbacks.forEach((value) => {
      expect(value).toBe(fallbacks[0]);
    });
  });
});

describe('formatCurrency', () => {
  it('formats a standard ISO currency code', () => {
    const result = formatCurrency(1234.56, 'USD');
    expect(typeof result).toBe('string');
    expect(result).toContain('1,234.56');
  });

  it('formats another ISO currency code', () => {
    const result = formatCurrency(1000, 'EUR');
    expect(typeof result).toBe('string');
    expect(result).toContain('1,000');
  });

  it('formats a non-ISO currency code such as USDC without throwing', () => {
    expect(() => formatCurrency(500, 'USDC')).not.toThrow();
    const result = formatCurrency(500, 'USDC');
    expect(typeof result).toBe('string');
    expect(result).toContain('500');
  });

  it('formats zero consistently', () => {
    const result = formatCurrency(0, 'USD');
    expect(typeof result).toBe('string');
    expect(result).toContain('0');
  });

  it('formats negative amounts', () => {
    const result = formatCurrency(-250.5, 'USD');
    expect(typeof result).toBe('string');
    expect(result).toContain('250.5');
  });

  it('handles NaN without throwing', () => {
    expect(() => formatCurrency(NaN, 'USD')).not.toThrow();
    const result = formatCurrency(NaN, 'USD');
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('handles Infinity without throwing', () => {
    expect(() => formatCurrency(Infinity, 'USD')).not.toThrow();
    const result = formatCurrency(Infinity, 'USD');
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('handles negative Infinity without throwing', () => {
    expect(() => formatCurrency(-Infinity, 'USD')).not.toThrow();
    const result = formatCurrency(-Infinity, 'USD');
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('produces consistent output for the same inputs', () => {
    expect(formatCurrency(1234.56, 'USD')).toBe(formatCurrency(1234.56, 'USD'));
    expect(formatCurrency(500, 'USDC')).toBe(formatCurrency(500, 'USDC'));
  });
});
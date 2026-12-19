import { formatCurrency } from '@/lib/utils';

export function formatListingPrice(price: number) {
  if (typeof price !== 'number' || !Number.isFinite(price)) {
    return formatCurrency(0);
  }

  return formatCurrency(price);
}
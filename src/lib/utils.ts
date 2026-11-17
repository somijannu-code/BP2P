import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Standard utility to conditionally join and merge Tailwind CSS classes safely
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Formats a numeric or BigInt paise amount into standard Indian Rupee string (₹)
 * Example: 15000000n -> "₹1,50,000.00"
 */
export function formatINR(paise: bigint | number, includeDecimals = true): string {
  const numericRupees = typeof paise === 'bigint' ? Number(paise) / 100 : paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: includeDecimals ? 2 : 0,
    maximumFractionDigits: includeDecimals ? 2 : 0,
  }).format(numericRupees);
}

/**
 * Formats a raw number of rupees into Indian comma grouped notation
 */
export function formatRupees(amount: number, includeDecimals = false): string {
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: includeDecimals ? 2 : 0,
    maximumFractionDigits: includeDecimals ? 2 : 0,
  }).format(amount);
}

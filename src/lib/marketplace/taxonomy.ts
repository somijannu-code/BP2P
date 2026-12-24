// =============================================================================
// Bankscart Marketplace Taxonomy & Quasi-Identifier Generalization
// Standardizes industries and income brackets to eliminate re-identification risk
// Complies with DPDP Act 2023 (§8) & RBI NBFC-P2P Master Directions 2025 (§40)
// =============================================================================

import type { IncomeDisclosureBasis } from './types';

export const INDUSTRY_CATEGORIES = [
  'Technology & IT Services',
  'Banking & Financial Services',
  'Healthcare & Life Sciences',
  'Manufacturing & Engineering',
  'Retail & E-Commerce',
  'Education & Training',
  'Media, Arts & Entertainment',
  'Government & Public Administration',
  'Professional Consulting & Legal',
  'Logistics & Supply Chain',
  'General Services & Others',
] as const;

export type IndustryCategory = typeof INDUSTRY_CATEGORIES[number];

export const CITY_TIERS = [
  'TIER_1',
  'TIER_2',
  'TIER_3',
] as const;

export type CityTier = typeof CITY_TIERS[number];

export const INCOME_BRACKETS = [
  '₹25,000 - ₹50,000',
  '₹50,000 - ₹75,000',
  '₹75,000 - ₹1,00,000',
  '₹1,00,000 - ₹1,50,000',
  '₹1,50,000+',
] as const;

export type IncomeBracket = typeof INCOME_BRACKETS[number];

/**
 * Maps raw monthly income in paise to a standardized, non-identifying income bracket.
 */
export function mapIncomeToBracket(monthlyIncomePaise: bigint | number): IncomeBracket {
  const paise = typeof monthlyIncomePaise === 'bigint' ? monthlyIncomePaise : BigInt(monthlyIncomePaise);
  if (paise < 5000000n) { // < ₹50,000
    return '₹25,000 - ₹50,000';
  } else if (paise < 7500000n) { // < ₹75,000
    return '₹50,000 - ₹75,000';
  } else if (paise < 10000000n) { // < ₹1,00,000
    return '₹75,000 - ₹1,00,000';
  } else if (paise < 15000000n) { // < ₹1,50,000
    return '₹1,00,000 - ₹1,50,000';
  } else {
    return '₹1,50,000+';
  }
}

/**
 * Maps employer or occupation string to a broad, standardized industry category.
 * Prevents specific company names from leaking into discovery queries.
 */
export function mapOccupationToIndustry(occupationOrEmployer?: string | null): IndustryCategory {
  if (!occupationOrEmployer) return 'General Services & Others';
  const text = occupationOrEmployer.toLowerCase();

  if (
    text.includes('tech') ||
    text.includes('software') ||
    /\bit\b/i.test(text) ||
    text.includes('developer') ||
    text.includes('engineer')
  ) {
    return 'Technology & IT Services';
  }
  if (text.includes('bank') || text.includes('finance') || text.includes('fintech') || text.includes('insurance') || text.includes('invest')) {
    return 'Banking & Financial Services';
  }
  if (text.includes('health') || text.includes('pharma') || text.includes('doctor') || text.includes('medical') || text.includes('hospital')) {
    return 'Healthcare & Life Sciences';
  }
  if (text.includes('manuf') || text.includes('factory') || text.includes('industrial') || text.includes('construct')) {
    return 'Manufacturing & Engineering';
  }
  if (text.includes('retail') || text.includes('e-com') || text.includes('store') || text.includes('sales') || text.includes('commerce')) {
    return 'Retail & E-Commerce';
  }
  if (text.includes('teach') || text.includes('edu') || text.includes('school') || text.includes('college') || text.includes('prof')) {
    return 'Education & Training';
  }
  if (text.includes('gov') || text.includes('public') || text.includes('civil') || text.includes('defence')) {
    return 'Government & Public Administration';
  }
  if (text.includes('consult') || text.includes('legal') || text.includes('law') || text.includes('audit') || text.includes('account')) {
    return 'Professional Consulting & Legal';
  }
  if (text.includes('logist') || text.includes('transport') || text.includes('supply') || text.includes('ship')) {
    return 'Logistics & Supply Chain';
  }
  if (text.includes('media') || text.includes('art') || text.includes('design') || text.includes('entertain')) {
    return 'Media, Arts & Entertainment';
  }
  return 'General Services & Others';
}

/** Listings from before migration 077 have no stored basis: nobody could check an income then, so it was declared. */
export function incomeDisclosureBasis(row: any): IncomeDisclosureBasis | null {
  if (!row.borrower_income_bracket) return null;
  return row.borrower_income_basis === 'DOCUMENTS_CHECKED' ? 'DOCUMENTS_CHECKED' : 'DECLARED';
}

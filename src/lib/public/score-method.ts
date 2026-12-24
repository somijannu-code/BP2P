// Phase 94: how the credit score is worked out, for the public page (RBI NBFC-P2P Directions, 2025, para 40(3)(i)).
// The numbers live in the rule engine (section 5 of rule-engine.ts) and the pricing policy. Grades and rates are read
// from the pricing policy; the points below are checked against the rule engine at every boundary by
// tests/phase-94/public-pages.test.ts, so this page cannot quietly drift from the score itself.
import { DRAFT_PRICING_GRID } from '@/lib/pricing/draft-pricing-policy';
import type { Bi } from './content';

export const SCORE_START = 300;
export const SCORE_MAX = 900;

export interface ScorePart { id: 'income' | 'share' | 'left' | 'work' | 'checks'; title: Bi; steps: Array<{ when: Bi; points: number }> }
const step = (en: string, hi: string, points: number) => ({ when: { en, hi }, points });

export const SCORE_PARTS: ScorePart[] = [
  { id: 'income', title: { en: 'Take-home income each month', hi: 'हर महीने हाथ में आने वाली आय' }, steps: [
    step('₹1,00,000 or more', '₹1,00,000 या ज़्यादा', 200), step('₹50,000 or more', '₹50,000 या ज़्यादा', 150),
    step('₹25,000 or more', '₹25,000 या ज़्यादा', 100), step('Less than ₹25,000', '₹25,000 से कम', 40)] },
  { id: 'share', title: { en: 'Share of income that goes on EMIs, with this loan', hi: 'इस लोन सहित, आय का कितना हिस्सा EMI में जाता है' }, steps: [
    step('30% or less', '30% या कम', 200), step('45% or less', '45% या कम', 140), step('55% or less', '55% या कम', 80),
    step('65% or less', '65% या कम', 20), step('More than 65%', '65% से ज़्यादा', 0)] },
  { id: 'left', title: { en: 'Money left each month after costs and all EMIs', hi: 'ख़र्च और सारी EMI के बाद हर महीने बचा पैसा' }, steps: [
    step('₹30,000 or more', '₹30,000 या ज़्यादा', 150), step('₹15,000 or more', '₹15,000 या ज़्यादा', 100),
    step('₹5,000 or more', '₹5,000 या ज़्यादा', 60), step('Less than ₹5,000', '₹5,000 से कम', 20), step('Nothing left', 'कुछ नहीं बचता', 0)] },
  { id: 'work', title: { en: 'Time in the same job or business', hi: 'एक ही नौकरी या कारोबार में बिताया समय' }, steps: [
    step('3 years or more', '3 साल या ज़्यादा', 100), step('2 years or more', '2 साल या ज़्यादा', 75), step('1 year or more', '1 साल या ज़्यादा', 50),
    step('6 months or more', '6 महीने या ज़्यादा', 25), step('Less than 6 months', '6 महीने से कम', 0)] },
  { id: 'checks', title: { en: 'Checks we have completed', hi: 'हमारी पूरी की गई जाँचें' }, steps: [
    step('Identity checked', 'पहचान जाँची गई', 50), step('Bank account confirmed', 'बैंक खाते की पुष्टि हुई', 50), step('Income checked from documents', 'दस्तावेज़ों से आय जाँची गई', 50)] },
];

export interface GradeRow { grade: 'A' | 'B' | 'C' | 'D'; scores: Bi; ratePct: string; meaning: Bi }
const MEANING: Record<string, Bi> = {
  GRADE_A: { en: 'Strongest on income, spare money, steady work and checks', hi: 'आय, बचत, स्थिर काम और जाँचों में सबसे मज़बूत' },
  GRADE_B: { en: 'Strong, with one or two weaker points', hi: 'मज़बूत, एक-दो कमज़ोर बातों के साथ' },
  GRADE_C: { en: 'Meets our policy with less to spare', hi: 'हमारी नीति पर खरा, पर गुंजाइश कम' },
  GRADE_D: { en: 'Highest risk that we list', hi: 'हमारी लिस्टिंग में सबसे ज़्यादा जोखिम' },
};

/** Grades, score ranges and draft rates, straight from the pricing policy. */
export function gradeRows(): GradeRow[] {
  return DRAFT_PRICING_GRID.map((g, i) => {
    const top = i === 0 ? SCORE_MAX : DRAFT_PRICING_GRID[i - 1].minScore - 1;
    const low = Number.isFinite(g.minScore) ? g.minScore : null;
    return {
      grade: g.grade.slice(-1) as GradeRow['grade'],
      scores: low === null ? { en: `${top} or less`, hi: `${top} या कम` } : { en: `${low} to ${top}`, hi: `${low} से ${top}` },
      ratePct: `${(g.interestRateBps / 100).toFixed(2)}%`,
      meaning: MEANING[g.grade],
    };
  });
}

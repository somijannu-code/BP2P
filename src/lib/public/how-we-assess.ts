// Phase 94: words for /how-we-assess. The numbers come from score-method.ts, the pricing policy and the policy in force.
import { INCOME_CHECK_VALID_DAYS } from '@/lib/income/income-state';
import { formatInrFromPaise } from '@/lib/ui/format';
import type { UnderwritingPolicy } from '@/lib/underwriting/types';
import { p, section, ul, type Bi, type Section } from './content';

export const ASSESS_TITLE: Bi = { en: 'How we assess borrowers', hi: 'हम उधारकर्ताओं का आकलन कैसे करते हैं' };
export const ASSESS_INTRO: Bi = {
  en: 'Every loan request gets a Bankscart score and a grade. This page shows exactly how they are worked out, what they mean and what they do not tell you.',
  hi: 'हर लोन अनुरोध को Bankscart का एक स्कोर और ग्रेड मिलता है। यह पेज दिखाता है कि वे ठीक-ठीक कैसे निकाले जाते हैं, उनका क्या मतलब है और वे क्या नहीं बताते।',
};
export const NOT_A_BUREAU_SCORE: Bi = {
  en: 'This is our own internal assessment, not a credit bureau score. We do not use credit bureau data yet. A good grade does not mean the loan will be repaid.',
  hi: 'यह हमारा अपना आंतरिक आकलन है, क्रेडिट ब्यूरो का स्कोर नहीं। हम अभी क्रेडिट ब्यूरो का डेटा इस्तेमाल नहीं करते। अच्छे ग्रेड का मतलब यह नहीं कि लोन चुक ही जाएगा।',
};

export const BEFORE_SCORE: Section[] = [
  section('steps', ['Who decides', 'फ़ैसला कौन करता है'],
    p('A computer adds up the score from fixed rules, the same for everyone. It never decides a loan. One member of staff reads the request and recommends; a different one decides. Each lender then chooses for themselves whether to fund it.',
      'कंप्यूटर तय नियमों से स्कोर जोड़ता है, जो सबके लिए एक जैसे हैं। वह कभी लोन का फ़ैसला नहीं करता। स्टाफ़ का एक सदस्य अनुरोध पढ़कर सिफ़ारिश करता है; दूसरा फ़ैसला करता है। फिर हर लेंडर ख़ुद चुनता है कि फ़ंड करना है या नहीं।')),
];

export const AFTER_SCORE: Section[] = [
  section('income', ['Declared and checked income', 'बताई गई और जाँची गई आय'],
    p('What a borrower types is called declared. It becomes checked only when two members of staff have each read the borrower’s documents, such as payslips or bank statements, and agree on the figure.',
      'उधारकर्ता जो लिखता है उसे बताई गई आय कहते हैं। वह जाँची गई तभी बनती है जब स्टाफ़ के दो सदस्य उधारकर्ता के दस्तावेज़, जैसे वेतन पर्ची या बैंक स्टेटमेंट, अलग-अलग पढ़ें और राशि पर सहमत हों।'),
    ul(
      ['Each listing tells lenders whether the income was declared or checked.', 'हर लिस्टिंग लेंडरों को बताती है कि आय बताई गई है या जाँची गई।'],
      [`A check counts for ${INCOME_CHECK_VALID_DAYS} days, or until the borrower changes their income or work.`, `एक जाँच ${INCOME_CHECK_VALID_DAYS} दिनों तक मानी जाती है, या जब तक उधारकर्ता अपनी आय या काम न बदले।`],
      ['A loan can be approved without this check only as a written exception, agreed by two people. Lenders still see “declared, not checked”.', 'इस जाँच के बिना लोन केवल लिखित अपवाद के रूप में, दो लोगों की सहमति से मंज़ूर हो सकता है। लेंडरों को तब भी "बताई गई, जाँची नहीं गई" दिखता है।'],
    )),
  section('not-used', ['What we do not use', 'हम क्या इस्तेमाल नहीं करते'],
    ul(
      ['Sex, caste, religion, marital status or where you were born.', 'लिंग, जाति, धर्म, वैवाहिक स्थिति या आपका जन्म स्थान।'],
      ['Credit bureau reports. Bankscart is not a member of a credit bureau. When that changes, we will update this page first.', 'क्रेडिट ब्यूरो की रिपोर्ट। Bankscart किसी क्रेडिट ब्यूरो का सदस्य नहीं है। जब यह बदलेगा, हम पहले यह पेज बदलेंगे।'],
      ['Your contacts, photos, messages or social media.', 'आपके संपर्क, फ़ोटो, संदेश या सोशल मीडिया।'],
    ),
    p('If a detail we need is missing, we ask for it. We do not lower the score by guessing.', 'अगर कोई ज़रूरी जानकारी नहीं है, तो हम उसे माँगते हैं। हम अंदाज़ा लगाकर स्कोर कम नहीं करते।')),
  section('limits', ['What the score cannot tell you', 'स्कोर क्या नहीं बता सकता'],
    ul(
      ['It does not know about loans or missed payments the borrower has not told us about.', 'इसे उन लोन या छूटे भुगतानों का पता नहीं जो उधारकर्ता ने हमें नहीं बताए।'],
      ['It describes the borrower on the day it was worked out. A job can be lost the next month.', 'यह उधारकर्ता को उस दिन के हिसाब से बताता है जब इसे निकाला गया। अगले महीने नौकरी जा सकती है।'],
      ['It has not been tested against years of real repayments, because Bankscart has not lent real money.', 'इसे असली भुगतानों के सालों के आँकड़ों से परखा नहीं गया है, क्योंकि Bankscart के ज़रिए असली पैसा उधार नहीं दिया गया है।'],
    )),
  section('wrong', ['If you think we got it wrong', 'अगर आपको लगे कि हमसे ग़लती हुई'],
    p('If you are a borrower, you can see the reason for a decision in your application. Ask us to correct a detail or look again by raising a complaint.', 'अगर आप उधारकर्ता हैं, तो फ़ैसले का कारण अपने आवेदन में देख सकते हैं। कोई जानकारी ठीक कराने या दोबारा देखने के लिए शिकायत दर्ज करें।')),
];

/** The checks in the policy now in force, in plain words. */
export function policyChecks(policy: UnderwritingPolicy): Bi[] {
  const inr = (v: bigint | number) => formatInrFromPaise(String(v));
  const pct = (bps: number) => `${bps / 100}%`;
  const after = policy.rulesConfig?.maxPostLoanDtiBps || 6000;
  const left = BigInt(policy.rulesConfig?.minPostLoanDisposableIncomePaise || 500000);
  const m = policy.minEmploymentMonths;
  return [
    { en: `Take-home income of at least ${inr(policy.minNetMonthlyIncomePaise)} a month.`, hi: `हर महीने कम से कम ${inr(policy.minNetMonthlyIncomePaise)} हाथ में आने वाली आय।` },
    { en: `At least ${m} months in the same job or business.`, hi: `एक ही नौकरी या कारोबार में कम से कम ${m} महीने।` },
    { en: `Existing EMIs of no more than ${pct(policy.maxDtiRatioBps)} of income, and no more than ${pct(after)} with this loan.`, hi: `मौजूदा EMI आय के ${pct(policy.maxDtiRatioBps)} से ज़्यादा नहीं, और इस लोन के साथ ${pct(after)} से ज़्यादा नहीं।` },
    { en: `At least ${inr(left)} left each month after costs and all EMIs.`, hi: `ख़र्च और सारी EMI के बाद हर महीने कम से कम ${inr(left)} बचें।` },
    { en: 'Identity checked, bank account confirmed and loans on other P2P platforms declared.', hi: 'पहचान जाँची गई हो, बैंक खाते की पुष्टि हुई हो और दूसरे P2P प्लेटफ़ॉर्म के लोन बताए गए हों।' },
    { en: 'All P2P loans together no more than ₹10,00,000, for no more than 36 months. These two are RBI limits.', hi: 'सारे P2P लोन मिलाकर ₹10,00,000 से ज़्यादा नहीं, और 36 महीनों से ज़्यादा नहीं। ये दोनों RBI की सीमाएँ हैं।' },
  ];
}

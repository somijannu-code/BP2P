// Phase 94: words for /about (business model: RBI NBFC-P2P Directions, 2025, para 40(3)(v)). Nothing here claims a
// registration, an approval, an office or a person that does not exist.
import { LoanPricingService } from '@/lib/pricing/pricing';
import { p, section, ul, type Bi, type Section } from './content';

const fee = LoanPricingService.DEFAULT_PLATFORM_FEE_BPS / 100;

export const ABOUT_TITLE: Bi = { en: 'About Bankscart', hi: 'Bankscart के बारे में' };
export const ABOUT_INTRO: Bi = {
  en: 'Bankscart is a place where people who need a loan meet people willing to lend, one loan at a time. The lender always chooses.',
  hi: 'Bankscart वह जगह है जहाँ लोन चाहने वाले लोग उधार देने को तैयार लोगों से मिलते हैं, एक बार में एक लोन। चुनाव हमेशा लेंडर का होता है।',
};
export const ABOUT_SECTIONS: Section[] = [
  section('registration', ['Our registration', 'हमारा रजिस्ट्रेशन'],
    p('Bankscart is not registered with the Reserve Bank of India. A company must hold a Certificate of Registration as an NBFC-P2P before it can run a platform like this with real money. We do not have one.',
      'Bankscart भारतीय रिज़र्व बैंक के साथ रजिस्टर नहीं है। असली पैसे के साथ ऐसा प्लेटफ़ॉर्म चलाने से पहले कंपनी के पास NBFC-P2P का रजिस्ट्रेशन प्रमाणपत्र होना ज़रूरी है। हमारे पास यह नहीं है।'),
    p('So this site is a sandbox: a working preview with simulated payments. The registered name, office and certificate number will be shown here if and when registration is granted.',
      'इसलिए यह साइट एक सैंडबॉक्स है: नक़ली भुगतानों वाला चलता हुआ पूर्वावलोकन। रजिस्ट्रेशन मिलने पर पंजीकृत नाम, कार्यालय और प्रमाणपत्र संख्या यहाँ दिखाई जाएगी।')),
  section('do', ['What we do', 'हम क्या करते हैं'],
    ul(
      ['Check who borrowers and lenders are.', 'जाँचते हैं कि उधारकर्ता और लेंडर कौन हैं।'],
      ['Assess each loan request and show how we did it.', 'हर लोन अनुरोध का आकलन करते हैं और दिखाते हैं कि कैसे किया।'],
      ['List approved requests, without the borrower’s name, for lenders to look through.', 'मंज़ूर अनुरोध उधारकर्ता के नाम के बिना लेंडरों के देखने के लिए लगाते हैं।'],
      ['Prepare the agreement, keep the records, send reminders and follow up on late payments.', 'एग्रीमेंट तैयार करते हैं, रिकॉर्ड रखते हैं, याद दिलाते हैं और देर से होने वाले भुगतानों पर नज़र रखते हैं।'],
      ['Publish every month how the loans are doing, including losses.', 'हर महीने छापते हैं कि लोन कैसे चल रहे हैं, नुकसान सहित।'],
    )),
  section('do-not', ['What we never do', 'हम क्या कभी नहीं करते'],
    ul(
      ['Lend our own money, guarantee a loan or promise a return.', 'अपना पैसा उधार देना, लोन की गारंटी देना या रिटर्न का वादा करना।'],
      ['Choose loans for you, invest your money automatically or pool it with other people’s.', 'आपके लिए लोन चुनना, आपका पैसा अपने-आप निवेश करना या उसे दूसरों के पैसे में मिलाना।'],
      ['Take deposits, or let anyone take their money out of a loan early.', 'जमा राशि लेना, या किसी को लोन से समय से पहले पैसा निकालने देना।'],
      ['Sell loans or other products from somebody else.', 'किसी और के लोन या दूसरे उत्पाद बेचना।'],
    )),
  section('money', ['How the money will flow', 'पैसा कैसे चलेगा'],
    p('After registration, lenders’ money and borrowers’ EMIs will pass through two separate escrow accounts run by a bank-promoted trustee and leave them within one working day. No bank or trustee is appointed yet. Bankscart will never hold customers’ money in its own accounts.',
      'रजिस्ट्रेशन के बाद लेंडरों का पैसा और उधारकर्ताओं की EMI बैंक द्वारा प्रवर्तित ट्रस्टी के दो अलग एस्क्रो खातों से होकर जाएगी और एक कार्य दिवस के भीतर वहाँ से निकल जाएगी। अभी कोई बैंक या ट्रस्टी नियुक्त नहीं है। Bankscart ग्राहकों का पैसा अपने खातों में कभी नहीं रखेगा।')),
  section('earn', ['How we earn', 'हम कैसे कमाते हैं'],
    p(`Borrowers pay one fee of ${fee}% of the loan amount plus GST when the loan is paid out. Lenders pay nothing. This is draft pricing, pending Board approval. We earn the same whatever grade or lender is involved, so we have no reason to push a particular loan.`,
      `लोन मिलने पर उधारकर्ता लोन राशि का ${fee}% और GST एक बार शुल्क देते हैं। लेंडर कुछ नहीं देते। यह ड्राफ़्ट मूल्य है, बोर्ड की मंज़ूरी बाक़ी है। ग्रेड या लेंडर कोई भी हो, हमारी कमाई उतनी ही रहती है, इसलिए किसी ख़ास लोन पर ज़ोर देने का हमारे पास कोई कारण नहीं।`)),
];

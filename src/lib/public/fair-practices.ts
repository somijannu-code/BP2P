// Phase 94: Fair Practices Code (RBI NBFC-P2P Directions, 2025, para 45). A complete draft that says what the platform
// already does; the Board must approve it before launch. English is authoritative.
import { COOLING_OFF_DAYS } from '@/lib/borrower/kfs';
import { NPA_DPD_THRESHOLD } from '@/lib/lender/portfolio-service';
import { PENAL_CHARGE_POLICY } from '@/lib/pricing/servicing-policy';
import { GrievanceRedressalService } from '@/lib/compliance/grievance';
import { p, section, ul, type LegalDoc } from './content';

const days = GrievanceRedressalService.STATUTORY_MAX_RESOLUTION_DAYS;

export const FAIR_PRACTICES: LegalDoc = {
  slug: 'fair-practices-code',
  title: { en: 'Fair Practices Code', hi: 'उचित व्यवहार संहिता' },
  intro: {
    en: 'This code says how Bankscart treats everyone who borrows or lends here. It applies to our staff and to anyone who works for us.',
    hi: 'यह संहिता बताती है कि यहाँ उधार लेने या देने वाले हर व्यक्ति के साथ Bankscart कैसा व्यवहार करता है। यह हमारे स्टाफ़ और हमारे लिए काम करने वाले हर व्यक्ति पर लागू होती है।',
  },
  version: 'v1.0',
  date: '2026-12-23',
  sections: [
    section('promises', ['1. Our promises to you', '1. आपसे हमारे वादे'],
      ul(
        ['We treat you with respect and tell you the truth, in words you can follow.', 'हम आपके साथ सम्मान से पेश आते हैं और आसान शब्दों में सच बताते हैं।'],
        ['We do not treat anyone differently because of sex, caste, religion, marital status, language or disability.', 'हम लिंग, जाति, धर्म, वैवाहिक स्थिति, भाषा या दिव्यांगता के कारण किसी से अलग व्यवहार नहीं करते।'],
        ['We show every cost before you agree to anything. There are no hidden charges.', 'आपकी सहमति से पहले हम हर लागत दिखाते हैं। कोई छिपा शुल्क नहीं है।'],
        ['We never promise a loan, a return or the recovery of money.', 'हम कभी लोन, रिटर्न या पैसे की वसूली का वादा नहीं करते।'],
      )),
    section('applications', ['2. Loan applications', '2. लोन आवेदन'],
      ul(
        ['The form says what we need and why. You get a reference number as soon as you send it.', 'फ़ॉर्म बताता है कि हमें क्या चाहिए और क्यों। भेजते ही आपको संदर्भ संख्या मिलती है।'],
        ['One member of staff reviews your request and a different one decides. We tell you the result in your account.', 'स्टाफ़ का एक सदस्य आपके अनुरोध की समीक्षा करता है और दूसरा फ़ैसला करता है। नतीजा हम आपके खाते में बताते हैं।'],
        ['If we need more, we ask you clearly. If we say no, we give you the reason in writing.', 'अगर हमें और जानकारी चाहिए, तो हम साफ़ पूछते हैं। अगर हम मना करते हैं, तो लिखित में कारण बताते हैं।'],
        ['How the credit score works is published on the page “How we assess borrowers”.', 'क्रेडिट स्कोर कैसे काम करता है, यह "हम उधारकर्ताओं का आकलन कैसे करते हैं" पेज पर छपा है।'],
      )),
    section('terms', ['3. Interest, fees and the agreement', '3. ब्याज, शुल्क और एग्रीमेंट'],
      ul(
        ['The interest rate depends on the borrower’s grade. The rates and grades are published. They are draft figures until the Board approves them.', 'ब्याज दर उधारकर्ता के ग्रेड पर निर्भर करती है। दरें और ग्रेड छापे जाते हैं। बोर्ड की मंज़ूरी तक ये ड्राफ़्ट आँकड़े हैं।'],
        ['Before signing, the borrower gets a Key Fact Statement with the interest rate, the yearly cost including fees (APR), every fee, the EMI and the total to repay.', 'साइन करने से पहले उधारकर्ता को मुख्य तथ्य विवरण मिलता है, जिसमें ब्याज दर, शुल्क सहित सालाना लागत (APR), हर शुल्क, EMI और कुल वापसी राशि होती है।'],
        ['You get a copy of the signed agreement, and can download it at any time.', 'आपको साइन किए एग्रीमेंट की कॉपी मिलती है, और आप उसे कभी भी डाउनलोड कर सकते हैं।'],
        ['The terms of a signed loan do not change without the agreement of the people who signed it.', 'साइन किए गए लोन की शर्तें, साइन करने वालों की सहमति के बिना नहीं बदलतीं।'],
        [`A borrower may leave the loan within ${COOLING_OFF_DAYS} days of being paid, without a penalty.`, `उधारकर्ता पैसा मिलने के ${COOLING_OFF_DAYS} दिनों के भीतर बिना जुर्माने के लोन छोड़ सकता है।`],
        [`A late payment charge is a fixed amount, charged at most ${PENAL_CHARGE_POLICY.maxPerInstalment} time for each EMI. It is never added to the interest rate, and no interest is charged on it. None is collected today.`,
          `विलंब शुल्क एक तय राशि है, हर EMI पर अधिकतम ${PENAL_CHARGE_POLICY.maxPerInstalment} बार। यह ब्याज दर में कभी नहीं जोड़ा जाता और इस पर ब्याज नहीं लगता। आज यह नहीं लिया जाता।`],
      )),
    section('lenders', ['4. Lenders', '4. लेंडर'],
      ul(
        ['We show lenders the loan amount, interest rate, length, purpose, our assessment and the borrower’s details in ranges, so that they can decide for themselves.', 'हम लेंडरों को लोन राशि, ब्याज दर, अवधि, मक़सद, हमारा आकलन और उधारकर्ता का विवरण दायरों में दिखाते हैं, ताकि वे ख़ुद फ़ैसला कर सकें।'],
        ['We say whether an income was declared by the borrower or checked by us.', 'हम बताते हैं कि आय उधारकर्ता ने बताई है या हमने जाँची है।'],
        ['Before each loan, the lender confirms that they understand there is no assured return and that they may lose the money.', 'हर लोन से पहले लेंडर पुष्टि करता है कि वह समझता है कि कोई आश्वस्त रिटर्न नहीं है और उसका पैसा डूब सकता है।'],
        ['We never choose loans for a lender or push them to lend. We do not sell other products alongside a loan.', 'हम लेंडर के लिए लोन कभी नहीं चुनते और उस पर उधार देने का दबाव नहीं डालते। हम लोन के साथ दूसरे उत्पाद नहीं बेचते।'],
      )),
    section('repayment', ['5. Repayments and difficulty', '5. भुगतान और मुश्किल'],
      ul(
        ['We remind borrowers 3 days before an EMI and on the due date.', 'हम EMI से 3 दिन पहले और देय तारीख़ पर उधारकर्ताओं को याद दिलाते हैं।'],
        ['If you are finding it hard to pay, tell us early. We listen before we take any step.', 'अगर चुकाना मुश्किल हो रहा है, तो हमें जल्दी बताएँ। कोई क़दम उठाने से पहले हम आपकी बात सुनते हैं।'],
        [`We tell lenders when a loan falls behind, and when it is more than ${NPA_DPD_THRESHOLD} days overdue.`, `जब लोन पीछे होता है, और जब वह ${NPA_DPD_THRESHOLD} दिनों से ज़्यादा बकाया हो जाता है, तो हम लेंडरों को बताते हैं।`],
        ['When a loan is fully repaid, the borrower gets a no-dues certificate.', 'जब लोन पूरा चुक जाता है, तो उधारकर्ता को नो-ड्यूज़ सर्टिफ़िकेट मिलता है।'],
      )),
    section('collection', ['6. How we collect overdue money', '6. बकाया पैसा कैसे वसूला जाता है'],
      ul(
        ['We contact borrowers only between 8 am and 7 pm India time, unless they ask for another time.', 'हम उधारकर्ताओं से केवल भारतीय समय के अनुसार सुबह 8 बजे से शाम 7 बजे के बीच संपर्क करते हैं, जब तक वे कोई और समय न चाहें।'],
        ['We never threaten, insult or shame anyone, and never use force.', 'हम कभी किसी को धमकाते, अपमानित या शर्मिंदा नहीं करते, और कभी बल का प्रयोग नहीं करते।'],
        ['We do not call a borrower’s family, friends, neighbours or employer about the loan.', 'हम लोन के बारे में उधारकर्ता के परिवार, दोस्तों, पड़ोसियों या नियोक्ता को फ़ोन नहीं करते।'],
        ['Anyone who contacts you says who they are and that they act for Bankscart. You may ask for proof.', 'आपसे संपर्क करने वाला हर व्यक्ति अपना परिचय देता है और बताता है कि वह Bankscart की ओर से है। आप सबूत माँग सकते हैं।'],
        ['No loan here has security, so nobody may take your belongings.', 'यहाँ किसी लोन पर ज़मानत नहीं है, इसलिए कोई आपका सामान नहीं ले सकता।'],
      )),
    section('privacy', ['7. Your information', '7. आपकी जानकारी'],
      p('We keep your information private and share it only as the Privacy notice says.', 'हम आपकी जानकारी निजी रखते हैं और उसे केवल गोपनीयता सूचना के अनुसार साझा करते हैं।')),
    section('complaints', ['8. If something goes wrong', '8. अगर कुछ ग़लत हो'],
      p(`Complain in your account or on the Contact and complaints page. We resolve complaints within ${days} days. If you are not satisfied you can go to the RBI; that page says how.`,
        `अपने खाते में या संपर्क और शिकायत पेज पर शिकायत करें। हम शिकायतें ${days} दिनों के भीतर सुलझाते हैं। संतुष्ट न होने पर आप RBI के पास जा सकते हैं; तरीक़ा उसी पेज पर है।`)),
    section('review', ['9. Keeping this code', '9. इस संहिता का पालन'],
      p('Our staff will be trained on this code. After registration, the Board will review regularly whether we follow it and how complaints are handled, and the approved code will be published here.',
        'हमारे स्टाफ़ को इस संहिता का प्रशिक्षण दिया जाएगा। रजिस्ट्रेशन के बाद बोर्ड नियमित रूप से देखेगा कि हम इसका पालन करते हैं या नहीं और शिकायतें कैसे सुलझाई जाती हैं, और मंज़ूर संहिता यहाँ छापी जाएगी।')),
  ],
};

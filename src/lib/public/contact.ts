// Phase 94: words for /contact. Only channels that exist are offered; the officer and address are shown as pending.
import { GrievanceRedressalService as G } from '@/lib/compliance/grievance';
import { LEGAL_PHRASES_HI } from '@/lib/i18n/phrases-hi';
import { p, section, ul, type Bi, type Section } from './content';

const days = G.STATUTORY_MAX_RESOLUTION_DAYS;
const hours = G.INTERNAL_POLICY_ACK_HOURS;

export const CONTACT_TITLE: Bi = { en: 'Contact and complaints', hi: 'संपर्क और शिकायत' };
export const CONTACT_INTRO: Bi = {
  en: 'Most questions are answered in the Help centre. If something has gone wrong, complain and we will look into it.',
  hi: 'ज़्यादातर सवालों के जवाब सहायता केंद्र में हैं। अगर कुछ ग़लत हुआ है, तो शिकायत करें और हम उसे देखेंगे।',
};
export const COMPLAINT_STEPS: Section[] = [
  section('how', ['How to complain', 'शिकायत कैसे करें'],
    ul(
      ['Sign in and open Help and complaints. Say what happened, when, and which loan it is about.', 'साइन इन करके सहायता और शिकायत खोलें। बताएँ कि क्या हुआ, कब हुआ और किस लोन के बारे में है।'],
      ['You get a reference number straight away. Keep it.', 'आपको तुरंत संदर्भ संख्या मिलती है। उसे सँभालकर रखें।'],
      [`We aim to reply that we have it within ${hours} hours, which is our own target.`, `हमारा लक्ष्य है कि ${hours} घंटों के भीतर बताएँ कि शिकायत मिल गई है। यह हमारा अपना लक्ष्य है।`],
      [`We resolve it within ${days} days, which is the RBI’s limit.`, `हम इसे ${days} दिनों के भीतर सुलझाते हैं, जो RBI की सीमा है।`],
    )),
];
/** The same sentence as the site footer, with its existing Hindi line. */
const ESCALATE = "If we haven't resolved your complaint within one month, or you're not satisfied, you can go to the Officer-in-Charge of the RBI Regional Office. If your complaint is eligible, you can also use the Reserve Bank – Integrated Ombudsman Scheme, 2026.";
export const ESCALATE_SECTION: Section = section('rbi', ['If we do not resolve it', 'अगर हम इसे न सुलझाएँ'], p(ESCALATE, LEGAL_PHRASES_HI[ESCALATE]));
export const FRAUD_SECTION: Section = section('fraud', ['Someone claiming to be Bankscart', 'कोई ख़ुद को Bankscart बताए'],
  p('We never ask for a password, a sign-in code, an advance fee or cash, and we do not take payments outside your account. If someone does, stop, and report it to us. For money already lost, call the national cybercrime helpline 1930 or use cybercrime.gov.in.',
    'हम कभी पासवर्ड, साइन-इन कोड, अग्रिम शुल्क या नक़द नहीं माँगते, और आपके खाते के बाहर भुगतान नहीं लेते। अगर कोई माँगे, तो रुकें और हमें बताएँ। अगर पैसा जा चुका है, तो राष्ट्रीय साइबर अपराध हेल्पलाइन 1930 पर फ़ोन करें या cybercrime.gov.in का उपयोग करें।'));

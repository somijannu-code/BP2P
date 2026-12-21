// Phase 75: language for server components (reads the bkc_lang cookie). Never throws.
import { cookies } from 'next/headers';
import { DEFAULT_LANG, LANG_COOKIE, normaliseLang, type Lang } from './index';

export async function getRequestLang(): Promise<Lang> {
  try {
    const c = await cookies();
    return normaliseLang(c.get(LANG_COOKIE)?.value);
  } catch {
    return DEFAULT_LANG;
  }
}

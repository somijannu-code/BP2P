// Phase 79: plain answers for KYC upload refusals instead of a generic 500.
// The vault throws Errors whose messages start with a known prefix; these are the customer's
// problem to fix (wrong file, too big, infected) or a temporary/server-side condition.
import { NextResponse } from 'next/server';
import { SecretNotConfiguredError } from '@/lib/security/vault-keys';

const RULES: Array<{ test: RegExp; code: string; status: number; message: string }> = [
  { test: /^MALWARE_DETECTED/, code: 'MALWARE_DETECTED', status: 422, message: 'The file failed a malware check and was not accepted. Please upload a clean copy.' },
  { test: /^MALWARE_SCAN_UNAVAILABLE/, code: 'MALWARE_SCAN_UNAVAILABLE', status: 503, message: 'The malware check could not run. Please try again in a few minutes.' },
  { test: /^MIME Spoofing Detected/, code: 'FILE_TYPE_MISMATCH', status: 422, message: 'The file does not match its type. Upload a real PDF, JPEG or PNG file.' },
  { test: /^Malicious File Content/, code: 'FILE_CONTENT_REJECTED', status: 422, message: 'The file contains content that is not allowed. Upload a PDF, JPEG or PNG scan.' },
  { test: /^File Size Error/, code: 'FILE_TOO_LARGE', status: 413, message: 'The file is larger than 10 MB. Upload a smaller copy.' },
  { test: /^(Filename Error|Path Traversal Rejected)/, code: 'INVALID_FILE_NAME', status: 422, message: 'The file name is not allowed. Rename the file and try again.' },
  { test: /^AADHAAR_STORAGE_PROHIBITED/, code: 'AADHAAR_NUMBER_IN_FILE_NAME', status: 422, message: 'The file name contains a full Aadhaar number. Rename the file and try again.' },
];

/** Returns a response for a known upload refusal, or null so the caller's usual handler runs. */
export function uploadErrorResponse(err: unknown): NextResponse | null {
  if (err instanceof SecretNotConfiguredError) {
    return NextResponse.json({ success: false, code: 'DOCUMENT_VAULT_NOT_CONFIGURED', error: 'Document storage is not set up on this server yet.' }, { status: 503 });
  }
  const msg = err instanceof Error ? err.message : '';
  const rule = RULES.find((r) => r.test.test(msg));
  return rule ? NextResponse.json({ success: false, code: rule.code, error: rule.message }, { status: rule.status }) : null;
}

/** SQL expression for "are the file bytes kept?", safe before migration 066 adds the column. */
export const HAS_STORED_FILE_SQL = `COALESCE((to_jsonb(kd) ->> 'has_stored_file')::boolean, FALSE) AS has_stored_file`;

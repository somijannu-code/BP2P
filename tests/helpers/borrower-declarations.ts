// Test helper: the borrower's explicit acceptance of every loan-request declaration (F65-24).
import { BORROWER_DECLARATION_CODES, BORROWER_DECLARATIONS_VERSION } from '../../src/lib/loan-request/declarations';

export function acceptedDeclarations(): { declarations: Record<string, boolean>; declarationsVersion: string } {
  return { declarations: Object.fromEntries(BORROWER_DECLARATION_CODES.map((c) => [c, true])), declarationsVersion: BORROWER_DECLARATIONS_VERSION };
}

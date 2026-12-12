// Phase 70: reviewers write their own reason. Routes never substitute a canned note when one is missing.
import { NextResponse } from 'next/server';

export const MIN_REVIEW_NOTE_LENGTH = 10;

/** Trimmed note text ('' when missing or not a string). */
export function reviewNoteText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 400 response when the note is shorter than the minimum; null when it is acceptable. */
export function missingReviewNoteResponse(
  note: string,
  what = 'the reason for your decision'
): NextResponse | null {
  if (note.length >= MIN_REVIEW_NOTE_LENGTH) return null;
  return NextResponse.json(
    {
      success: false,
      code: 'VALIDATION_ERROR',
      error: `VALIDATION_ERROR: Write ${what} in your own words (at least ${MIN_REVIEW_NOTE_LENGTH} characters).`,
    },
    { status: 400 }
  );
}

'use client';
// Phase 66: every screen gets its own browser-tab title ("My loans · Bankscart").
import { useEffect } from 'react';

export function usePageTitle(title?: string | null) {
  useEffect(() => {
    if (title) document.title = `${title} · Bankscart`;
  }, [title]);
}

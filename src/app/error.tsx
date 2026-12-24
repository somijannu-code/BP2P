'use client';
// Phase 94: shown when a page here fails to load.
import { RouteError } from '@/components/public/RouteError';

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <RouteError error={error} retry={retry} homeHref="/" homeLabel="Go to the home page" />;
}

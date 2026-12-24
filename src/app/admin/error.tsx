'use client';
// Phase 94: shown when a page here fails to load; the menu around it stays usable.
import { RouteError } from '@/components/public/RouteError';

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <RouteError error={error} retry={retry} homeHref="/admin" homeLabel="Go to the staff home page" inPortal english />;
}

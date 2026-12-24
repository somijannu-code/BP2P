import { SkeletonCard, SkeletonList } from '@/components/ui/Skeleton';

// Phase 94: these figures are added up on the server, which can take a moment.
export default function Loading() {
  return (
    <main className="mx-auto max-w-5xl space-y-8 px-4 py-10 sm:px-6" aria-busy="true">
      <h1 className="text-3xl font-semibold text-ink dark:text-white">Portfolio performance</h1>
      <p role="status" className="text-ink-soft dark:text-slate-300">Adding up the latest figures…</p>
      <SkeletonCard />
      <SkeletonList rows={4} />
    </main>
  );
}

export default function Loading() {
  return (
    <div className="mx-auto max-w-[1500px] animate-pulse space-y-3" aria-busy="true" aria-label="Loading">
      <div className="h-7 w-48 rounded bg-muted" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-24 rounded-lg border bg-surface" />
        ))}
      </div>
      <div className="h-72 rounded-lg border bg-surface" />
    </div>
  );
}

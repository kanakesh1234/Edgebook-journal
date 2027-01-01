export default function WorkspaceLoading() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading workspace">
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2.5">
          <div className="h-7 w-48 rounded-lg bg-line/60" />
          <div className="h-4 w-36 rounded-md bg-line/40" />
        </div>
        <div className="h-10 w-28 rounded-full bg-line/50" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-28 rounded-2xl border border-line/60 bg-surface/60 p-4">
            <div className="h-3 w-20 rounded bg-line/50" />
            <div className="mt-4 h-7 w-28 rounded bg-line/60" />
          </div>
        ))}
      </div>
      <div className="h-72 rounded-2xl border border-line/60 bg-surface/60" />
    </div>
  );
}

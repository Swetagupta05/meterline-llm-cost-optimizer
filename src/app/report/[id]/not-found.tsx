import Link from "next/link";

export default function ReportNotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-6 py-16 text-slate-100">
      <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">
        404 — Report Not Found
      </p>
      <h1 className="mt-2 text-2xl font-bold text-white">
        This optimization report could not be found.
      </h1>
      <p className="mt-3 text-sm text-slate-300">
        The report link may be invalid, malformed, or not saved yet. Public
        reports use unguessable UUID v4 links.
      </p>
      <div className="mt-6">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
        >
          Analyze your own stack
        </Link>
      </div>
    </main>
  );
}

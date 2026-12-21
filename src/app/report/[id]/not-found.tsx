import Link from "next/link";

export default function ReportNotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center bg-[#09090b] px-6 py-16 text-zinc-100">
      <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">
        404 — Report Not Found
      </p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-50">
        This optimization report could not be found.
      </h1>
      <p className="mt-3 text-sm text-zinc-400">
        The report link may be invalid, malformed, or not saved yet.
      </p>
      <div className="mt-6">
        <Link
          href="/"
          className="inline-flex min-h-[42px] items-center rounded-lg bg-blue-500 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-400"
        >
          Analyze your own stack
        </Link>
      </div>
    </main>
  );
}

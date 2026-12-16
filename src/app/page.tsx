export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
      <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
        Stage 01 — Data Foundation
      </p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight text-white">
        Meterline — LLM Cost Optimizer
      </h1>
      <p className="mt-4 text-base leading-relaxed text-slate-300">
        Foundation build in progress. Stage 01 establishes the normalized model
        catalogue, pricing provenance, OpenRouter discovery importer, and
        validation tests before any cost engine or dashboard UI is built.
      </p>
    </main>
  );
}

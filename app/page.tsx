// This is your home page. Replace everything below with your own product.
// Ask your agent: "Read docs/spec.md and replace the home page with the first screen of my MVP."

const steps = [
  "Write your spec in docs/spec.md",
  "Turn it into 5–8 GitHub issues",
  "Build one issue at a time",
  "Review, merge, and it goes live",
];

export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center bg-zinc-50 px-6 py-24">
      <div className="w-full max-w-2xl">
        <p className="text-sm font-semibold uppercase tracking-widest text-violet-700">
          Agentic Engineering Day
        </p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight text-zinc-900">
          Your product starts here.
        </h1>
        <p className="mt-4 text-lg leading-8 text-zinc-600">
          If you can see this page online, your setup works. Now replace it
          with your own MVP.
        </p>
        <ol className="mt-10 space-y-3">
          {steps.map((step, i) => (
            <li
              key={step}
              className="flex items-center gap-4 rounded-lg border border-zinc-200 bg-white px-5 py-4"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-violet-700 text-sm font-bold text-white">
                {i + 1}
              </span>
              <span className="text-zinc-800">{step}</span>
            </li>
          ))}
        </ol>
      </div>
    </main>
  );
}

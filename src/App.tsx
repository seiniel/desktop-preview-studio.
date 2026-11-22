export default function App() {
  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
      <section className="max-w-lg w-full border border-zinc-800 bg-zinc-900/70 rounded-xl p-8 space-y-4">
        <p className="text-xs uppercase tracking-widest text-zinc-400">
          Imported Repository
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-white">
          desktop-preview-studio.
        </h1>
        <p className="text-sm leading-relaxed text-zinc-300">
          The imported GitHub repository <code className="text-zinc-100">seiniel/desktop-preview-studio.</code> contained only <code className="text-zinc-100">README.md</code>, so a minimal Vite + React + TypeScript entry point was created to boot the dev server.
        </p>
        <p className="text-sm leading-relaxed text-zinc-400">
          Describe the features you would like to build next, or push your repository source files and re-import.
        </p>
      </section>
    </main>
  );
}

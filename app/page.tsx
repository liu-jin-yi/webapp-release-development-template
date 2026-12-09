export default function Home() {
  return <main className="flex min-h-screen items-center justify-center bg-stone-50 px-8 text-stone-800">
    <section className="w-full max-w-3xl border-y border-stone-300 py-16">
      <p className="text-xs uppercase tracking-[0.3em] text-emerald-800">A new beginning / 01</p>
      <h1 className="my-8 font-serif text-6xl leading-tight">Hello, app.</h1>
      <p className="max-w-lg text-lg leading-8 text-stone-500">这是你的应用起点。告诉 Agent 你的想法，下一次发布后，在这里看到它。</p>
      <a className="mt-10 inline-flex border-b border-emerald-800 pb-2 text-sm text-emerald-800" href="/api/hello">查看应用 API →</a>
    </section>
  </main>;
}

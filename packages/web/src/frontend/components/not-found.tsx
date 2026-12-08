export function NotFound() {
  return <div className="flex min-h-screen items-center justify-center p-8 text-center">
    <div>
      <p className="font-display text-3xl">Page not found</p>
      <a href="/" className="mt-3 inline-block text-sm font-semibold text-[var(--hk-blue)]">Go home</a>
    </div>
  </div>;
}

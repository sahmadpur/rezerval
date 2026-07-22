/*
 * Authenticated product chrome: no public header/footer — sections wire the
 * AppShell (sidebar + topbar) with their own nav (business vs admin).
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <main className="flex min-h-0 flex-1 flex-col">{children}</main>;
}

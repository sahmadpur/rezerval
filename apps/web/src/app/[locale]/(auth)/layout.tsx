/*
 * Auth chrome: no public header/footer — pages render inside the split
 * AuthShell (brand panel + centered form).
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <main className="flex flex-1 flex-col">{children}</main>;
}

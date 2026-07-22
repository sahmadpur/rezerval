import { Footer } from "@/components/footer";
import { Header } from "@/components/header";

/*
 * Public site chrome: marketing header + footer around the directory,
 * business profiles, booking, customer account, and business registration.
 */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header />
      <main className="flex flex-1 flex-col">{children}</main>
      <Footer />
    </>
  );
}

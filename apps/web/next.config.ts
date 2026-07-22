import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // Produces a self-contained `.next/standalone` server (with only the
  // production deps it actually traces) so the Docker runtime image doesn't
  // need `node_modules` copied in at all -- see `apps/web/Dockerfile`.
  output: "standalone",
};

export default withNextIntl(nextConfig);

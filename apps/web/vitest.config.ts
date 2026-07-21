import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      // next-intl's client navigation build imports the bare specifier
      // "next/navigation", which Vite's ESM resolver can't extension-guess
      // (unlike Node's CJS resolver). Point it at the real file explicitly.
      { find: /^next\/navigation$/, replacement: "next/navigation.js" },
      { find: "@", replacement: path.resolve(__dirname, "./src") },
    ],
  },
  ssr: {
    // Without this, Vitest externalizes next-intl and lets Node's native
    // ESM resolver load it directly, which bypasses the alias above.
    noExternal: ["next-intl"],
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./vitest.setup.ts"],
    css: false,
  },
});

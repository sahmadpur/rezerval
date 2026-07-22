import { BRAND_NAME } from "@rezerval/shared";

import { cn } from "@/lib/utils";

/*
 * Caspian wordmark: display face at 700 with a small cobalt tick sitting
 * over the "Al" — the brand's one-slot signal, replacing the brass underline.
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-heading font-bold tracking-tight", className)}>
      {BRAND_NAME.slice(0, -2)}
      <span className="relative">
        {BRAND_NAME.slice(-2)}
        <span
          className="absolute -top-[0.18em] left-1/2 h-[0.14em] w-[0.66em] -translate-x-1/2 rounded-full bg-primary"
          aria-hidden
        />
      </span>
    </span>
  );
}

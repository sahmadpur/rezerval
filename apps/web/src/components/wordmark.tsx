import { BRAND_NAME } from "@rezerval/shared";

import { cn } from "@/lib/utils";

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-heading font-semibold tracking-tight", className)}>
      {BRAND_NAME.slice(0, -2)}
      <span className="border-b-2 border-brass">{BRAND_NAME.slice(-2)}</span>
    </span>
  );
}

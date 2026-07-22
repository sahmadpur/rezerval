import { cn } from "@/lib/utils";

/*
 * Shared page rhythm: wide surfaces (dashboard-style pages) pass
 * width="wide" (1200px), the directory/default surfaces use "default",
 * and focused flows (forms, wizards) pass width="narrow".
 */
export function PageShell({
  width = "default",
  className,
  children,
}: {
  width?: "default" | "narrow" | "wide";
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "mx-auto w-full px-4 py-8",
        width === "narrow" && "max-w-2xl",
        width === "default" && "max-w-5xl",
        width === "wide" && "max-w-[1200px] lg:px-6",
        className,
      )}
    >
      {children}
    </div>
  );
}

/*
 * Caspian page title: display-face heading block, optional subtitle and
 * right-aligned action. The heading element/text stays caller-provided
 * (e2e selects on it).
 */
export function PageTitle({
  title,
  subtitle,
  action,
  className,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-8 flex flex-wrap items-start justify-between gap-4", className)}>
      <div className="space-y-1.5">
        <div className="font-heading tracking-tight">{title}</div>
        {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

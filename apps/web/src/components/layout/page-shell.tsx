import { cn } from "@/lib/utils";

/*
 * Shared page rhythm: wide surfaces (directory, dashboard, admin) use the
 * default width; focused flows (forms, wizards) pass width="narrow".
 */
export function PageShell({
  width = "default",
  className,
  children,
}: {
  width?: "default" | "narrow";
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "mx-auto w-full px-4 py-8",
        width === "narrow" ? "max-w-2xl" : "max-w-5xl",
        className,
      )}
    >
      {children}
    </div>
  );
}

/*
 * Editorial page title: Literata display with a short garnet keyline.
 * The heading element/text stays caller-provided (e2e selects on it).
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
    <div className={cn("mb-8", className)}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          {title}
          {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <div className="mt-4 h-px w-12 bg-primary" aria-hidden />
    </div>
  );
}

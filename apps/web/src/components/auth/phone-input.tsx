"use client";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface PhoneInputProps
  extends Omit<React.ComponentProps<"input">, "value" | "onChange" | "type"> {
  /** Full E.164-ish value, e.g. "+994501234567". */
  value: string;
  /** Called with the full "+994XXXXXXXXX" value as the user types. */
  onValueChange: (value: string) => void;
}

const PREFIX = "+994";

/**
 * Phone number field with a fixed "+994" prefix shown to the user. The
 * underlying form value is always the full "+994" + 9 digits string so it
 * validates directly against `phoneAzSchema` from `@rezerval/shared`.
 */
export function PhoneInput({
  value,
  onValueChange,
  className,
  id,
  ...props
}: PhoneInputProps) {
  const digits = value.startsWith(PREFIX) ? value.slice(PREFIX.length) : value;

  return (
    <div
      className={cn(
        "flex items-center rounded-lg border border-input bg-transparent shadow-xs focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50",
        className,
      )}
    >
      <span className="pl-2.5 pr-1 text-base text-muted-foreground select-none md:text-sm">
        {PREFIX}
      </span>
      <Input
        id={id}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        className="border-0 shadow-none focus-visible:ring-0"
        value={digits}
        maxLength={9}
        onChange={(event) => {
          const nextDigits = event.target.value.replace(/\D/g, "").slice(0, 9);
          onValueChange(`${PREFIX}${nextDigits}`);
        }}
        {...props}
      />
    </div>
  );
}

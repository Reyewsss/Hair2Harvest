import type { ClipboardEvent, KeyboardEvent } from "react";

/** A PH mobile number is 10 digits after +63, and always starts with 9 (e.g. 917 123 4567). */
export const PH_MOBILE = /^9\d{9}$/;
export const PHONE_ERROR = "Enter a 10-digit mobile number starting with 9 (e.g. 917 123 4567).";

/** "+639171234567" / "09171234567" / "9171234567" -> "9171234567" (the part after +63). */
export function phoneLocalPart(phone: string | undefined): string {
  let digits = (phone ?? "").replace(/\D/g, "");
  if (digits.startsWith("63")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = digits.slice(1);
  return digits.slice(0, 10);
}

/** The value to send to the server: "+63" + 10 digits, or "" when empty. */
export const toFullPhone = (local: string) => (local ? `+63${local}` : "");

// Only digits, at most 10, and the first one must be 9.
const clean = (value: string) => {
  const digits = value.replace(/\D/g, "").slice(0, 10);
  return digits && digits[0] !== "9" ? "" : digits;
};

export function PhoneInput({
  value,
  onChange,
  invalid = false,
}: {
  value: string;
  onChange: (local: string) => void;
  invalid?: boolean;
}) {
  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    onChange(clean(phoneLocalPart(e.clipboardData.getData("text"))));
  };
  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Block any first character other than 9 (mobile keyboards can bypass onChange).
    if (
      e.key.length === 1 &&
      /\d/.test(e.key) &&
      e.key !== "9" &&
      value.length === 0
    ) {
      e.preventDefault();
    }
  };

  return (
    <div
      className={`flex h-10 w-full items-center rounded-lg bg-secondary text-sm focus-within:ring-2 focus-within:ring-primary/30 ${
        invalid ? "ring-2 ring-destructive/50" : ""
      }`}
    >
      <span className="shrink-0 select-none border-r border-border/60 pl-3 pr-2 font-medium tabular-nums text-muted-foreground">
        +63
      </span>
      <input
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        className="h-full w-full bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground"
        value={value}
        onChange={(e) => onChange(clean(e.target.value))}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        placeholder="917 123 4567"
        maxLength={10}
        aria-invalid={invalid}
        aria-label="Mobile number"
      />
    </div>
  );
}

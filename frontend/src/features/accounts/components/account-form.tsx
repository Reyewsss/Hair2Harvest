import { useState, type FormEvent, type ReactNode } from "react";
import { Check, Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/shared/ui/button";
import { errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useAuth } from "@/features/auth/context/auth-context";
import { ROLE_LABELS, type Role } from "@/features/auth/permissions";
import { usePasswordRules } from "@/features/auth/password-rules";
import { accountsApi, type Account } from "../accounts-api";
import { IdUpload } from "./id-upload";
import { PH_MOBILE, PHONE_ERROR, PhoneInput, toFullPhone } from "./phone-input";

const fieldClass =
  "h-10 w-full rounded-lg border-none bg-secondary px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/30 aria-invalid:ring-2 aria-invalid:ring-destructive/50";
const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Field = "firstName" | "lastName" | "email" | "phone" | "password" | "confirm";
type Errors = Partial<Record<Field, string>>;

/** The message shown right under an input. */
function FieldError({ children }: { children?: ReactNode }) {
  return children ? (
    <span role="alert" className="text-xs font-normal text-destructive">
      {children}
    </span>
  ) : null;
}

// Sends a server error to the field it is about (anything else stays a banner at the top).
function fieldForServerError(message: string): Field | null {
  const m = message.toLowerCase();
  if (m.includes("first name")) return "firstName";
  if (m.includes("last name")) return "lastName";
  if (m.includes("email")) return "email";
  if (m.includes("mobile") || m.includes("phone")) return "phone";
  if (m.includes("password")) return "password";
  return null;
}

export function AccountForm({
  onCreated,
  onCancel,
}: {
  onCreated: (account: Account) => void;
  onCancel: () => void;
}) {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [idFile, setIdFile] = useState<File | null>(null);
  const { user: me } = useAuth();
  const [role, setRole] = useState<Role>("staff");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState(""); // errors that belong to no single field
  const [busy, setBusy] = useState(false);
  const rules = usePasswordRules();

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  // Typing in a field clears that field's error.
  const edit = (field: Field, set: (value: string) => void) => (value: string) => {
    set(value);
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const showErrors = (next: Errors) => {
    setErrors(next);
    // Put the cursor in the first field that has a problem.
    setTimeout(() => document.querySelector<HTMLElement>('form [aria-invalid="true"]')?.focus(), 0);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError("");

    const next: Errors = {};
    if (!firstName.trim()) next.firstName = "Enter a first name.";
    if (!lastName.trim()) next.lastName = "Enter a last name.";
    if (!email.trim()) next.email = "Enter an email address.";
    else if (!EMAIL_FORMAT.test(email.trim())) next.email = "Enter a valid email address.";
    if (phone && !PH_MOBILE.test(phone)) next.phone = PHONE_ERROR;
    if (!rules.every((rule) => rule.test(password))) {
      next.password = "This password doesn't meet the requirements below.";
    }
    if (!confirm) next.confirm = "Confirm the password.";
    else if (password !== confirm) next.confirm = "The passwords don't match.";
    if (Object.keys(next).length) return showErrors(next);

    setErrors({});
    setBusy(true);
    try {
      let account = await accountsApi.create({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        phone: toFullPhone(phone) || undefined,
        role,
        password,
      });
      // The ID is optional. If it fails the account still exists, so say so and carry on.
      if (idFile) {
        try {
          account = await accountsApi.uploadId(account.id, idFile);
        } catch (err) {
          toast.error(`Account created, but the ID upload failed: ${errorMessage(err)}`);
        }
      }
      onCreated(account);
    } catch (err) {
      const message = errorMessage(err);
      const field = fieldForServerError(message);
      if (field) showErrors({ [field]: message });
      else setFormError(message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
        {formError ? (
          <p
            role="alert"
            className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {formError}
          </p>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            First name
            <input
              autoFocus
              className={fieldClass}
              aria-invalid={Boolean(errors.firstName)}
              placeholder="e.g. Juan"
              value={firstName}
              onChange={(e) => edit("firstName", setFirstName)(e.target.value)}
            />
            <FieldError>{errors.firstName}</FieldError>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Last name
            <input
              className={fieldClass}
              aria-invalid={Boolean(errors.lastName)}
              placeholder="e.g. Dela Cruz"
              value={lastName}
              onChange={(e) => edit("lastName", setLastName)(e.target.value)}
            />
            <FieldError>{errors.lastName}</FieldError>
          </label>
        </div>

        <div className="flex flex-col gap-1.5 text-sm font-medium">
          Mobile number (optional)
          <PhoneInput
            value={phone}
            onChange={edit("phone", setPhone)}
            invalid={Boolean(errors.phone)}
          />
          {errors.phone ? (
            <FieldError>{errors.phone}</FieldError>
          ) : (
            <span className="text-xs font-normal text-muted-foreground">
              10 digits starting with 9. Used to text this person their pickup assignments.
            </span>
          )}
        </div>

        <div className="flex flex-col gap-1.5 text-sm font-medium">
          ID document (optional)
          <IdUpload file={idFile} onChange={setIdFile} />
        </div>

        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Email
          <input
            type="email"
            className={fieldClass}
            aria-invalid={Boolean(errors.email)}
            placeholder="e.g. name@example.com"
            value={email}
            onChange={(e) => edit("email", setEmail)(e.target.value)}
          />
          <FieldError>{errors.email}</FieldError>
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Role
          <select
            className={fieldClass}
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
          >
            {(Object.keys(ROLE_LABELS) as Role[])
              .filter((r) => r !== "superadmin" || me?.role === "superadmin")
              .map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
          <span className="text-xs font-normal text-muted-foreground">
            {role === "staff"
              ? "Signs in with email and password."
              : "Signs in with email, password and an emailed code."}
          </span>
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Temporary password
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              className={`${fieldClass} pr-10`}
              aria-invalid={Boolean(errors.password)}
              placeholder="Enter a temporary password"
              value={password}
              onChange={(e) => edit("password", setPassword)(e.target.value)}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? (
                <EyeOff className="size-4" />
              ) : (
                <Eye className="size-4" />
              )}
            </button>
          </div>
          <FieldError>{errors.password}</FieldError>
        </label>
        {/* Ticks off as the password is typed. */}
        <ul aria-label="Password requirements" className="!mt-2 space-y-1 text-xs">
          {rules.map((rule) => {
            const ok = rule.test(password);
            return (
              <li key={rule.label} className={cn("flex items-center gap-1.5", ok ? "text-success" : "text-muted-foreground")}>
                <Check aria-hidden className={cn("size-3.5", ok ? "opacity-100" : "opacity-30")} />
                {rule.label}
              </li>
            );
          })}
        </ul>

        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Confirm password
          <div className="relative">
            <input
              type={showConfirm ? "text" : "password"}
              autoComplete="new-password"
              className={`${fieldClass} pr-10`}
              aria-invalid={Boolean(errors.confirm)}
              placeholder="Re-enter the password"
              value={confirm}
              onChange={(e) => edit("confirm", setConfirm)(e.target.value)}
            />
            <button
              type="button"
              onClick={() => setShowConfirm((prev) => !prev)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
              aria-label={showConfirm ? "Hide password" : "Show password"}
            >
              {showConfirm ? (
                <EyeOff className="size-4" />
              ) : (
                <Eye className="size-4" />
              )}
            </button>
          </div>
          <FieldError>{errors.confirm}</FieldError>
        </label>
        <p className="text-xs text-muted-foreground">
          Share the password with them privately. They will be asked to choose
          their own the first time they sign in.
        </p>
      </div>
      <footer className="flex justify-end gap-2 border-t px-5 py-4">
        <Button
          type="button"
          variant="outline"
          className="h-10"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button type="submit" className="h-10" disabled={busy}>
          {busy ? "Creating..." : "Create account"}
        </Button>
      </footer>
    </form>
  );
}

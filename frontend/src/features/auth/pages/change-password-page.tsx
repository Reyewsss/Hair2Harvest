// features/auth/pages/change-password-page.tsx
// Shown right after sign-in to anyone whose password was set by an administrator.
// The server refuses everything else until this is done (see verifyToken.js), so this page can't be skipped.
import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router";
import { Check, Eye, EyeOff } from "lucide-react";
import Logo from "../../../assets/hair2harvest-logo.svg";
import { toast } from "sonner";
import { errorMessage } from "@/lib/api";
import { authApi } from "../auth-api";
import { useAuth } from "../context/auth-context";
import { usePasswordRules } from "../password-rules";

const inputClass =
  "w-full pl-4 pr-11 py-[11px] text-[13px] text-[#41431B] bg-white border-2 border-[#E3DBBB] rounded-lg outline-none transition-all duration-300 focus:border-[#AEB784] focus:ring-1 focus:ring-[#AEB784] placeholder:text-gray-400 placeholder:font-light";

function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  autoFocus,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  autoFocus?: boolean;
}) {
  // Each field has its own eye, so one can be checked without exposing the others.
  const [show, setShow] = useState(false);
  return (
    <div className="mb-4">
      <label htmlFor={id} className="block mb-2 text-[13px] font-medium text-[#41431B]">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={show ? "text" : "password"}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
          className={inputClass}
        />
        <button
          type="button"
          onClick={() => setShow((prev) => !prev)}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-[#41431B] transition-colors"
          aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        >
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    </div>
  );
}

const ChangePasswordPage = () => {
  const navigate = useNavigate();
  const { user, updateUser, logout } = useAuth();
  const rules = usePasswordRules();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!rules.every((rule) => rule.test(next))) return setError("Your new password doesn't meet the requirements below.");
    if (next !== confirm) return setError("The new passwords don't match.");

    setError("");
    setBusy(true);
    try {
      await authApi.changePassword(current, next);
      const me = await authApi.me(); // the flag is cleared on the server; pick up the new state
      updateUser(me.user);
      toast.success("Password changed. Welcome!");
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center bg-white overflow-hidden font-poppins">
      <div className="relative z-10 w-full max-w-[405px] bg-white p-9 rounded-2xl mx-5">
        <div className="text-center mb-7 flex flex-col items-center">
          <img src={Logo} alt="Hair2Harvest logo" className="w-[80px] h-[80px] object-contain mb-3" />
          <h1 className="text-xl font-semibold text-[#41431B]">Choose your own password</h1>
          <p className="text-[13px] text-gray-500 mt-2">
            {user ? `Welcome, ${user.firstName ?? user.name}. ` : ""}
            An administrator set your first password. Choose a new one that only you know before you continue.
          </p>
        </div>

        <form onSubmit={handleSubmit}>
          <PasswordField id="current" label="Temporary password" value={current} onChange={(v) => { setCurrent(v); setError(""); }} autoComplete="current-password" autoFocus />
          <PasswordField id="new" label="New password" value={next} onChange={(v) => { setNext(v); setError(""); }} autoComplete="new-password" />
          <PasswordField id="confirm" label="Confirm new password" value={confirm} onChange={(v) => { setConfirm(v); setError(""); }} autoComplete="new-password" />

          <ul aria-label="Password requirements" className="mb-5 space-y-1 text-[12px]">
            {rules.map((rule) => {
              const ok = rule.test(next);
              return (
                <li key={rule.label} className={`flex items-center gap-1.5 ${ok ? "text-green-700" : "text-gray-500"}`}>
                  <Check aria-hidden className={`size-3.5 ${ok ? "opacity-100" : "opacity-30"}`} />
                  {rule.label}
                </li>
              );
            })}
          </ul>

          {error && (
            <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg">
              <p className="text-[12px] text-red-600 text-center">{error}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={busy || !current || !next || !confirm}
            className="w-full py-[13px] text-[15px] font-semibold text-[#F8F3E1] bg-[#41431B] rounded-lg transition-all duration-300 hover:bg-[#2a2b12] hover:shadow-lg active:scale-[0.98] disabled:opacity-70"
          >
            {busy ? "Saving..." : "Save and continue"}
          </button>

          <button
            type="button"
            onClick={() => void logout()}
            className="block w-full text-center mt-4 text-[13px] font-medium text-[#AEB784] transition-colors duration-300 hover:text-[#41431B]"
          >
            Sign out
          </button>
        </form>
      </div>
    </div>
  );
};

export default ChangePasswordPage;

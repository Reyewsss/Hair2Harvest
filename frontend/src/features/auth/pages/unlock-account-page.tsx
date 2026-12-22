import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import Logo from "../../../assets/hair2harvest-logo.svg";
import { errorMessage } from "@/lib/api";
import { authApi } from "../auth-api";
import type { AuthenticatorSetup } from "../auth-api";
import { useAuth } from "../context/auth-context";
import AuthenticatorSetupQr from "../components/authenticator-setup-qr";

type LocationState = { email?: string } | null;

export default function UnlockAccountPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as LocationState;
  const { unlockAccount, completeAuthenticatorSetup } = useAuth();
  const [email, setEmail] = useState(state?.email ?? "");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<AuthenticatorSetup | null>(null);
  const [sendingSetupCode, setSendingSetupCode] = useState(false);
  const [setupCodeSent, setSetupCodeSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (setup) {
        await completeAuthenticatorSetup(setup.challengeToken, code);
        navigate("/dashboard", { replace: true });
      } else {
        const result = await unlockAccount(email.trim(), password, code);
        if (result?.authenticatorSetupRequired) {
          setSetup(result);
          setCode("");
        } else {
          navigate("/dashboard", { replace: true });
        }
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const requestSetupCode = async () => {
    setError("");
    setSendingSetupCode(true);
    try {
      await authApi.requestAuthenticatorUnlockCode(email.trim(), password);
      setSetupCodeSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSendingSetupCode(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-white font-poppins">
      <div className="relative z-10 mx-5 w-full max-w-[405px] rounded-2xl bg-white p-9">
        <div className="mb-7 flex flex-col items-center text-center">
          <img
            src={Logo}
            alt="Company Logo"
            className="mb-3 size-20 object-contain"
          />
          <h1 className="text-xl font-semibold text-[#41431B]">
            {setup ? "Finish authenticator setup" : "Unlock your account"}
          </h1>
          <p className="mt-2 text-[13px] text-gray-500">
            {setup
              ? "Add Hair2Harvest to an authenticator app and enter its current code to unlock."
              : "Verify your password and authenticator app code to unlock this account."}
          </p>
        </div>

        <form onSubmit={submit} className="space-y-4">
          {!setup ? <label className="block text-[13px] font-medium text-[#41431B]">
            Email address
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-2 w-full rounded-lg border-2 border-[#E3DBBB] px-4 py-[11px] text-[13px] outline-none focus:border-[#AEB784] focus:ring-1 focus:ring-[#AEB784]"
            />
          </label> : null}
          {!setup ? <label className="block text-[13px] font-medium text-[#41431B]">
            Password
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-2 w-full rounded-lg border-2 border-[#E3DBBB] px-4 py-[11px] text-[13px] outline-none focus:border-[#AEB784] focus:ring-1 focus:ring-[#AEB784]"
            />
          </label> : null}
          {setup ? (
            <AuthenticatorSetupQr setup={setup} />
          ) : null}
          <label className="block text-[13px] font-medium text-[#41431B]">
            {setup
              ? "New authenticator app code"
              : setupCodeSent
                ? "Email verification code (one-time setup)"
                : "Authenticator app code"}
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              maxLength={6}
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, ""))
              }
              placeholder="000000"
              className="mt-2 w-full rounded-lg border-2 border-[#E3DBBB] px-4 py-[11px] text-center text-lg tracking-[0.5em] outline-none focus:border-[#AEB784] focus:ring-1 focus:ring-[#AEB784]"
            />
          </label>
          {error ? (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-center text-[12px] text-red-600">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={busy || code.length !== 6}
            className="w-full rounded-lg bg-[#41431B] py-[13px] text-[15px] font-semibold text-[#F8F3E1] transition-colors hover:bg-[#2a2b12] disabled:opacity-70"
          >
            {busy
              ? "Verifying..."
              : setup
                ? "Unlock and sign in"
                : setupCodeSent
                  ? "Verify email and set up authenticator"
                  : "Unlock and sign in"}
          </button>
          {!setup ? (
            <button
              type="button"
              onClick={() => void requestSetupCode()}
              disabled={
                sendingSetupCode || !email.trim() || !password || setupCodeSent
              }
              className="w-full text-center text-[12px] font-medium text-[#AEB784] hover:text-[#41431B] disabled:opacity-60"
            >
              {sendingSetupCode
                ? "Requesting setup code..."
                : setupCodeSent
                  ? "Setup code sent if needed"
                  : "First-time setup: request an email code"}
            </button>
          ) : null}
          <div className="flex items-center justify-between text-[13px]">
            <Link
              to="/forgot-password"
              className="font-medium text-[#AEB784] hover:text-[#41431B]"
            >
              Reset password
            </Link>
            <Link
              to="/login"
              className="font-medium text-[#AEB784] hover:text-[#41431B]"
            >
              Back to sign in
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}

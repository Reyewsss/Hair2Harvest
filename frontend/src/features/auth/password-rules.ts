// The password rules set on the Security page, for the checklists under password fields.
// The server enforces them (backend/src/modules/auth/utils/passwordPolicy.js); this only shows them.
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";

type Policy = { minLength: number; requireMixedCase: boolean; requireNumber: boolean; requireSymbol: boolean };

// Shown until the server answers (and if it can't).
const DEFAULT_POLICY: Policy = { minLength: 8, requireMixedCase: true, requireNumber: true, requireSymbol: false };

export type PasswordRule = { label: string; test: (password: string) => boolean };

const rulesFor = (policy: Policy): PasswordRule[] => [
  { label: `At least ${policy.minLength} characters`, test: (p) => p.length >= policy.minLength },
  ...(policy.requireMixedCase
    ? [{ label: "Upper and lowercase letters", test: (p: string) => /[a-z]/.test(p) && /[A-Z]/.test(p) }]
    : []),
  ...(policy.requireNumber ? [{ label: "At least one number", test: (p: string) => /\d/.test(p) }] : []),
  ...(policy.requireSymbol
    ? [{ label: "At least one symbol", test: (p: string) => /[^A-Za-z0-9]/.test(p) }]
    : []),
];

export function usePasswordRules(): PasswordRule[] {
  const [policy, setPolicy] = useState(DEFAULT_POLICY);
  useEffect(() => {
    let active = true;
    api<Policy>("/auth/password-policy")
      .then((next) => active && setPolicy(next))
      .catch(() => {}); // keep the defaults; the server still checks the password
    return () => {
      active = false;
    };
  }, []);
  return useMemo(() => rulesFor(policy), [policy]);
}

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { ApiError, clearApiCache, setUnauthorizedHandler } from "@/lib/api";
import { authApi, type AuthUser } from "../auth-api";
import { SessionWatcher } from "../components/session-watcher";

// The server's message when there is no session at all, as opposed to one that ran out.
const NEVER_SIGNED_IN = "Not authenticated";

interface AuthContextValue {
  sessionExpired: boolean; // true after being signed out because the session ended
  user: AuthUser | null;
  loading: boolean; // true while the saved session is being checked on page load
  /** Resolves with { otpRequired: true } for admin and staff; otherwise the user is signed in. */
  login: (
    email: string,
    password: string,
  ) => Promise<{ otpRequired: boolean; email: string }>;
  verifyLoginOtp: (email: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Replace the signed-in user after a profile edit, so the sidebar etc. update. */
  updateUser: (user: AuthUser) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);

  const endSession = useCallback((message: string) => {
    clearApiCache();
    setUser(null);
    if (message !== NEVER_SIGNED_IN) setSessionExpired(true);
  }, []);

  // Restore the session from the cookie.
  useEffect(() => {
    authApi
      .me()
      .then((result) => setUser(result.user))
      .catch((error) => {
        setUser(null);
        if (error instanceof ApiError && error.status === 401 && error.message !== NEVER_SIGNED_IN) {
          setSessionExpired(true);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  // If any later request comes back 401, the session has ended.
  useEffect(() => {
    setUnauthorizedHandler(endSession);
    return () => setUnauthorizedHandler(null);
  }, [endSession]);

  const login = useCallback<AuthContextValue["login"]>(
    async (email, password) => {
      clearApiCache();
      const result = await authApi.login(email, password);
      if ("user" in result) {
        setSessionExpired(false);
        setUser(result.user);
        return { otpRequired: false, email };
      }
      return { otpRequired: true, email: result.email };
    },
    [],
  );

  const verifyLoginOtp = useCallback<AuthContextValue["verifyLoginOtp"]>(
    async (email, code) => {
      clearApiCache();
      const result = await authApi.verifyLoginOtp(email, code);
      setSessionExpired(false);
      setUser(result.user);
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
      toast.success("You have been signed out.");
    } finally {
      clearApiCache();
      setSessionExpired(false); // signing out on purpose isn't an expiry
      setUser(null);
    }
  }, []);

  const value = useMemo(
    () => ({ user, loading, sessionExpired, login, verifyLoginOtp, logout, updateUser: setUser }),
    [user, loading, sessionExpired, login, verifyLoginOtp, logout],
  );
  return (
    <AuthContext.Provider value={value}>
      {children}
      <SessionWatcher userId={user?.id} onExpired={endSession} />
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside <AuthProvider>");
  return context;
}

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { bootstrapSession, clearTokens, fetchMe, loginWithCredentials, logoutSession } from "../api/client";
import { isTauriRuntime } from "../platform/runtime";
import type { User } from "../types";

type AuthContextValue = {
  isAuthenticated: boolean;
  user: User | null;
  loading: boolean;
  initializing: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(true);

  // Sayfa yenilendiginde mevcut token ile oturum kontrolu
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const session = await bootstrapSession();
        if (!cancelled && session.authenticated) {
          setUser(session.user);
        }
      } catch {
        if (isTauriRuntime()) await clearTokens();
      } finally {
        if (!cancelled) {
          setInitializing(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      isAuthenticated: user !== null,
      user,
      loading,
      initializing,
      login: async (email: string, password: string) => {
        setLoading(true);
        try {
          await loginWithCredentials(email, password);
          const profile = await fetchMe();
          setUser(profile);
        } finally {
          setLoading(false);
        }
      },
      logout: async () => {
        try {
          await logoutSession();
        } catch {
          // ignore network errors on logout
        }
        setUser(null);
      },
      refreshUser: async () => {
        const profile = await fetchMe();
        setUser(profile);
      },
    }),
    [loading, initializing, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}

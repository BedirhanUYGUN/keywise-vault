import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  AUTH_UNAUTHORIZED_EVENT,
  bootstrapSession,
  fetchMe,
  loginWithCredentials,
  logoutSession,
} from "../api/client";
import { resetVaultSession } from "../crypto/vaultSession";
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

  // Sayfa yenilendiginde mevcut token ile oturum kontrolu.
  // Bootstrap anonim kullanici icin 200 + authenticated:false doner; bu yuzden
  // bir reject GERCEK bir baglanti sorunudur ("oturum yok" degil). Gecici bir
  // network/5xx blip'inde gercek bir oturumu sessizce logout edip /login'e
  // atmamak icin birkac kez backoff ile tekrar dene.
  useEffect(() => {
    let cancelled = false;
    const MAX_ATTEMPTS = 3;
    const delay = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

    void (async () => {
      for (let attempt = 1; attempt <= MAX_ATTEMPTS && !cancelled; attempt += 1) {
        try {
          const session = await bootstrapSession();
          if (!cancelled && session.authenticated) {
            setUser(session.user);
          }
          break; // basari (authenticated true ya da false) -> dongu biter
        } catch (error) {
          if (cancelled) return;
          if (attempt >= MAX_ATTEMPTS) {
            // Tum denemeler basarisiz: public ekranlarin acilmasini engelleme,
            // ama hatayi yutma -> sessiz logout artik loglanir ve teshis edilebilir.
            console.error("Oturum bootstrap basarisiz (baglanti sorunu olabilir):", error);
            break;
          }
          await delay(attempt * 400);
        }
      }
      if (!cancelled) {
        setInitializing(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      resetVaultSession();
      setUser(null);
    };
    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => {
      window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized);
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
        resetVaultSession();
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

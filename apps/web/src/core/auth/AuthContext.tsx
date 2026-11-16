import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  AUTH_UNAUTHORIZED_EVENT,
  bootstrapSession,
  changeCredentials,
  fetchMe,
  loginWithCredentials,
  logoutSession,
} from "../api/client";
import { deriveCredentialKeys, type CredentialKeys, type VaultProfilePayload } from "../crypto/vaultIdentity";
import {
  completeVaultUnlock,
  configureVaultIdentity,
  createVaultIdentityForSession,
  establishVaultSession,
  getVaultStatus,
  lockVault,
  migrateLegacyVaultProfile,
  prepareCredentialChange,
  resetVaultSession,
  restoreVaultSession,
  subscribeVaultStatus,
  unlockVaultWithPassword,
  type VaultStatus,
} from "../crypto/vaultSession";
import type { User } from "../types";
import { assertVaultGeneration, getVaultGeneration, subscribeVaultLock } from "../crypto/vaultLifecycle";

/**
 * Login sonrasi kullanicinin gormesi gereken engelleyici adim (ADR-009):
 * - recovery-kit: yeni uretilen kurtarma anahtari bir kez gosterilir.
 * - legacy-migration: zkn-v1 profil / ham sifre hash'i tek sifre modeline
 *   tasinmali; kullanicidan eski vault sifresi istenir.
 */
export type VaultPending =
  | { kind: "recovery-kit"; recoveryKey: string }
  | {
      kind: "legacy-migration";
      legacyProfile: VaultProfilePayload | null;
      // Ham sifre yalnizca migrasyon tamamlanana kadar bellekte tutulur;
      // sunucudaki eski hash'i dogrulamak icin /me/credentials'a gider.
      password: string;
      credentials: CredentialKeys;
    };

type AuthContextValue = {
  isAuthenticated: boolean;
  user: User | null;
  loading: boolean;
  initializing: boolean;
  login: (email: string, password: string, options?: { legacyMigration: boolean }) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  vaultStatus: VaultStatus;
  vaultPending: VaultPending | null;
  acknowledgeRecoveryKit: () => void;
  completeLegacyMigration: (params: { legacyVaultPassword?: string; resetIdentity?: boolean }) => Promise<void>;
  unlockVault: (password: string) => Promise<void>;
  lockVaultNow: () => void;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [vaultStatus, setVaultStatus] = useState<VaultStatus>(() => getVaultStatus());
  const [vaultPending, setVaultPending] = useState<VaultPending | null>(null);

  useEffect(() => subscribeVaultStatus(setVaultStatus), []);
  useEffect(() => subscribeVaultLock(() => setVaultPending(null)), []);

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
          const generation = getVaultGeneration();
          const session = await bootstrapSession();
          if (generation !== getVaultGeneration()) break;
          if (!cancelled && session.authenticated && session.user) {
            setUser(session.user);
            configureVaultIdentity({ userId: session.user.id, email: session.user.email, companyAccount: session.user.accountType === "company" });
            // Cihaz kaydi varsa vault sessizce acilir; yoksa ilk reveal'da
            // sifre istenir (VaultLockedError -> prompt).
            await restoreVaultSession();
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
      configureVaultIdentity(null);
      setVaultPending(null);
      setUser(null);
    };
    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => {
      window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized);
    };
  }, []);

  const login = useCallback(async (email: string, password: string, options?: { legacyMigration: boolean }) => {
    let generation = getVaultGeneration();
    setLoading(true);
    try {
      const credentials = await deriveCredentialKeys(password, email);
      assertVaultGeneration(generation);

      // An HTTP failure can never authorize sending the vault password.
      // The explicitly selected legacy migration is the only raw-login path.
      const legacyAuth = options?.legacyMigration === true;
      await loginWithCredentials(email, legacyAuth ? password : credentials.authKey);
      assertVaultGeneration(generation);

      const profile = await fetchMe();
      assertVaultGeneration(generation);
      setUser(profile);
      configureVaultIdentity({ userId: profile.id, email: profile.email, companyAccount: profile.accountType === "company" });
      generation = getVaultGeneration();

      const result = await establishVaultSession(credentials);
      assertVaultGeneration(generation);
      if (result.kind === "legacy") {
        setVaultPending({ kind: "legacy-migration", legacyProfile: result.profile, password, credentials });
        return;
      }
      if (legacyAuth) {
        if (result.kind === "unlocked") {
          // Historic raw resets/admin writes may coexist with a v2 vault.
          // Preserve that identity and recovery envelope instead of replacing it.
          const next = await prepareCredentialChange({ currentPassword: password, newPassword: password });
          assertVaultGeneration(generation);
          await changeCredentials({ currentPassword: password, newPassword: next.newAuthKey, vaultProfile: next.profile });
          assertVaultGeneration(generation);
          return;
        }
        // Sunucu hala ham sifre hash'ini tutuyor. Profil yok/v2 fark etmez:
        // credentials degisimi kullanici onayi olmadan yapilamaz cunku
        // kurtarma anahtari uretilip gosterilmeli -> migrasyon ekranina git.
        setVaultPending({ kind: "legacy-migration", legacyProfile: null, password, credentials });
        return;
      }
      if (result.kind === "unconfigured") {
        const identity = await createVaultIdentityForSession(credentials, { save: true });
        assertVaultGeneration(generation);
        await completeVaultUnlock(identity.profile, identity.privateKey, generation);
        assertVaultGeneration(generation);
        setVaultPending({ kind: "recovery-kit", recoveryKey: identity.recoveryKey });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const completeLegacyMigration = useCallback(
    async (params: { legacyVaultPassword?: string; resetIdentity?: boolean }) => {
      if (!vaultPending || vaultPending.kind !== "legacy-migration") return;
      const generation = getVaultGeneration();
      const { legacyProfile, password, credentials } = vaultPending;

      let identity: { profile: VaultProfilePayload; privateKey: CryptoKey; recoveryKey: string };
      if (legacyProfile && !params.resetIdentity) {
        if (!params.legacyVaultPassword) {
          throw new Error("Eski vault şifresi gerekli.");
        }
        identity = await migrateLegacyVaultProfile({
          legacyProfile,
          legacyVaultPassword: params.legacyVaultPassword,
          credentials,
        });
      } else {
        identity = await createVaultIdentityForSession(credentials, { save: false });
      }
      assertVaultGeneration(generation);

      // Sifre hash'i (ham -> authKey) ve vault profili tek istekte degisir;
      // biri olmadan digeri kullaniciyi kilitler.
      await changeCredentials({
        currentPassword: password,
        newPassword: credentials.authKey,
        vaultProfile: identity.profile,
      });
      assertVaultGeneration(generation);
      await completeVaultUnlock(identity.profile, identity.privateKey, generation);
      assertVaultGeneration(generation);
      setVaultPending({ kind: "recovery-kit", recoveryKey: identity.recoveryKey });
    },
    [vaultPending],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      isAuthenticated: user !== null,
      user,
      loading,
      initializing,
      login,
      logout: async () => {
        // Local secrets must disappear even when server logout stalls or fails.
        resetVaultSession();
        configureVaultIdentity(null);
        setVaultPending(null);
        setUser(null);
        try {
          await logoutSession();
        } catch {
          // ignore network errors on logout
        }
      },
      refreshUser: async () => {
        const profile = await fetchMe();
        setUser(profile);
        configureVaultIdentity({ userId: profile.id, email: profile.email, companyAccount: profile.accountType === "company" });
      },
      vaultStatus,
      vaultPending,
      acknowledgeRecoveryKit: () => {
        setVaultPending((current) => (current?.kind === "recovery-kit" ? null : current));
      },
      completeLegacyMigration,
      unlockVault: unlockVaultWithPassword,
      lockVaultNow: lockVault,
    }),
    [loading, initializing, user, login, vaultStatus, vaultPending, completeLegacyMigration],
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

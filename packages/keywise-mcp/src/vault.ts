import {
  deriveCredentialKeys,
  isLegacyVaultProfile,
  unlockVaultIdentityWithKey,
  unwrapProjectVaultKey,
  type VaultProfilePayload,
} from "@keywise/crypto";
import { api } from "./api.js";
import { loadPrivateKey, loadSession, saveSession } from "./session.js";

/**
 * `kw login`: sifre yalnizca burada, bellekte kullanilir. Sunucuya authKey gider,
 * vaultKey private key'i acar, private key cihaz anahtariyla sarili saklanir.
 */
export async function login(email: string, password: string): Promise<{ email: string; userId: string }> {
  const creds = await deriveCredentialKeys(password, email);
  const tokens = await api.login(email, creds.authKey);
  // Gecici oturum: /me ve vault-profile icin token lazim.
  await saveSessionTokensOnly(email, tokens.accessToken, tokens.refreshToken);
  const me = await api.me();
  const profile = await api.vaultProfile();
  if (!profile.configured || !profile.publicKey || !profile.encryptedPrivateKey || !profile.kdf) {
    throw new Error("Vault henuz kurulmamis. Once web uygulamasinda bir kez giris yapin.");
  }
  const payload: VaultProfilePayload = {
    publicKey: profile.publicKey,
    encryptedPrivateKey: profile.encryptedPrivateKey as VaultProfilePayload["encryptedPrivateKey"],
    kdf: profile.kdf,
    recoveryEnvelope: (profile.recoveryEnvelope as VaultProfilePayload["recoveryEnvelope"]) ?? null,
  };
  if (isLegacyVaultProfile(payload)) {
    throw new Error("Vault eski surumde (zkn-v1). Web'de giris yapip tek sifre gecisini tamamlayin, sonra tekrar deneyin.");
  }
  const { privateKey } = await unlockVaultIdentityWithKey(payload, creds.vaultKey);
  await saveSession({
    email: me.email,
    userId: me.id,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    publicKey: profile.publicKey,
    privateKey,
  });
  return { email: me.email, userId: me.id };
}

async function saveSessionTokensOnly(email: string, accessToken: string, refreshToken: string) {
  // Private key henuz yok; gecici bir ECDH cifti ile sarilir, hemen ardindan gercek oturum yazilir.
  const tmp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
  await saveSession({ email, userId: "", accessToken, refreshToken, publicKey: {}, privateKey: tmp.privateKey });
}

const projectKeyCache = new Map<string, CryptoKey>();

export async function getProjectKey(slug: string): Promise<CryptoKey> {
  const cached = projectKeyCache.get(slug);
  if (cached) return cached;
  const privateKey = await loadPrivateKey();
  const wrapped = await api.projectVaultKey(slug);
  const key = await unwrapProjectVaultKey(wrapped.encryptedProjectKey, privateKey);
  projectKeyCache.set(slug, key);
  return key;
}

export function currentUser(): { email: string; userId: string } | null {
  const s = loadSession();
  return s ? { email: s.email, userId: s.userId } : null;
}

import {
  deriveCredentialKeys,
  generateProjectVaultKey,
  isLegacyVaultProfile,
  unlockVaultIdentityWithKey,
  unwrapProjectVaultKey,
  wrapProjectVaultKey,
  type VaultProfilePayload,
} from "@keywise/crypto";
import { ApiError, api } from "./api.js";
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
const projectKeyPromises = new Map<string, Promise<CryptoKey>>();

export async function getProjectKey(slug: string, opts: { allowCreate?: boolean } = {}): Promise<CryptoKey> {
  const cached = projectKeyCache.get(slug);
  if (cached) return cached;
  const requestKey = `${slug}:${opts.allowCreate ? "create" : "read"}`;
  const inFlight = projectKeyPromises.get(requestKey);
  if (inFlight) return inFlight;
  const promise = loadProjectKey(slug, Boolean(opts.allowCreate));
  projectKeyPromises.set(requestKey, promise);
  try {
    return await promise;
  } finally {
    projectKeyPromises.delete(requestKey);
  }
}

function sharingRequired(): Error {
  return new Error("Proje kasa anahtarı bulunamadı. Proje yöneticisi bu kullanıcı için anahtarı paylaşmalı.");
}

async function loadProjectKey(slug: string, allowCreate: boolean): Promise<CryptoKey> {
  const privateKey = await loadPrivateKey();
  try {
    const wrapped = await api.projectVaultKey(slug);
    const key = await unwrapProjectVaultKey(wrapped.encryptedProjectKey, privateKey);
    projectKeyCache.set(slug, key);
    return key;
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 404) throw err;
    // Reads never create keys. The server coordinates first initialization
    // for writes and distinguishes an empty project from missing shared access.
    if (!allowCreate) throw sharingRequired();
    return createProjectKey(slug, privateKey);
  }
}

/** Save the first project key and the administrator envelopes together. */
async function createProjectKey(slug: string, privateKey: CryptoKey): Promise<CryptoKey> {
  const capabilities = await api.capabilities();
  if (capabilities.projectVaultKeyInitialization !== true) {
    throw new Error("Keywise API güncellemesi gerekiyor. Güvenli ilk kasa kurulumu bu API sürümünde desteklenmiyor.");
  }
  const session = loadSession();
  if (!session?.userId) throw new Error("Oturum yok. Once `kw login` calistirin.");
  const projectKey = await generateProjectVaultKey();
  const encryptedProjectKey = await wrapProjectVaultKey(projectKey, session.publicKey);
  let accepted;
  try {
    if (capabilities.companyVaultProvisioning && (await api.me()).accountType === "company") {
      const recipients = await api.projectVaultInitialization(slug);
      const adminEnvelopes = await Promise.all(recipients.map(async recipient => ({
        ...recipient,
        encryptedProjectKey: await wrapProjectVaultKey(projectKey, recipient.publicKey),
      })));
      accepted = await api.saveProjectVaultKey(slug, session.userId, encryptedProjectKey, {
        creatorPublicKey: session.publicKey,
        adminEnvelopes,
      });
    } else {
      accepted = await api.saveProjectVaultKey(slug, session.userId, encryptedProjectKey);
    }
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409) throw error;
    try {
      // Another client may have won. Use its persisted envelope, never the
      // losing locally generated key. If it belongs to another member, wait
      // for sharing rather than trying initialization again.
      accepted = await api.projectVaultKey(slug);
    } catch (readError) {
      if (readError instanceof ApiError && readError.status === 404) {
        if (error.code?.startsWith("COMPANY_")) throw error;
        throw sharingRequired();
      }
      throw readError;
    }
  }
  const acceptedKey = await unwrapProjectVaultKey(accepted.encryptedProjectKey, privateKey);
  projectKeyCache.set(slug, acceptedKey);
  return acceptedKey;
}

export function currentUser(): { email: string; userId: string } | null {
  const s = loadSession();
  return s ? { email: s.email, userId: s.userId } : null;
}

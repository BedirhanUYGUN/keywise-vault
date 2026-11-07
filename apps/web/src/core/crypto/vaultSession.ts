import {
  fetchMyProjectVaultKey,
  fetchProjectVaultMembers,
  fetchVaultProfile,
  saveProjectVaultKey,
  saveVaultProfile,
  type VaultProfileResponse,
} from "@core/api/client";
import { fetchApiCapabilities } from "@core/api/meApi";
import { generateProjectVaultKey } from "./vaultCrypto";
import {
  createVaultIdentityWithKey,
  deriveCredentialKeys,
  isLegacyVaultProfile,
  rewrapVaultIdentity,
  unlockVaultIdentity,
  unlockVaultIdentityWithKey,
  unwrapProjectVaultKey,
  wrapProjectVaultKey,
  type CredentialKeys,
  type VaultProfilePayload,
} from "./vaultIdentity";
import {
  clearVaultRecord,
  decryptVaultRecord,
  persistVaultRecord,
  readVaultRecord,
  touchVaultRecord,
} from "./vaultStore";

/**
 * Vault oturumu (ADR-009, tek sifre modeli).
 *
 * - Login'de `deriveCredentialKeys` ile turetilen vaultKey private key'i acar;
 *   ayri bir "vault sifresi" yoktur.
 * - Acik private key bellekte tutulur ve (lock modu "persist" ise) IndexedDB'de
 *   cihaz anahtariyla sarili saklanir; sayfa yenilemede sifre sorulmaz.
 * - 8 saat hareketsizlik, logout, AUTH_UNAUTHORIZED ve "Kilitle" temizler.
 * - Kilitliyken bir islem yapilirsa `promptUnlockPassword` ile LOGIN sifresi
 *   istenir (eski "vault sifresi" prompt'unun yerini alir).
 */

export type PromptUnlockPassword = () => string | null | Promise<string | null>;
export type VaultLockMode = "persist" | "memory";
export type VaultStatus = "locked" | "unlocked";

export type EstablishVaultResult =
  | { kind: "unlocked" }
  | { kind: "unconfigured" }
  | { kind: "legacy"; profile: VaultProfilePayload };

export class VaultLockedError extends Error {
  constructor(message = "Vault kilitli. Devam etmek için şifrenizi girin.") {
    super(message);
    this.name = "VaultLockedError";
  }
}

const VAULT_IDLE_TIMEOUT_MS = 8 * 60 * 60 * 1_000;
const LOCK_MODE_STORAGE_KEY = "keywise:vault-lock-mode";
const TOUCH_THROTTLE_MS = 60 * 1_000;

type SessionIdentity = { userId: string; email: string };

let sessionIdentity: SessionIdentity | null = null;
const projectKeyCache = new Map<string, CryptoKey>();
const projectKeyPromises = new Map<string, Promise<CryptoKey>>();
let cachedProfile: VaultProfilePayload | null = null;
let cachedPrivateKey: CryptoKey | null = null;
let idleTimeoutId: number | null = null;
let lastTouchAt = 0;
const statusListeners = new Set<(status: VaultStatus) => void>();

const VAULT_BROADCAST_CHANNEL = "keywise:vault-session";
const vaultBroadcast: BroadcastChannel | null =
  typeof window !== "undefined" && typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel(VAULT_BROADCAST_CHANNEL)
    : null;

// ---- Durum / abonelik ------------------------------------------------

export function getVaultStatus(): VaultStatus {
  return cachedPrivateKey ? "unlocked" : "locked";
}

export function subscribeVaultStatus(listener: (status: VaultStatus) => void): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

function notifyStatus() {
  const status = getVaultStatus();
  statusListeners.forEach((listener) => listener(status));
}

export function configureVaultIdentity(identity: SessionIdentity | null) {
  if (sessionIdentity && identity && sessionIdentity.userId !== identity.userId) {
    clearLocalVaultState();
  }
  sessionIdentity = identity;
}

export function getVaultLockMode(): VaultLockMode {
  if (typeof localStorage === "undefined") return "persist";
  return localStorage.getItem(LOCK_MODE_STORAGE_KEY) === "memory" ? "memory" : "persist";
}

export function setVaultLockMode(mode: VaultLockMode) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(LOCK_MODE_STORAGE_KEY, mode);
  if (mode === "memory") {
    void clearVaultRecord();
  } else if (cachedPrivateKey && cachedProfile && sessionIdentity) {
    void persistVaultRecord({
      userId: sessionIdentity.userId,
      privateKey: cachedPrivateKey,
      publicKey: cachedProfile.publicKey,
    });
  }
}

// ---- Kilitleme -------------------------------------------------------

function clearLocalVaultState() {
  const wasUnlocked = cachedPrivateKey !== null;
  projectKeyCache.clear();
  projectKeyPromises.clear();
  cachedProfile = null;
  cachedPrivateKey = null;
  if (idleTimeoutId !== null) {
    window.clearTimeout(idleTimeoutId);
    idleTimeoutId = null;
  }
  if (wasUnlocked) notifyStatus();
}

/** Bellegi ve cihaz kaydini temizler; diger sekmelere de yayar. */
export function lockVault() {
  clearLocalVaultState();
  void clearVaultRecord();
  vaultBroadcast?.postMessage({ type: "reset" });
}

/** Geriye uyumlu ad: logout / AUTH_UNAUTHORIZED bu fonksiyonu cagirir. */
export const resetVaultSession = lockVault;

if (vaultBroadcast) {
  vaultBroadcast.addEventListener("message", (event) => {
    if (event.data && (event.data as { type?: string }).type === "reset") {
      clearLocalVaultState();
    }
  });
}

// ---- Acma / kurma ----------------------------------------------------

/**
 * Login sonrasi: mevcut profili getirir ve vaultKey ile acmayi dener.
 * - v2 profil -> acar, kalicilastirir, "unlocked".
 * - profil yok -> "unconfigured" (cagiran taraf kimlik olusturur; legacy
 *   hesapta bu, sunucu sifre degisimiyle ayni istekte gitmeli).
 * - v1 profil -> "legacy" (migrasyon ekrani).
 */
export async function establishVaultSession(credentials: CredentialKeys): Promise<EstablishVaultResult> {
  const existing = await fetchVaultProfile();
  if (!isConfiguredProfile(existing)) {
    return { kind: "unconfigured" };
  }
  const profile = toVaultProfile(existing);
  if (isLegacyVaultProfile(profile)) {
    return { kind: "legacy", profile };
  }
  const { privateKey } = await unlockVaultIdentityWithKey(profile, credentials.vaultKey);
  await completeVaultUnlock(profile, privateKey);
  return { kind: "unlocked" };
}

/**
 * Yeni zkn-v2 kimlik uretir ve ISTEGE BAGLI olarak sunucuya yazar.
 * `save=false` legacy migrasyon icindir: profil `/me/credentials` ile sifre
 * degisimiyle ayni transaction'da gider.
 */
export async function createVaultIdentityForSession(
  credentials: CredentialKeys,
  options: { save: boolean },
): Promise<{ profile: VaultProfilePayload; privateKey: CryptoKey; recoveryKey: string }> {
  const identity = await createVaultIdentityWithKey(credentials.vaultKey, credentials.kdf);
  if (options.save) {
    await saveVaultProfile(identity.profile);
  }
  return identity;
}

/**
 * v1 profili eski vault sifresiyle acar ve v2 semasina yeniden sarar.
 * Sunucuya yazmaz; cagiran `/me/credentials` ile tek transaction'da gonderir.
 */
export async function migrateLegacyVaultProfile(params: {
  legacyProfile: VaultProfilePayload;
  legacyVaultPassword: string;
  credentials: CredentialKeys;
}): Promise<{ profile: VaultProfilePayload; privateKey: CryptoKey; recoveryKey: string }> {
  const { privateKey } = await unlockVaultIdentity(params.legacyProfile, params.legacyVaultPassword);
  const rewrapped = await rewrapVaultIdentity(
    privateKey,
    params.legacyProfile.publicKey,
    params.credentials.vaultKey,
    params.credentials.kdf,
    { regenerateRecoveryKey: true },
  );
  return { profile: rewrapped.profile, privateKey, recoveryKey: rewrapped.recoveryKey as string };
}

/** Acik private key'i bellege alir, kalicilastirir ve idle sayacini kurar. */
export async function completeVaultUnlock(profile: VaultProfilePayload, privateKey: CryptoKey) {
  cachedProfile = profile;
  cachedPrivateKey = privateKey;
  projectKeyCache.clear();
  scheduleVaultIdleReset();
  if (getVaultLockMode() === "persist" && sessionIdentity) {
    await persistVaultRecord({
      userId: sessionIdentity.userId,
      privateKey,
      publicKey: profile.publicKey,
    });
  }
  notifyStatus();
}

/** Sayfa yenilemede cihaz kaydindan vault'u sessizce acar. */
export async function restoreVaultSession(): Promise<boolean> {
  if (!sessionIdentity) return false;
  if (cachedPrivateKey) return true;
  if (getVaultLockMode() !== "persist") return false;
  const record = await readVaultRecord(sessionIdentity.userId);
  if (!record) return false;
  if (Date.now() - record.lastActivity > VAULT_IDLE_TIMEOUT_MS) {
    await clearVaultRecord();
    return false;
  }
  try {
    const privateKey = await decryptVaultRecord(record);
    const existing = await fetchVaultProfile();
    if (!isConfiguredProfile(existing)) {
      await clearVaultRecord();
      return false;
    }
    const profile = toVaultProfile(existing);
    if (JSON.stringify(profile.publicKey) !== JSON.stringify(record.publicKey)) {
      // Kimlik baska cihazdan sifirlanmis; eski private key artik gecersiz.
      await clearVaultRecord();
      return false;
    }
    cachedProfile = profile;
    cachedPrivateKey = privateKey;
    scheduleVaultIdleReset();
    notifyStatus();
    return true;
  } catch {
    await clearVaultRecord();
    return false;
  }
}

/** Kilitli vault'u login sifresiyle acar (idle kilidi sonrasi vb.). */
export async function unlockVaultWithPassword(password: string): Promise<void> {
  if (!sessionIdentity) {
    throw new Error("Vault oturumu yapilandirilmamis.");
  }
  const credentials = await deriveCredentialKeys(password, sessionIdentity.email);
  const result = await establishVaultSession(credentials);
  if (result.kind === "legacy") {
    throw new Error("Vault profili eski sürümde. Çıkış yapıp yeniden giriş yapın.");
  }
  if (result.kind === "unconfigured") {
    throw new Error("Vault profili bulunamadı. Çıkış yapıp yeniden giriş yapın.");
  }
}

/**
 * Sifre degisikligi hazirlik: mevcut sifreyle vault'u dogrular, yeni
 * sifreyle yeniden sarar. Sunucuya yazmaz; caller `/me/credentials` cagirir.
 */
export async function prepareCredentialChange(params: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ currentAuthKey: string; newAuthKey: string; profile: VaultProfilePayload }> {
  if (!sessionIdentity) {
    throw new Error("Vault oturumu yapilandirilmamis.");
  }
  const current = await deriveCredentialKeys(params.currentPassword, sessionIdentity.email);
  const next = await deriveCredentialKeys(params.newPassword, sessionIdentity.email);
  const existing = toVaultProfile(await fetchVaultProfile());
  const { privateKey } = await unlockVaultIdentityWithKey(existing, current.vaultKey);
  const rewrapped = await rewrapVaultIdentity(privateKey, existing.publicKey, next.vaultKey, next.kdf, {
    recoveryEnvelope: existing.recoveryEnvelope,
  });
  return { currentAuthKey: current.authKey, newAuthKey: next.authKey, profile: rewrapped.profile };
}

/**
 * Kurtarma anahtarini yeniler: mevcut sifreyle dogrular, yeni kurtarma
 * envelope'u uretir ve profili sunucuya yazar. Yeni anahtari dondurur.
 */
export async function rotateRecoveryKey(password: string): Promise<string> {
  if (!sessionIdentity) {
    throw new Error("Vault oturumu yapilandirilmamis.");
  }
  const credentials = await deriveCredentialKeys(password, sessionIdentity.email);
  const existing = toVaultProfile(await fetchVaultProfile());
  const { privateKey } = await unlockVaultIdentityWithKey(existing, credentials.vaultKey);
  const rewrapped = await rewrapVaultIdentity(
    privateKey,
    existing.publicKey,
    credentials.vaultKey,
    credentials.kdf,
    { regenerateRecoveryKey: true },
  );
  await saveVaultProfile(rewrapped.profile);
  cachedProfile = rewrapped.profile;
  return rewrapped.recoveryKey as string;
}

// ---- Project key -----------------------------------------------------

export async function getProjectVaultKey(
  params: { projectId: string; userId: string; allowCreate: boolean },
  promptUnlockPassword?: PromptUnlockPassword,
): Promise<CryptoKey> {
  const cached = projectKeyCache.get(params.projectId);
  if (cached) {
    scheduleVaultIdleReset();
    return cached;
  }

  const inFlight = projectKeyPromises.get(params.projectId);
  if (inFlight) return inFlight;

  const promise = loadProjectVaultKey(params, promptUnlockPassword);
  projectKeyPromises.set(params.projectId, promise);
  try {
    return await promise;
  } finally {
    projectKeyPromises.delete(params.projectId);
  }
}

async function loadProjectVaultKey(
  params: { projectId: string; userId: string; allowCreate: boolean },
  promptUnlockPassword?: PromptUnlockPassword,
): Promise<CryptoKey> {
  const { profile, privateKey } = await ensureUnlocked(promptUnlockPassword);

  try {
    const wrappedProjectKey = await fetchMyProjectVaultKey(params.projectId);
    const projectKey = await unwrapProjectVaultKey(
      wrappedProjectKey.encryptedProjectKey,
      privateKey,
    );
    projectKeyCache.set(params.projectId, projectKey);
    scheduleVaultIdleReset();
    return projectKey;
  } catch (error) {
    if (!isNotFound(error)) {
      // 404 disindaki hatalari ayni "key paylasilmali" mesajinin arkasina
      // gizleme; gercek sebep gorunmezse teshis imkansizlasiyor.
      const reason = error instanceof Error && error.message ? ` (${error.message})` : "";
      throw new Error(`Project vault key alinamadi${reason}`);
    }
    if (!params.allowCreate && !(await canBootstrapProjectKey(params.projectId))) {
      throw new Error("Project vault key bulunamadı. Proje yöneticisi bu kullanıcı için key paylaşmalı.");
    }
  }

  if ((await fetchApiCapabilities()).projectVaultKeyInitialization !== true) {
    throw new Error("Keywise API güncellemesi gerekiyor. Güvenli ilk kasa kurulumu bu API sürümünde desteklenmiyor.");
  }
  const candidateKey = await generateProjectVaultKey();
  const encryptedProjectKey = await wrapProjectVaultKey(candidateKey, profile.publicKey);
  let accepted;
  try {
    accepted = await saveProjectVaultKey({
      projectId: params.projectId,
      userId: params.userId,
      encryptedProjectKey,
    });
  } catch (error) {
    if (!hasStatus(error, 409)) throw error;
    try {
      // A different tab/client may have initialized first. Only use the
      // persisted winner, never this client's losing candidate key.
      accepted = await fetchMyProjectVaultKey(params.projectId);
    } catch (readError) {
      if (isNotFound(readError)) {
        throw new Error("Project vault key bulunamadı. Proje yöneticisi bu kullanıcı için key paylaşmalı.");
      }
      throw readError;
    }
  }
  const projectKey = await unwrapProjectVaultKey(accepted.encryptedProjectKey, privateKey);
  projectKeyCache.set(params.projectId, projectKey);
  scheduleVaultIdleReset();
  return projectKey;
}

async function ensureUnlocked(
  promptUnlockPassword?: PromptUnlockPassword,
): Promise<{ profile: VaultProfilePayload; privateKey: CryptoKey }> {
  if (cachedProfile && cachedPrivateKey) {
    return { profile: cachedProfile, privateKey: cachedPrivateKey };
  }
  if (await restoreVaultSession()) {
    return { profile: cachedProfile as VaultProfilePayload, privateKey: cachedPrivateKey as CryptoKey };
  }
  if (!promptUnlockPassword) {
    throw new VaultLockedError();
  }
  const password = await promptUnlockPassword();
  if (!password) {
    throw new VaultLockedError("Vault kilidi açılmadı.");
  }
  await unlockVaultWithPassword(password);
  if (!cachedProfile || !cachedPrivateKey) {
    throw new VaultLockedError();
  }
  return { profile: cachedProfile, privateKey: cachedPrivateKey };
}

async function canBootstrapProjectKey(projectId: string): Promise<boolean> {
  // Hic kimsede wrapped project key yoksa (ornegin zero-knowledge oncesi
  // legacy projeler) ilk key'i proje yoneticisi guvenle olusturabilir;
  // vault-members endpoint'i sadece yoneticilere acik oldugu icin yetki
  // kontrolu de buradan gelir. Baska uyede key varsa key bolunmesi riskine
  // karsi yonetici paylasimi beklenir.
  try {
    const members = await fetchProjectVaultMembers(projectId);
    return members.every((member) => !member.hasProjectKey);
  } catch (error) {
    // Yalnizca beklenen yetki sinyalini (403 = bootstrap yetkisi yok) yut.
    // Network/5xx gibi gercek hatalari yukari firlat ki cagiran taraf gercek
    // sebebi yuzeye cikarabilsin; aksi halde gecici bir hata, yetkili bir
    // yoneticiyi "key paylasilmali" mesajiyla kalici kilitlenmis gibi gosterir.
    if (isForbidden(error)) {
      return false;
    }
    throw error;
  }
}

// ---- Idle -----------------------------------------------------------

function scheduleVaultIdleReset() {
  if (typeof window === "undefined") return;
  if (idleTimeoutId !== null) {
    window.clearTimeout(idleTimeoutId);
  }
  idleTimeoutId = window.setTimeout(lockVault, VAULT_IDLE_TIMEOUT_MS);
  const now = Date.now();
  if (now - lastTouchAt > TOUCH_THROTTLE_MS) {
    lastTouchAt = now;
    void touchVaultRecord();
  }
}

if (typeof window !== "undefined") {
  // beforeunload'da yalnizca bellegi temizle; broadcast YAPMA ve cihaz
  // kaydina dokunma. Kayit, sayfa yenilemede vault'u sessizce geri acar.
  window.addEventListener("beforeunload", clearLocalVaultState);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && cachedPrivateKey) {
      scheduleVaultIdleReset();
    }
  });
}

// ---- Yardimcilar ------------------------------------------------------

function isConfiguredProfile(profile: VaultProfileResponse): boolean {
  return Boolean(
    profile.configured &&
      profile.publicKey &&
      profile.encryptedPrivateKey &&
      profile.kdf,
  );
}

function toVaultProfile(profile: VaultProfileResponse): VaultProfilePayload {
  if (!profile.publicKey || !profile.encryptedPrivateKey || !profile.kdf) {
    throw new Error("Vault profili eksik.");
  }
  return {
    publicKey: profile.publicKey as VaultProfilePayload["publicKey"],
    encryptedPrivateKey: profile.encryptedPrivateKey,
    kdf: profile.kdf,
    recoveryEnvelope: profile.recoveryEnvelope ?? null,
  };
}

function isNotFound(error: unknown): boolean {
  return hasStatus(error, 404);
}

function isForbidden(error: unknown): boolean {
  return hasStatus(error, 403);
}

function hasStatus(error: unknown, status: number): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "status" in error &&
      (error as { status?: number }).status === status,
  );
}

import {
  fetchMyProjectVaultKey,
  fetchProjectVaultMembers,
  fetchProjectVaultInitialization,
  fetchLegacyVaultTransferPlan,
  saveLegacyVaultTransfer,
  fetchAdminVaultPromotion,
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
import { assertVaultGeneration, getVaultGeneration, invalidateVaultLifecycle, VaultLockedError } from "./vaultLifecycle";
export { assertVaultGeneration, getVaultGeneration, subscribeVaultLock, VaultLockedError } from "./vaultLifecycle";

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

const VAULT_IDLE_TIMEOUT_MS = 8 * 60 * 60 * 1_000;
const LOCK_MODE_STORAGE_KEY = "keywise:vault-lock-mode";
const TOUCH_THROTTLE_MS = 60 * 1_000;

type SessionIdentity = { userId: string; email: string; companyAccount?: boolean };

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
  if (sessionIdentity && sessionIdentity.userId !== identity?.userId) {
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
    const generation = getVaultGeneration();
    void persistVaultRecord({
      userId: sessionIdentity.userId,
      privateKey: cachedPrivateKey,
      publicKey: cachedProfile.publicKey,
    }, () => generation === getVaultGeneration() && getVaultLockMode() === "persist");
  }
}

// ---- Kilitleme -------------------------------------------------------

function clearLocalVaultState() {
  invalidateVaultLifecycle();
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
  const generation = getVaultGeneration();
  const existing = await fetchVaultProfile();
  assertVaultGeneration(generation);
  if (!isConfiguredProfile(existing)) {
    return { kind: "unconfigured" };
  }
  const profile = toVaultProfile(existing);
  if (isLegacyVaultProfile(profile)) {
    return { kind: "legacy", profile };
  }
  const { privateKey } = await unlockVaultIdentityWithKey(profile, credentials.vaultKey);
  assertVaultGeneration(generation);
  await completeVaultUnlock(profile, privateKey, generation);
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
  const generation = getVaultGeneration();
  const identity = await createVaultIdentityWithKey(credentials.vaultKey, credentials.kdf);
  assertVaultGeneration(generation);
  if (options.save) {
    await saveVaultProfile(identity.profile);
    assertVaultGeneration(generation);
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
  const generation = getVaultGeneration();
  const { privateKey } = await unlockVaultIdentity(params.legacyProfile, params.legacyVaultPassword);
  assertVaultGeneration(generation);
  const rewrapped = await rewrapVaultIdentity(
    privateKey,
    params.legacyProfile.publicKey,
    params.credentials.vaultKey,
    params.credentials.kdf,
    { regenerateRecoveryKey: true },
  );
  assertVaultGeneration(generation);
  return { profile: rewrapped.profile, privateKey, recoveryKey: rewrapped.recoveryKey as string };
}

/** Acik private key'i bellege alir, kalicilastirir ve idle sayacini kurar. */
export async function completeVaultUnlock(profile: VaultProfilePayload, privateKey: CryptoKey, generation = getVaultGeneration()) {
  assertVaultGeneration(generation);
  cachedProfile = profile;
  cachedPrivateKey = privateKey;
  projectKeyCache.clear();
  scheduleVaultIdleReset();
  if (getVaultLockMode() === "persist" && sessionIdentity) {
    await persistVaultRecord({
      userId: sessionIdentity.userId,
      privateKey,
      publicKey: profile.publicKey,
    }, () => generation === getVaultGeneration() && getVaultLockMode() === "persist");
  }
  assertVaultGeneration(generation);
  notifyStatus();
}

/** Sayfa yenilemede cihaz kaydindan vault'u sessizce acar. */
export async function restoreVaultSession(): Promise<boolean> {
  const generation = getVaultGeneration();
  if (!sessionIdentity) return false;
  if (cachedPrivateKey) return true;
  if (getVaultLockMode() !== "persist") return false;
  const record = await readVaultRecord(sessionIdentity.userId);
  if (generation !== getVaultGeneration()) return false;
  if (!record) return false;
  if (Date.now() - record.lastActivity > VAULT_IDLE_TIMEOUT_MS) {
    await clearVaultRecord();
    return false;
  }
  try {
    const privateKey = await decryptVaultRecord(record);
    assertVaultGeneration(generation);
    const existing = await fetchVaultProfile();
    assertVaultGeneration(generation);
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
    if (generation === getVaultGeneration()) await clearVaultRecord();
    return false;
  }
}

/** Kilitli vault'u login sifresiyle acar (idle kilidi sonrasi vb.). */
export async function unlockVaultWithPassword(password: string): Promise<void> {
  const generation = getVaultGeneration();
  if (!sessionIdentity) {
    throw new Error("Vault oturumu yapilandirilmamis.");
  }
  const credentials = await deriveCredentialKeys(password, sessionIdentity.email);
  assertVaultGeneration(generation);
  const result = await establishVaultSession(credentials);
  assertVaultGeneration(generation);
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
  const generation = getVaultGeneration();
  if (!sessionIdentity) {
    throw new Error("Vault oturumu yapilandirilmamis.");
  }
  const current = await deriveCredentialKeys(params.currentPassword, sessionIdentity.email);
  assertVaultGeneration(generation);
  const next = await deriveCredentialKeys(params.newPassword, sessionIdentity.email);
  assertVaultGeneration(generation);
  const existing = toVaultProfile(await fetchVaultProfile());
  assertVaultGeneration(generation);
  const { privateKey } = await unlockVaultIdentityWithKey(existing, current.vaultKey);
  assertVaultGeneration(generation);
  const rewrapped = await rewrapVaultIdentity(privateKey, existing.publicKey, next.vaultKey, next.kdf, {
    recoveryEnvelope: existing.recoveryEnvelope,
  });
  assertVaultGeneration(generation);
  return { currentAuthKey: current.authKey, newAuthKey: next.authKey, profile: rewrapped.profile };
}

/**
 * Kurtarma anahtarini yeniler: mevcut sifreyle dogrular, yeni kurtarma
 * envelope'u uretir ve profili sunucuya yazar. Yeni anahtari dondurur.
 */
export async function rotateRecoveryKey(password: string): Promise<string> {
  const generation = getVaultGeneration();
  if (!sessionIdentity) {
    throw new Error("Vault oturumu yapilandirilmamis.");
  }
  const credentials = await deriveCredentialKeys(password, sessionIdentity.email);
  assertVaultGeneration(generation);
  const existing = toVaultProfile(await fetchVaultProfile());
  assertVaultGeneration(generation);
  const { privateKey } = await unlockVaultIdentityWithKey(existing, credentials.vaultKey);
  assertVaultGeneration(generation);
  const rewrapped = await rewrapVaultIdentity(
    privateKey,
    existing.publicKey,
    credentials.vaultKey,
    credentials.kdf,
    { regenerateRecoveryKey: true },
  );
  assertVaultGeneration(generation);
  await saveVaultProfile(rewrapped.profile);
  assertVaultGeneration(generation);
  cachedProfile = rewrapped.profile;
  return rewrapped.recoveryKey as string;
}

// ---- Project key -----------------------------------------------------

export async function getProjectVaultKey(
  params: { projectId: string; userId: string; allowCreate: boolean },
  promptUnlockPassword?: PromptUnlockPassword,
): Promise<CryptoKey> {
  const generation = getVaultGeneration();
  const cached = projectKeyCache.get(params.projectId);
  if (cached) {
    scheduleVaultIdleReset();
    return cached;
  }

  const inFlight = projectKeyPromises.get(params.projectId);
  if (inFlight) return inFlight;

  const promise = loadProjectVaultKey(params, promptUnlockPassword, generation);
  projectKeyPromises.set(params.projectId, promise);
  try {
    return await promise;
  } finally {
    if (projectKeyPromises.get(params.projectId) === promise) projectKeyPromises.delete(params.projectId);
  }
}

async function loadProjectVaultKey(
  params: { projectId: string; userId: string; allowCreate: boolean },
  promptUnlockPassword?: PromptUnlockPassword,
  generation = getVaultGeneration(),
): Promise<CryptoKey> {
  const { profile, privateKey } = await ensureUnlocked(promptUnlockPassword, generation);
  assertVaultGeneration(generation);

  try {
    const wrappedProjectKey = await fetchMyProjectVaultKey(params.projectId);
    assertVaultGeneration(generation);
    const projectKey = await unwrapProjectVaultKey(
      wrappedProjectKey.encryptedProjectKey,
      privateKey,
    );
    assertVaultGeneration(generation);
    projectKeyCache.set(params.projectId, projectKey);
    scheduleVaultIdleReset();
    return projectKey;
  } catch (error) {
    assertVaultGeneration(generation);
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
  assertVaultGeneration(generation);

  const capabilities = await fetchApiCapabilities();
  if (capabilities.projectVaultKeyInitialization !== true) {
    throw new Error("Keywise API güncellemesi gerekiyor. Güvenli ilk kasa kurulumu bu API sürümünde desteklenmiyor.");
  }
  const company = sessionIdentity?.companyAccount;
  if (company && capabilities.companyVaultProvisioning !== true) {
    throw new Error("Şirket kasasını güvenli biçimde kurmak için Keywise API güncellemesi gerekiyor.");
  }
  assertVaultGeneration(generation);
  const candidateKey = await generateProjectVaultKey();
  assertVaultGeneration(generation);
  const encryptedProjectKey = await wrapProjectVaultKey(candidateKey, profile.publicKey);
  assertVaultGeneration(generation);
  let accepted;
  try {
    const recipients = company ? await fetchProjectVaultInitialization(params.projectId) : [];
    const adminEnvelopes = company ? await Promise.all(recipients.map(async recipient => ({
      ...recipient,
      encryptedProjectKey: await wrapProjectVaultKey(candidateKey, recipient.publicKey),
    }))) : undefined;
    assertVaultGeneration(generation);
    accepted = await saveProjectVaultKey({
      projectId: params.projectId,
      userId: params.userId,
      encryptedProjectKey,
      ...(company && { creatorPublicKey: profile.publicKey, adminEnvelopes }),
    });
  } catch (error) {
    assertVaultGeneration(generation);
    if (!hasStatus(error, 409)) throw error;
    try {
      // A different tab/client may have initialized first. Only use the
      // persisted winner, never this client's losing candidate key.
      accepted = await fetchMyProjectVaultKey(params.projectId);
    } catch (readError) {
      if (isNotFound(readError)) {
        if (error instanceof Error && "code" in error && typeof error.code === "string" && error.code.startsWith("COMPANY_")) {
          throw error;
        }
        throw new Error("Project vault key bulunamadı. Proje yöneticisi bu kullanıcı için key paylaşmalı.");
      }
      throw readError;
    }
  }
  assertVaultGeneration(generation);
  const projectKey = await unwrapProjectVaultKey(accepted.encryptedProjectKey, privateKey);
  assertVaultGeneration(generation);
  projectKeyCache.set(params.projectId, projectKey);
  scheduleVaultIdleReset();
  return projectKey;
}

export async function prepareAdminVaultPromotion(userId: string, prompt?: PromptUnlockPassword) {
  const generation = getVaultGeneration();
  const plan = await fetchAdminVaultPromotion(userId);
  assertVaultGeneration(generation);
  if (plan.projects.length === 0) return plan;
  const { privateKey } = await ensureUnlocked(prompt, generation);
  const projects = await Promise.all(plan.projects.map(async ({ projectId, encryptedProjectKey }) => {
    const key = await unwrapProjectVaultKey(encryptedProjectKey, privateKey);
    assertVaultGeneration(generation);
    return { projectId, encryptedProjectKey: await wrapProjectVaultKey(key, plan.publicKey) };
  }));
  assertVaultGeneration(generation);
  return { publicKey: plan.publicKey, projects };
}

export async function transferLegacyCompanyAdminAccess(prompt?: PromptUnlockPassword): Promise<number> {
  const generation = getVaultGeneration();
  const tasks = await fetchLegacyVaultTransferPlan();
  assertVaultGeneration(generation);
  if (tasks.length === 0) return 0;
  const { privateKey } = await ensureUnlocked(prompt, generation);
  const projects = await Promise.all(tasks.map(async ({ projectId, encryptedProjectKey, recipients }) => {
    const key = await unwrapProjectVaultKey(encryptedProjectKey, privateKey);
    assertVaultGeneration(generation);
    const adminEnvelopes = await Promise.all(recipients.map(async recipient => ({
      ...recipient,
      encryptedProjectKey: await wrapProjectVaultKey(key, recipient.publicKey),
    })));
    return { projectId, adminEnvelopes };
  }));
  assertVaultGeneration(generation);
  await saveLegacyVaultTransfer(projects);
  assertVaultGeneration(generation);
  return projects.length;
}

async function ensureUnlocked(
  promptUnlockPassword?: PromptUnlockPassword,
  generation = getVaultGeneration(),
): Promise<{ profile: VaultProfilePayload; privateKey: CryptoKey }> {
  assertVaultGeneration(generation);
  if (cachedProfile && cachedPrivateKey) {
    return { profile: cachedProfile, privateKey: cachedPrivateKey };
  }
  if (await restoreVaultSession()) {
    assertVaultGeneration(generation);
    return { profile: cachedProfile as VaultProfilePayload, privateKey: cachedPrivateKey as CryptoKey };
  }
  assertVaultGeneration(generation);
  if (!promptUnlockPassword) {
    throw new VaultLockedError();
  }
  const password = await promptUnlockPassword();
  assertVaultGeneration(generation);
  if (!password) {
    throw new VaultLockedError("Vault kilidi açılmadı.");
  }
  await unlockVaultWithPassword(password);
  assertVaultGeneration(generation);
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
    const generation = getVaultGeneration();
    void touchVaultRecord(() => generation === getVaultGeneration());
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

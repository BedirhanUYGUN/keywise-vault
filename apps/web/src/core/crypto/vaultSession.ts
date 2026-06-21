import {
  fetchMyProjectVaultKey,
  fetchProjectVaultMembers,
  fetchVaultProfile,
  saveProjectVaultKey,
  saveVaultProfile,
  type VaultProfileResponse,
} from "@core/api/client";
import { generateProjectVaultKey } from "./vaultCrypto";
import {
  createVaultIdentity,
  unlockVaultIdentity,
  unwrapProjectVaultKey,
  wrapProjectVaultKey,
  type VaultProfilePayload,
} from "./vaultIdentity";

type PromptVaultPassword = () => string | null | Promise<string | null>;

const VAULT_IDLE_TIMEOUT_MS = 15 * 60 * 1_000;

const projectKeyCache = new Map<string, CryptoKey>();
const projectKeyPromises = new Map<string, Promise<CryptoKey>>();
let cachedProfile: VaultProfilePayload | null = null;
let cachedPrivateKey: CryptoKey | null = null;
let idleTimeoutId: number | null = null;

const VAULT_BROADCAST_CHANNEL = "keywise:vault-session";
const vaultBroadcast: BroadcastChannel | null =
  typeof window !== "undefined" && typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel(VAULT_BROADCAST_CHANNEL)
    : null;

function clearLocalVaultState() {
  projectKeyCache.clear();
  projectKeyPromises.clear();
  cachedProfile = null;
  cachedPrivateKey = null;
  if (idleTimeoutId !== null) {
    window.clearTimeout(idleTimeoutId);
    idleTimeoutId = null;
  }
}

export function resetVaultSession() {
  clearLocalVaultState();
  vaultBroadcast?.postMessage({ type: "reset" });
}

if (vaultBroadcast) {
  vaultBroadcast.addEventListener("message", (event) => {
    if (event.data && (event.data as { type?: string }).type === "reset") {
      clearLocalVaultState();
    }
  });
}

export async function getProjectVaultKey(
  params: { projectId: string; userId: string; allowCreate: boolean },
  promptVaultPassword: PromptVaultPassword = defaultPromptVaultPassword,
): Promise<CryptoKey> {
  const cached = projectKeyCache.get(params.projectId);
  if (cached) {
    scheduleVaultIdleReset();
    return cached;
  }

  const inFlight = projectKeyPromises.get(params.projectId);
  if (inFlight) return inFlight;

  const promise = loadProjectVaultKey(params, promptVaultPassword);
  projectKeyPromises.set(params.projectId, promise);
  try {
    return await promise;
  } finally {
    projectKeyPromises.delete(params.projectId);
  }
}

async function loadProjectVaultKey(
  params: { projectId: string; userId: string; allowCreate: boolean },
  promptVaultPassword: PromptVaultPassword,
): Promise<CryptoKey> {
  const { profile, privateKey } = await unlockOrCreateVaultProfile(promptVaultPassword);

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
      throw new Error("Project vault key bulunamadi. Proje yoneticisi bu kullanici icin key paylasmali.");
    }
  }

  const projectKey = await generateProjectVaultKey();
  const encryptedProjectKey = await wrapProjectVaultKey(projectKey, profile.publicKey);
  await saveProjectVaultKey({
    projectId: params.projectId,
    userId: params.userId,
    encryptedProjectKey,
  });
  projectKeyCache.set(params.projectId, projectKey);
  scheduleVaultIdleReset();
  return projectKey;
}

async function unlockOrCreateVaultProfile(
  promptVaultPassword: PromptVaultPassword,
): Promise<{ profile: VaultProfilePayload; privateKey: CryptoKey }> {
  if (cachedProfile && cachedPrivateKey) {
    return { profile: cachedProfile, privateKey: cachedPrivateKey };
  }

  const password = await promptVaultPassword();
  if (!password) {
    throw new Error("Vault sifresi gerekli.");
  }

  const existing = await fetchVaultProfile();
  if (!isConfiguredProfile(existing)) {
    const identity = await createVaultIdentity(password);
    const saved = await saveVaultProfile(identity.profile);
    const profile = toVaultProfile(saved);
    cachedProfile = profile;
    cachedPrivateKey = identity.privateKey;
    scheduleVaultIdleReset();
    return { profile, privateKey: identity.privateKey };
  }

  const profile = toVaultProfile(existing);
  const unlocked = await unlockVaultIdentity(profile, password);
  cachedProfile = profile;
  cachedPrivateKey = unlocked.privateKey;
  scheduleVaultIdleReset();
  return { profile, privateKey: unlocked.privateKey };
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

function defaultPromptVaultPassword(): string | null {
  throw new Error("Vault password prompt UI is not configured.");
}

function scheduleVaultIdleReset() {
  if (typeof window === "undefined") return;
  if (idleTimeoutId !== null) {
    window.clearTimeout(idleTimeoutId);
  }
  idleTimeoutId = window.setTimeout(resetVaultSession, VAULT_IDLE_TIMEOUT_MS);
}

if (typeof window !== "undefined") {
  // beforeunload'da yalnizca yerel durumu temizle; broadcast YAPMA. Aksi halde
  // tek bir sekmeyi kapatmak kardes sekmelere "reset" yollar ve onlarin acik
  // vault'unu kilitler (beklenmedik yeniden sifre istemi). Broadcast reset
  // sadece acik logout / AUTH_UNAUTHORIZED icin saklanir.
  window.addEventListener("beforeunload", clearLocalVaultState);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      scheduleVaultIdleReset();
    }
  });
}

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

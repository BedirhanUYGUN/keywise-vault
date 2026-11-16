import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateProjectVaultKey } from "@core/crypto/vaultCrypto";
import {
  createVaultIdentity,
  createVaultIdentityWithKey,
  deriveCredentialKeys,
  wrapProjectVaultKey,
  unwrapProjectVaultKey,
  type CredentialKeys,
} from "@core/crypto/vaultIdentity";
import {
  configureVaultIdentity,
  establishVaultSession,
  getProjectVaultKey,
  getVaultStatus,
  lockVault,
  migrateLegacyVaultProfile,
  prepareCredentialChange,
  resetVaultSession,
  subscribeVaultStatus,
  VaultLockedError,
} from "@core/crypto/vaultSession";

const mockFetchVaultProfile = vi.fn();
const mockSaveVaultProfile = vi.fn();
const mockFetchMyProjectVaultKey = vi.fn();
const mockSaveProjectVaultKey = vi.fn();
const mockFetchProjectVaultMembers = vi.fn();
const mockFetchApiCapabilities = vi.fn();
const mockInitializationRecipients = vi.fn();

vi.mock("@core/api/client", () => ({
  fetchVaultProfile: (...args: unknown[]) => mockFetchVaultProfile(...args),
  saveVaultProfile: (...args: unknown[]) => mockSaveVaultProfile(...args),
  fetchMyProjectVaultKey: (...args: unknown[]) => mockFetchMyProjectVaultKey(...args),
  saveProjectVaultKey: (...args: unknown[]) => mockSaveProjectVaultKey(...args),
  fetchProjectVaultMembers: (...args: unknown[]) => mockFetchProjectVaultMembers(...args),
  fetchProjectVaultInitialization: (...args: unknown[]) => mockInitializationRecipients(...args),
}));
vi.mock("@core/api/meApi", () => ({
  fetchApiCapabilities: (...args: unknown[]) => mockFetchApiCapabilities(...args),
}));

const EMAIL = "u1@test.com";
const PASSWORD = "Gizli-Sifre-2026!";
let credentials: CredentialKeys;

async function seedUnlockedV2() {
  const identity = await createVaultIdentityWithKey(credentials.vaultKey, credentials.kdf);
  mockFetchVaultProfile.mockResolvedValue({ configured: true, ...identity.profile });
  await establishVaultSession(credentials);
  return identity;
}

describe("vaultSession (zkn-v2)", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.useRealTimers();
    resetVaultSession();
    configureVaultIdentity({ userId: "u1", email: EMAIL });
    credentials = credentials ?? (await deriveCredentialKeys(PASSWORD, EMAIL));
    mockFetchApiCapabilities.mockResolvedValue({ projectVaultKeyInitialization: true });
    mockSaveVaultProfile.mockImplementation((payload) => Promise.resolve({ configured: true, ...payload }));
    mockSaveProjectVaultKey.mockImplementation((payload) =>
      Promise.resolve({
        projectId: payload.projectId,
        userId: payload.userId,
        encryptedProjectKey: payload.encryptedProjectKey,
        updatedAt: new Date().toISOString(),
      }),
    );
  });

  it("reports unconfigured / legacy / unlocked from the server profile", async () => {
    mockFetchVaultProfile.mockResolvedValueOnce({ configured: false });
    await expect(establishVaultSession(credentials)).resolves.toEqual({ kind: "unconfigured" });
    expect(getVaultStatus()).toBe("locked");

    const legacy = await createVaultIdentity("eski vault sifresi");
    mockFetchVaultProfile.mockResolvedValueOnce({ configured: true, ...legacy.profile });
    const legacyResult = await establishVaultSession(credentials);
    expect(legacyResult.kind).toBe("legacy");
    expect(getVaultStatus()).toBe("locked");

    const listener = vi.fn();
    const unsubscribe = subscribeVaultStatus(listener);
    await seedUnlockedV2();
    expect(getVaultStatus()).toBe("unlocked");
    expect(listener).toHaveBeenCalledWith("unlocked");
    unsubscribe();
  });

  it("rejects the wrong password without touching the server profile", async () => {
    const identity = await createVaultIdentityWithKey(credentials.vaultKey, credentials.kdf);
    mockFetchVaultProfile.mockResolvedValue({ configured: true, ...identity.profile });
    const wrong = await deriveCredentialKeys("Yanlis-Sifre-1!", EMAIL);

    await expect(establishVaultSession(wrong)).rejects.toThrow("Vault anahtarı geçersiz");
    expect(mockSaveVaultProfile).not.toHaveBeenCalled();
    expect(getVaultStatus()).toBe("locked");
  });

  it("wraps a project key locally after unlock without any password prompt", async () => {
    await seedUnlockedV2();
    mockFetchMyProjectVaultKey.mockRejectedValue({ status: 404 });

    const key = await getProjectVaultKey({ projectId: "p1", userId: "u1", allowCreate: true });

    expect(key.type).toBe("secret");
    expect(mockSaveProjectVaultKey).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: "p1",
        userId: "u1",
        encryptedProjectKey: expect.objectContaining({ algorithm: "ECDH-ES+A256GCM" }),
      }),
    );
  });

  it("includes the same project key for administrators in the first saved company envelope", async () => {
    configureVaultIdentity({ userId: "u1", email: EMAIL, companyAccount: true });
    const member = await seedUnlockedV2();
    const admin = await createVaultIdentityWithKey(credentials.vaultKey, credentials.kdf);
    mockFetchApiCapabilities.mockResolvedValue({ projectVaultKeyInitialization: true, companyVaultProvisioning: true });
    mockFetchMyProjectVaultKey.mockRejectedValue({ status: 404 });
    mockInitializationRecipients.mockResolvedValue([{ userId: "u2", publicKey: admin.profile.publicKey }]);

    const key = await getProjectVaultKey({ projectId: "company-first", userId: "u1", allowCreate: true });

    const [{ creatorPublicKey, adminEnvelopes }] = mockSaveProjectVaultKey.mock.calls[0];
    expect(creatorPublicKey).toEqual(member.profile.publicKey);
    expect(adminEnvelopes).toHaveLength(1);
    expect(adminEnvelopes[0].userId).toBe("u2");
    const opened = await unwrapProjectVaultKey(adminEnvelopes[0].encryptedProjectKey, admin.privateKey);
    expect(await crypto.subtle.exportKey("raw", opened)).toEqual(await crypto.subtle.exportKey("raw", key));
  });

  it("does not create a new project key when another member already holds a wrapped key", async () => {
    await seedUnlockedV2();
    mockFetchMyProjectVaultKey.mockRejectedValue({ status: 404 });
    mockFetchProjectVaultMembers.mockResolvedValue([
      { userId: "u1", hasProjectKey: false },
      { userId: "u2", hasProjectKey: true },
    ]);

    await expect(
      getProjectVaultKey({ projectId: "p1", userId: "u1", allowCreate: false }),
    ).rejects.toThrow("Project vault key bulunamadı");
    expect(mockSaveProjectVaultKey).not.toHaveBeenCalled();
  });

  it("does not create a new project key when the user cannot list vault members", async () => {
    await seedUnlockedV2();
    mockFetchMyProjectVaultKey.mockRejectedValue({ status: 404 });
    mockFetchProjectVaultMembers.mockRejectedValue({ status: 403 });

    await expect(
      getProjectVaultKey({ projectId: "p1", userId: "u1", allowCreate: false }),
    ).rejects.toThrow("Project vault key bulunamadı");
    expect(mockSaveProjectVaultKey).not.toHaveBeenCalled();
  });

  it("bootstraps the first project key for a manager when no member holds a wrapped key (legacy project)", async () => {
    await seedUnlockedV2();
    mockFetchMyProjectVaultKey.mockRejectedValue({ status: 404 });
    mockFetchProjectVaultMembers.mockResolvedValue([{ userId: "u1", hasProjectKey: false }]);

    const key = await getProjectVaultKey({ projectId: "p1", userId: "u1", allowCreate: false });

    expect(key.type).toBe("secret");
    expect(mockFetchProjectVaultMembers).toHaveBeenCalledWith("p1");
    expect(mockSaveProjectVaultKey).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: "p1", userId: "u1" }),
    );
  });

  it("uses the persisted winner after a concurrent first initialization returns409", async () => {
    const identity = await seedUnlockedV2();
    const winner = await generateProjectVaultKey();
    const envelope = await wrapProjectVaultKey(winner, identity.profile.publicKey);
    mockFetchMyProjectVaultKey.mockRejectedValueOnce({ status: 404 }).mockResolvedValue({ encryptedProjectKey: envelope });
    mockSaveProjectVaultKey.mockRejectedValueOnce({ status: 409 });

    const actual = await getProjectVaultKey({ projectId: "race", userId: "u1", allowCreate: true });
    const expected = await unwrapProjectVaultKey(envelope, identity.privateKey);
    const actualBytes = await crypto.subtle.exportKey("raw", actual);
    const expectedBytes = await crypto.subtle.exportKey("raw", expected);
    expect(new Uint8Array(actualBytes).every((byte, index) => byte === new Uint8Array(expectedBytes)[index])).toBe(true);
    expect(mockSaveProjectVaultKey).toHaveBeenCalledTimes(1);
    expect(mockFetchMyProjectVaultKey).toHaveBeenCalledTimes(2);
  });

  it("reports sharing required when another member won initialization", async () => {
    await seedUnlockedV2();
    mockFetchMyProjectVaultKey.mockRejectedValue({ status: 404 });
    mockSaveProjectVaultKey.mockRejectedValueOnce({ status: 409 });
    await expect(getProjectVaultKey({ projectId: "shared", userId: "u1", allowCreate: true })).rejects.toThrow(/paylaş/);
    expect(mockSaveProjectVaultKey).toHaveBeenCalledTimes(1);
  });

  it("requires a supporting API before first initialization without affecting existing key reads", async () => {
    await seedUnlockedV2();
    mockFetchMyProjectVaultKey.mockRejectedValue({ status: 404 });
    mockFetchApiCapabilities.mockResolvedValue({});
    await expect(getProjectVaultKey({ projectId: "old-api", userId: "u1", allowCreate: true })).rejects.toThrow(/güncelle/);
    expect(mockSaveProjectVaultKey).not.toHaveBeenCalled();
  });

  it("opens an existing envelope without consulting unavailable capabilities", async () => {
    const identity = await seedUnlockedV2();
    const envelope = await wrapProjectVaultKey(await generateProjectVaultKey(), identity.profile.publicKey);
    mockFetchMyProjectVaultKey.mockResolvedValue({ encryptedProjectKey: envelope });
    mockFetchApiCapabilities.mockRejectedValue(new Error("unavailable"));
    const actual = await getProjectVaultKey({ projectId: "legacy-existing", userId: "u1", allowCreate: false });
    expect(actual.type).toBe("secret");
    expect(mockFetchApiCapabilities).not.toHaveBeenCalled();
    expect(mockSaveProjectVaultKey).not.toHaveBeenCalled();
  });

  it("throws VaultLockedError when locked and no unlock prompt is supplied", async () => {
    await expect(
      getProjectVaultKey({ projectId: "p1", userId: "u1", allowCreate: false }),
    ).rejects.toBeInstanceOf(VaultLockedError);
    expect(mockFetchMyProjectVaultKey).not.toHaveBeenCalled();
  });

  it("unlocks with the LOGIN password via the prompt when locked, then reuses the key", async () => {
    const identity = await createVaultIdentityWithKey(credentials.vaultKey, credentials.kdf);
    const projectKey = await generateProjectVaultKey();
    const wrapped = await wrapProjectVaultKey(projectKey, identity.profile.publicKey);
    mockFetchVaultProfile.mockResolvedValue({ configured: true, ...identity.profile });
    mockFetchMyProjectVaultKey.mockResolvedValue({
      projectId: "p1",
      userId: "u1",
      encryptedProjectKey: wrapped,
      updatedAt: new Date().toISOString(),
    });
    const prompt = vi.fn().mockResolvedValue(PASSWORD);

    const first = await getProjectVaultKey({ projectId: "p1", userId: "u1", allowCreate: false }, prompt);
    const second = await getProjectVaultKey({ projectId: "p1", userId: "u1", allowCreate: false }, prompt);

    expect(first).toBe(second);
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(getVaultStatus()).toBe("unlocked");
  });

  it("locks after 8 hours idle and clears cached project keys", async () => {
    vi.useFakeTimers();
    try {
      await seedUnlockedV2();
      mockFetchMyProjectVaultKey.mockRejectedValue({ status: 404 });
      await getProjectVaultKey({ projectId: "p1", userId: "u1", allowCreate: true });
      expect(getVaultStatus()).toBe("unlocked");

      await vi.advanceTimersByTimeAsync(7 * 60 * 60 * 1000);
      expect(getVaultStatus()).toBe("unlocked");
      await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
      expect(getVaultStatus()).toBe("locked");

      await expect(
        getProjectVaultKey({ projectId: "p1", userId: "u1", allowCreate: false }),
      ).rejects.toBeInstanceOf(VaultLockedError);
    } finally {
      vi.useRealTimers();
    }
  });

  it("migrates a legacy profile with the old vault password without saving to the server", async () => {
    const legacy = await createVaultIdentity("eski vault sifresi");
    const projectKey = await generateProjectVaultKey();
    const wrapped = await wrapProjectVaultKey(projectKey, legacy.profile.publicKey);

    const migrated = await migrateLegacyVaultProfile({
      legacyProfile: legacy.profile,
      legacyVaultPassword: "eski vault sifresi",
      credentials,
    });

    expect(mockSaveVaultProfile).not.toHaveBeenCalled();
    expect(migrated.profile.encryptedPrivateKey.scheme).toBe("zkn-v2");
    expect(migrated.profile.publicKey).toEqual(legacy.profile.publicKey);
    expect(migrated.recoveryKey).toMatch(/^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/);

    mockFetchVaultProfile.mockResolvedValue({ configured: true, ...migrated.profile });
    await establishVaultSession(credentials);
    mockFetchMyProjectVaultKey.mockResolvedValue({
      projectId: "p1",
      userId: "u1",
      encryptedProjectKey: wrapped,
      updatedAt: new Date().toISOString(),
    });
    await expect(getProjectVaultKey({ projectId: "p1", userId: "u1", allowCreate: false })).resolves.toBeDefined();

    await expect(
      migrateLegacyVaultProfile({
        legacyProfile: legacy.profile,
        legacyVaultPassword: "yanlis",
        credentials,
      }),
    ).rejects.toThrow("Vault şifresi geçersiz");
  });

  it("prepares a credential change: verifies current password, rewraps for the new one", async () => {
    const identity = await seedUnlockedV2();

    await expect(
      prepareCredentialChange({ currentPassword: "Yanlis-Sifre-1!", newPassword: "Yeni-Sifre-2027!" }),
    ).rejects.toThrow("Vault anahtarı geçersiz");

    const prepared = await prepareCredentialChange({ currentPassword: PASSWORD, newPassword: "Yeni-Sifre-2027!" });
    expect(prepared.currentAuthKey).toBe(credentials.authKey);
    expect(prepared.newAuthKey).not.toBe(credentials.authKey);
    expect(prepared.profile.publicKey).toEqual(identity.profile.publicKey);
    expect(prepared.profile.recoveryEnvelope).toEqual(identity.profile.recoveryEnvelope);
    expect(mockSaveVaultProfile).not.toHaveBeenCalled();
  });

  it("lockVault clears memory and notifies subscribers", async () => {
    await seedUnlockedV2();
    const listener = vi.fn();
    subscribeVaultStatus(listener);
    lockVault();
    expect(getVaultStatus()).toBe("locked");
    expect(listener).toHaveBeenCalledWith("locked");
  });

  it("does not finish an old profile unlock after a lock", async () => {
    const identity = await createVaultIdentityWithKey(credentials.vaultKey, credentials.kdf);
    let resolveProfile!: (value: unknown) => void;
    mockFetchVaultProfile.mockImplementationOnce(() => new Promise((resolve) => { resolveProfile = resolve; }));
    const pending = establishVaultSession(credentials);
    void pending.catch(() => undefined);
    lockVault();
    resolveProfile({ configured: true, ...identity.profile });
    await expect(pending).rejects.toBeInstanceOf(VaultLockedError);
    expect(getVaultStatus()).toBe("locked");
  });

  it("does not cache or return a project key whose read finishes after lock", async () => {
    const identity = await seedUnlockedV2();
    const wrapped = await wrapProjectVaultKey(await generateProjectVaultKey(), identity.profile.publicKey);
    let resolveRead!: (value: unknown) => void;
    let started!: () => void;
    const called = new Promise<void>((resolve) => { started = resolve; });
    mockFetchMyProjectVaultKey.mockImplementationOnce(() => { started(); return new Promise((resolve) => { resolveRead = resolve; }); });
    const pending = getProjectVaultKey({ projectId: "late", userId: "u1", allowCreate: false });
    void pending.catch(() => undefined);
    await called;
    lockVault();
    resolveRead({ encryptedProjectKey: wrapped });
    await expect(pending).rejects.toBeInstanceOf(VaultLockedError);
    await expect(getProjectVaultKey({ projectId: "late", userId: "u1", allowCreate: false })).rejects.toBeInstanceOf(VaultLockedError);
    expect(getVaultStatus()).toBe("locked");
  });

  it("cancels a pending password prompt when another lock arrives", async () => {
    let resolvePassword!: (value: string) => void;
    let started!: () => void;
    const called = new Promise<void>((resolve) => { started = resolve; });
    const prompt = vi.fn(() => { started(); return new Promise<string>((resolve) => { resolvePassword = resolve; }); });
    const pending = getProjectVaultKey({ projectId: "late", userId: "u1", allowCreate: false }, prompt);
    void pending.catch(() => undefined);
    await called;
    lockVault();
    resolvePassword(PASSWORD);
    await expect(pending).rejects.toBeInstanceOf(VaultLockedError);
    expect(mockFetchVaultProfile).not.toHaveBeenCalled();
  });
});

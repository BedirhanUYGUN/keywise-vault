import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateProjectVaultKey, unwrapProjectVaultKey, wrapProjectVaultKey } from "@keywise/crypto";

const mocks = vi.hoisted(() => ({
  projectVaultKey: vi.fn(), saveProjectVaultKey: vi.fn(), loadPrivateKey: vi.fn(), loadSession: vi.fn(), capabilities: vi.fn(),
  me: vi.fn(), projectVaultInitialization: vi.fn(),
}));
vi.mock("../src/session.js", () => ({ ...mocks, saveSession: vi.fn() }));
vi.mock("../src/api.js", () => ({
  ApiError: class extends Error {
    constructor(message: string, public status: number) { super(message); }
  },
  api: mocks,
}));

async function sameKey(first: CryptoKey, second: CryptoKey): Promise<boolean> {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode("public-key-equivalence-check");
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, first, data);
  try {
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, second, encrypted);
    return Buffer.from(decrypted).equals(Buffer.from(data));
  } catch { return false; }
}

describe("project vault initialization integrity", () => {
  let getProjectKey: typeof import("../src/vault.js").getProjectKey;
  let ApiError: typeof import("../src/api.js").ApiError;
  let identity: CryptoKeyPair;
  let publicKey: JsonWebKey;

  beforeEach(async () => {
    vi.resetModules();
    vi.resetAllMocks();
    ({ getProjectKey } = await import("../src/vault.js"));
    ({ ApiError } = await import("../src/api.js"));
    identity = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
    publicKey = await crypto.subtle.exportKey("jwk", identity.publicKey);
    mocks.loadSession.mockReturnValue({ userId: "u1", publicKey });
    mocks.loadPrivateKey.mockResolvedValue(identity.privateKey);
    mocks.capabilities.mockResolvedValue({ projectVaultKeyInitialization: true });
    mocks.saveProjectVaultKey.mockImplementation(async (_slug, _user, encryptedProjectKey) => ({ encryptedProjectKey }));
  });

  it("never initializes a missing key while reading a record", async () => {
    mocks.projectVaultKey.mockRejectedValue(new ApiError("missing", 404));
    await expect(getProjectKey("existing-project")).rejects.toThrow(/paylaş/);
    expect(mocks.saveProjectVaultKey).not.toHaveBeenCalled();
  });

  it("reads an existing envelope without probing a failing legacy capability endpoint", async () => {
    const existing = await generateProjectVaultKey();
    mocks.projectVaultKey.mockResolvedValue({ encryptedProjectKey: await wrapProjectVaultKey(existing, publicKey) });
    mocks.capabilities.mockRejectedValue(new ApiError("unavailable", 503));
    const actual = await getProjectKey("legacy-existing");
    expect(await sameKey(actual, existing)).toBe(true);
    expect(mocks.capabilities).not.toHaveBeenCalled();
    expect(mocks.saveProjectVaultKey).not.toHaveBeenCalled();
  });

  it("shares one initialization between concurrent writes", async () => {
    mocks.projectVaultKey.mockRejectedValue(new ApiError("missing", 404));
    const keys = await Promise.all(Array.from({ length: 4 }, () => getProjectKey("empty-project", { allowCreate: true })));
    expect(mocks.projectVaultKey).toHaveBeenCalledTimes(1);
    expect(mocks.saveProjectVaultKey).toHaveBeenCalledTimes(1);
    expect((await Promise.all(keys.map(key => sameKey(key, keys[0])))).every(Boolean)).toBe(true);
  });

  it("persists a company administrator envelope with the first CLI key", async () => {
    const admin = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
    const adminPublicKey = await crypto.subtle.exportKey("jwk", admin.publicKey);
    mocks.projectVaultKey.mockRejectedValue(new ApiError("missing", 404));
    mocks.capabilities.mockResolvedValue({ projectVaultKeyInitialization: true, companyVaultProvisioning: true });
    mocks.me.mockResolvedValue({ accountType: "company" });
    mocks.projectVaultInitialization.mockResolvedValue([{ userId: "u2", publicKey: adminPublicKey }]);

    const actual = await getProjectKey("company-project", { allowCreate: true });

    const grant = mocks.saveProjectVaultKey.mock.calls[0][3];
    expect(grant.adminEnvelopes[0].userId).toBe("u2");
    const opened = await unwrapProjectVaultKey(grant.adminEnvelopes[0].encryptedProjectKey, admin.privateKey);
    expect(await sameKey(actual, opened)).toBe(true);
  });

  it("unwraps the persisted winning key after another client initializes first", async () => {
    const winner = await generateProjectVaultKey();
    const envelope = await wrapProjectVaultKey(winner, publicKey);
    mocks.projectVaultKey.mockRejectedValueOnce(new ApiError("missing", 404)).mockResolvedValue({ encryptedProjectKey: envelope });
    mocks.saveProjectVaultKey.mockRejectedValueOnce(new ApiError("already initialized", 409));
    const actual = await getProjectKey("race-project", { allowCreate: true });
    expect(await sameKey(actual, winner)).toBe(true);
    expect(mocks.saveProjectVaultKey).toHaveBeenCalledTimes(1);
    expect(mocks.projectVaultKey).toHaveBeenCalledTimes(2);
  });

  it("requires sharing if conflict is followed by a missing own envelope", async () => {
    mocks.projectVaultKey.mockRejectedValue(new ApiError("missing", 404));
    mocks.saveProjectVaultKey.mockRejectedValue(new ApiError("share required", 409));
    await expect(getProjectKey("shared-project", { allowCreate: true })).rejects.toThrow(/paylaş/);
    expect(mocks.saveProjectVaultKey).toHaveBeenCalledTimes(1);
  });

  it("does not cache a failed initialization and permits a later retry", async () => {
    mocks.projectVaultKey.mockRejectedValue(new ApiError("missing", 404));
    mocks.saveProjectVaultKey.mockRejectedValueOnce(new ApiError("temporary", 503));
    await expect(getProjectKey("retry-project", { allowCreate: true })).rejects.toThrow("temporary");
    const actual = await getProjectKey("retry-project", { allowCreate: true });
    expect(actual.type).toBe("secret");
    expect(mocks.saveProjectVaultKey).toHaveBeenCalledTimes(2);
  });

  it.each([false, undefined])("does not initialize against an API without the atomic initialization capability (%s)", async (supported) => {
    mocks.projectVaultKey.mockRejectedValue(new ApiError("missing", 404));
    mocks.capabilities.mockResolvedValue({ projectVaultKeyInitialization: supported });
    await expect(getProjectKey("old-api", { allowCreate: true })).rejects.toThrow(/güncelle/);
    expect(mocks.saveProjectVaultKey).not.toHaveBeenCalled();
  });
});

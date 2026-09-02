import { beforeEach, describe, expect, it, vi } from "vitest";
import { upgradeLegacySecret, upgradeLegacySecrets } from "@core/secrets/upgradeLegacySecret";

const mockFetchLegacyUpgradeValue = vi.fn();
const mockUpdateProjectSecret = vi.fn();
const mockGetProjectVaultKey = vi.fn();
const mockEncryptSecretValue = vi.fn();

vi.mock("@core/api/client", () => ({
  fetchLegacyUpgradeValue: (...args: unknown[]) => mockFetchLegacyUpgradeValue(...args),
  updateProjectSecret: (...args: unknown[]) => mockUpdateProjectSecret(...args),
}));
vi.mock("@core/crypto/vaultSession", () => ({
  getProjectVaultKey: (...args: unknown[]) => mockGetProjectVaultKey(...args),
}));
vi.mock("@core/crypto/vaultCrypto", () => ({
  encryptSecretValue: (...args: unknown[]) => mockEncryptSecretValue(...args),
}));

describe("upgradeLegacySecret", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetProjectVaultKey.mockResolvedValue({ type: "secret" });
    mockFetchLegacyUpgradeValue.mockResolvedValue({ secretId: "s1", projectId: "tbr", keyName: "OLD_KEY", value: "plain" });
    mockEncryptSecretValue.mockResolvedValue({ scheme: "zkn-v1", algorithm: "AES-256-GCM", nonce: "n", ciphertext: "c" });
    mockUpdateProjectSecret.mockResolvedValue({});
  });

  it("fetches the legacy value once, encrypts with the project key and PATCHes only ciphertext", async () => {
    const prompt = vi.fn();
    await upgradeLegacySecret({ id: "s1", projectId: "tbr" }, "u1", prompt);

    expect(mockGetProjectVaultKey).toHaveBeenCalledWith({ projectId: "tbr", userId: "u1", allowCreate: true }, prompt);
    expect(mockFetchLegacyUpgradeValue).toHaveBeenCalledWith("s1");
    expect(mockEncryptSecretValue).toHaveBeenCalledWith("plain", { type: "secret" });
    expect(mockUpdateProjectSecret).toHaveBeenCalledWith({
      secretId: "s1",
      payload: { encryptedValue: expect.objectContaining({ ciphertext: "c" }) },
    });
    expect(JSON.stringify(mockUpdateProjectSecret.mock.calls[0])).not.toContain("plain");
  });

  it("bulk upgrade continues past failures and reports both lists", async () => {
    mockFetchLegacyUpgradeValue
      .mockResolvedValueOnce({ secretId: "s1", projectId: "tbr", keyName: "A", value: "v1" })
      .mockRejectedValueOnce(new Error("409"))
      .mockResolvedValueOnce({ secretId: "s3", projectId: "hub", keyName: "C", value: "v3" });
    const progress = vi.fn();

    const result = await upgradeLegacySecrets(
      [
        { id: "s1", projectId: "tbr", keyName: "A" },
        { id: "s2", projectId: "tbr", keyName: "B" },
        { id: "s3", projectId: "hub", keyName: "C" },
      ],
      "u1",
      undefined,
      progress,
    );

    expect(result.upgraded).toEqual(["A", "C"]);
    expect(result.failed).toEqual([{ keyName: "B", error: "409" }]);
    expect(progress).toHaveBeenLastCalledWith(3, 3);
    expect(mockUpdateProjectSecret).toHaveBeenCalledTimes(2);
  });
});

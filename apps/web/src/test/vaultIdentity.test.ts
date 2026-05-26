import { describe, expect, it } from "vitest";

import { generateProjectVaultKey } from "@core/crypto/vaultCrypto";
import {
  createVaultIdentity,
  unlockVaultIdentity,
  unwrapProjectVaultKey,
  wrapProjectVaultKey,
} from "@core/crypto/vaultIdentity";

describe("vaultIdentity", () => {
  it("protects the user private key with the vault password", async () => {
    const identity = await createVaultIdentity("uzun ve gizli vault sifresi");

    expect(JSON.stringify(identity.profile)).not.toContain('"d":');
    expect(identity.profile.kdf.iterations).toBeGreaterThanOrEqual(600_000);
    await expect(
      unlockVaultIdentity(identity.profile, "uzun ve gizli vault sifresi"),
    ).resolves.toBeDefined();
    await expect(
      unlockVaultIdentity(identity.profile, "yanlis vault sifresi"),
    ).rejects.toThrow("Vault sifresi gecersiz");
  });

  it("wraps a project vault key for a user public key and unwraps it with the private key", async () => {
    const identity = await createVaultIdentity("uzun ve gizli vault sifresi");
    const unlocked = await unlockVaultIdentity(
      identity.profile,
      "uzun ve gizli vault sifresi",
    );
    const projectKey = await generateProjectVaultKey();

    const wrapped = await wrapProjectVaultKey(projectKey, identity.profile.publicKey);
    const unwrapped = await unwrapProjectVaultKey(wrapped, unlocked.privateKey);

    const wrappedAgain = await wrapProjectVaultKey(unwrapped, identity.profile.publicKey);
    expect(wrappedAgain.ciphertext).toEqual(expect.any(String));
    expect(JSON.stringify(wrapped)).not.toContain("CryptoKey");
  });
});

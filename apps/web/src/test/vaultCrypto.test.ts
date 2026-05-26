import { describe, expect, it } from "vitest";

import {
  decryptSecretValue,
  encryptSecretValue,
  generateProjectVaultKey,
} from "@core/crypto/vaultCrypto";

describe("vaultCrypto", () => {
  it("encrypts and decrypts secret values with a project vault key", async () => {
    const key = await generateProjectVaultKey();
    const encrypted = await encryptSecretValue("sk_live_super_sensitive_value", key);

    expect(JSON.stringify(encrypted)).not.toContain("sk_live_super_sensitive_value");
    await expect(decryptSecretValue(encrypted, key)).resolves.toBe(
      "sk_live_super_sensitive_value",
    );
  });

  it("rejects decrypting with a different project vault key", async () => {
    const key = await generateProjectVaultKey();
    const otherKey = await generateProjectVaultKey();
    const encrypted = await encryptSecretValue("prod-secret", key);

    await expect(decryptSecretValue(encrypted, otherKey)).rejects.toThrow(
      "Secret cozulemedi",
    );
  });
});

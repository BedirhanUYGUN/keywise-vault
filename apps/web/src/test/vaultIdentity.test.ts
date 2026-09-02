import { describe, expect, it } from "vitest";

import { generateProjectVaultKey } from "@core/crypto/vaultCrypto";
import {
  createVaultIdentity,
  createVaultIdentityWithKey,
  deriveCredentialKeys,
  formatRecoveryKey,
  generateRecoveryKey,
  isDerivedAuthKey,
  isLegacyVaultProfile,
  isRecoveryKeyShapeValid,
  normalizeRecoveryKey,
  reencryptVaultIdentity,
  rewrapVaultIdentity,
  unlockVaultIdentity,
  unlockVaultIdentityWithKey,
  unlockVaultIdentityWithRecoveryKey,
  unwrapProjectVaultKey,
  wrapProjectVaultKey,
} from "@core/crypto/vaultIdentity";

describe("vaultIdentity (zkn-v1, legacy)", () => {
  it("protects the user private key with the vault password", async () => {
    const identity = await createVaultIdentity("uzun ve gizli vault sifresi");

    expect(JSON.stringify(identity.profile)).not.toContain('"d":');
    expect(identity.profile.kdf.iterations).toBeGreaterThanOrEqual(600_000);
    expect(isLegacyVaultProfile(identity.profile)).toBe(true);
    await expect(
      unlockVaultIdentity(identity.profile, "uzun ve gizli vault sifresi"),
    ).resolves.toBeDefined();
    await expect(
      unlockVaultIdentity(identity.profile, "yanlis vault sifresi"),
    ).rejects.toThrow("Vault şifresi geçersiz");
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

  it("changes the vault password without replacing the identity or losing project keys", async () => {
    const currentPassword = "mevcut uzun vault sifresi";
    const newPassword = "yeni ve uzun vault sifresi";
    const identity = await createVaultIdentity(currentPassword);
    const projectKey = await generateProjectVaultKey();
    const wrapped = await wrapProjectVaultKey(projectKey, identity.profile.publicKey);

    const changedProfile = await reencryptVaultIdentity(
      identity.profile,
      currentPassword,
      newPassword,
    );

    expect(changedProfile.publicKey).toEqual(identity.profile.publicKey);
    await expect(unlockVaultIdentity(changedProfile, currentPassword)).rejects.toThrow(
      "Vault şifresi geçersiz",
    );
    const unlocked = await unlockVaultIdentity(changedProfile, newPassword);
    await expect(unwrapProjectVaultKey(wrapped, unlocked.privateKey)).resolves.toBeDefined();
  });
});

describe("vaultIdentity (zkn-v2, tek sifre modeli)", () => {
  const email = "Bedirhan@Example.com";
  const password = "Gucl u-Sifre-2026!";

  it("derives a deterministic authKey and a distinct vaultKey from the login password", async () => {
    const first = await deriveCredentialKeys(password, email);
    const second = await deriveCredentialKeys(password, "  bedirhan@example.com ");

    expect(first.authKey).toBe(second.authKey);
    expect(isDerivedAuthKey(first.authKey)).toBe(true);
    // authKey vaultKey'i turetmeye yetmez: farkli HKDF etiketleri, vaultKey extractable degil.
    expect(first.vaultKey.extractable).toBe(false);
    expect(first.kdf.salt).toBe(second.kdf.salt);

    const otherUser = await deriveCredentialKeys(password, "other@example.com");
    expect(otherUser.authKey).not.toBe(first.authKey);
    const otherPassword = await deriveCredentialKeys(password + "x", email);
    expect(otherPassword.authKey).not.toBe(first.authKey);
  });

  it("creates a v2 identity that unlocks with the vaultKey and with the recovery key, not with a wrong key", async () => {
    const credentials = await deriveCredentialKeys(password, email);
    const identity = await createVaultIdentityWithKey(credentials.vaultKey, credentials.kdf);

    expect(isLegacyVaultProfile(identity.profile)).toBe(false);
    expect(identity.profile.encryptedPrivateKey.scheme).toBe("zkn-v2");
    expect(identity.profile.recoveryEnvelope?.scheme).toBe("zkn-v2");
    expect(JSON.stringify(identity.profile)).not.toContain('"d":');
    expect(isRecoveryKeyShapeValid(identity.recoveryKey)).toBe(true);
    expect(identity.recoveryKey).toMatch(/^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/);

    const projectKey = await generateProjectVaultKey();
    const wrapped = await wrapProjectVaultKey(projectKey, identity.profile.publicKey);

    const byPassword = await unlockVaultIdentityWithKey(identity.profile, credentials.vaultKey);
    await expect(unwrapProjectVaultKey(wrapped, byPassword.privateKey)).resolves.toBeDefined();

    const byRecovery = await unlockVaultIdentityWithRecoveryKey(
      identity.profile,
      identity.recoveryKey.toLowerCase().replace(/-/g, " "),
    );
    await expect(unwrapProjectVaultKey(wrapped, byRecovery.privateKey)).resolves.toBeDefined();

    const wrong = await deriveCredentialKeys("baska-sifre-Aa1!", email);
    await expect(unlockVaultIdentityWithKey(identity.profile, wrong.vaultKey)).rejects.toThrow(
      "Vault anahtarı geçersiz",
    );
    await expect(
      unlockVaultIdentityWithRecoveryKey(identity.profile, generateRecoveryKey()),
    ).rejects.toThrow("Kurtarma anahtari gecersiz");
  });

  it("rewraps for a new password keeping identity and recovery envelope; can rotate the recovery key", async () => {
    const current = await deriveCredentialKeys(password, email);
    const next = await deriveCredentialKeys("Yeni-Sifre-2027!", email);
    const identity = await createVaultIdentityWithKey(current.vaultKey, current.kdf);
    const projectKey = await generateProjectVaultKey();
    const wrapped = await wrapProjectVaultKey(projectKey, identity.profile.publicKey);

    const changed = await rewrapVaultIdentity(
      identity.privateKey,
      identity.profile.publicKey,
      next.vaultKey,
      next.kdf,
      { recoveryEnvelope: identity.profile.recoveryEnvelope },
    );
    expect(changed.recoveryKey).toBeUndefined();
    expect(changed.profile.publicKey).toEqual(identity.profile.publicKey);
    expect(changed.profile.recoveryEnvelope).toEqual(identity.profile.recoveryEnvelope);
    await expect(unlockVaultIdentityWithKey(changed.profile, current.vaultKey)).rejects.toThrow();
    const unlocked = await unlockVaultIdentityWithKey(changed.profile, next.vaultKey);
    await expect(unwrapProjectVaultKey(wrapped, unlocked.privateKey)).resolves.toBeDefined();
    // Eski kurtarma anahtari yeni profili de acar (envelope korundu).
    await expect(
      unlockVaultIdentityWithRecoveryKey(changed.profile, identity.recoveryKey),
    ).resolves.toBeDefined();

    const rotated = await rewrapVaultIdentity(
      identity.privateKey,
      identity.profile.publicKey,
      next.vaultKey,
      next.kdf,
      { regenerateRecoveryKey: true },
    );
    expect(rotated.recoveryKey).toBeDefined();
    expect(rotated.recoveryKey).not.toBe(identity.recoveryKey);
    await expect(
      unlockVaultIdentityWithRecoveryKey(rotated.profile, identity.recoveryKey),
    ).rejects.toThrow("Kurtarma anahtari gecersiz");
    await expect(
      unlockVaultIdentityWithRecoveryKey(rotated.profile, rotated.recoveryKey as string),
    ).resolves.toBeDefined();
  });

  it("migrates a legacy identity: same key pair, new wrapping, recovery envelope added", async () => {
    const legacy = await createVaultIdentity("eski vault sifresi");
    const projectKey = await generateProjectVaultKey();
    const wrapped = await wrapProjectVaultKey(projectKey, legacy.profile.publicKey);
    const credentials = await deriveCredentialKeys(password, email);

    const { privateKey } = await unlockVaultIdentity(legacy.profile, "eski vault sifresi");
    const migrated = await rewrapVaultIdentity(
      privateKey,
      legacy.profile.publicKey,
      credentials.vaultKey,
      credentials.kdf,
      { regenerateRecoveryKey: true },
    );

    expect(isLegacyVaultProfile(migrated.profile)).toBe(false);
    expect(migrated.profile.publicKey).toEqual(legacy.profile.publicKey);
    const unlocked = await unlockVaultIdentityWithKey(migrated.profile, credentials.vaultKey);
    await expect(unwrapProjectVaultKey(wrapped, unlocked.privateKey)).resolves.toBeDefined();
  });

  it("normalizes and formats recovery keys", () => {
    const key = generateRecoveryKey();
    const raw = normalizeRecoveryKey(key);
    expect(raw).toHaveLength(32);
    expect(formatRecoveryKey(raw.toLowerCase())).toBe(key);
    expect(isRecoveryKeyShapeValid("ABCD-EFGH")).toBe(false);
    // "1" ve "0" base32 alfabesinde yok -> gecersiz (deterministik ornek).
    expect(isRecoveryKeyShapeValid("1" + raw.slice(1))).toBe(false);
    expect(isRecoveryKeyShapeValid("ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ23-4567")).toBe(true);
    expect(isDerivedAuthKey("kw2.short")).toBe(false);
  });
});

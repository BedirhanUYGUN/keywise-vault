const PROFILE_NONCE_BYTES = 12;
const WRAP_NONCE_BYTES = 12;
const KDF_ITERATIONS = 600_000;

// zkn-v2 (ADR-009): tek sifre modeli. Login sifresinden client tarafinda iki
// bagimsiz anahtar turetilir; sunucu yalnizca `authKey`'i gorur, `vaultKey`
// tarayicidan cikmaz. Domain-separation etiketleri asagidaki sabitlerdir;
// degistirilmeleri mevcut profillerin acilamamasi demektir.
const CREDENTIAL_SALT_LABEL = "keywise:credential-salt:v2:";
const AUTH_KEY_INFO = "keywise/auth/v2";
const VAULT_KEY_INFO = "keywise/vault/v2";
const RECOVERY_KEY_INFO = "keywise/recovery/v2";
const RECOVERY_KEY_SALT = "keywise/recovery-salt/v2";
export const AUTH_KEY_PREFIX = "kw2.";
const RECOVERY_KEY_BYTES = 20; // 160 bit -> 32 base32 karakteri -> 8x4 grup
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

type JsonWebKeyObject = JsonWebKey;

// EC P-256 public key icin backend'in (EcP256PublicKey, extra="forbid") kabul
// ettigi tek alan kumesi. WebCrypto exportKey("jwk") ciktiya `ext` ve `key_ops`
// alanlarini da ekler; bunlar gonderilirse Pydantic "extra_forbidden" ile
// reddeder. Bu yardimci sadece kanonik alanlari secer.
type EcP256PublicJwk = {
  kty: string;
  crv: string;
  x: string;
  y: string;
};

function toEcP256PublicJwk(jwk: JsonWebKeyObject): EcP256PublicJwk {
  return {
    kty: jwk.kty as string,
    crv: jwk.crv as string,
    x: jwk.x as string,
    y: jwk.y as string,
  };
}

export type VaultScheme = "zkn-v1" | "zkn-v2";

export type VaultKdfParams = {
  name: "PBKDF2-SHA-256";
  iterations: number;
  salt: string;
};

export type EncryptedPrivateKey = {
  scheme: VaultScheme;
  algorithm: "AES-256-GCM";
  nonce: string;
  ciphertext: string;
};

export type VaultProfilePayload = {
  publicKey: JsonWebKeyObject;
  encryptedPrivateKey: EncryptedPrivateKey;
  kdf: VaultKdfParams;
  // zkn-v2: private key'in kurtarma anahtariyla sarilmis ikinci kopyasi.
  // Sifre unutulunca vault'u bu envelope kurtarir.
  recoveryEnvelope?: EncryptedPrivateKey | null;
};

export type ProjectVaultKeyEnvelope = {
  scheme: "zkn-v1";
  algorithm: "ECDH-ES+A256GCM";
  ephemeralPublicKey: JsonWebKeyObject;
  nonce: string;
  ciphertext: string;
};

export type CredentialKeys = {
  // Sunucuya "sifre" olarak giden turetilmis deger (`kw2.` + base64url).
  authKey: string;
  // Private key'i saran AES-GCM anahtari; extractable=false, tarayicidan cikmaz.
  vaultKey: CryptoKey;
  kdf: VaultKdfParams;
};

export function isLegacyVaultProfile(profile: Pick<VaultProfilePayload, "encryptedPrivateKey">): boolean {
  return profile.encryptedPrivateKey.scheme === "zkn-v1";
}

export function isDerivedAuthKey(value: string): boolean {
  return /^kw2\.[A-Za-z0-9_-]{43}$/.test(value);
}

/**
 * Login sifresi + e-posta -> { authKey, vaultKey }.
 *
 * Salt e-postadan deterministik turetilir; boylece login oncesi sunucudan
 * salt istemeye gerek kalmaz (Bitwarden modeli). E-posta degisirse profil
 * yeniden sarilmali; bu urunde e-posta degistirme akisi yok.
 */
export async function deriveCredentialKeys(password: string, email: string): Promise<CredentialKeys> {
  const salt = await deriveCredentialSalt(email);
  const master = await deriveMasterKey(password, salt, KDF_ITERATIONS);

  const authBits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(new TextEncoder().encode(AUTH_KEY_INFO)),
    },
    master,
    256,
  );
  const vaultKey = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(new TextEncoder().encode(VAULT_KEY_INFO)),
    },
    master,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );

  return {
    authKey: AUTH_KEY_PREFIX + bytesToBase64Url(new Uint8Array(authBits)),
    vaultKey,
    kdf: {
      name: "PBKDF2-SHA-256",
      iterations: KDF_ITERATIONS,
      salt: bytesToBase64Url(salt),
    },
  };
}

/**
 * Yeni bir zkn-v2 vault kimligi olusturur: EC P-256 cift, private key
 * vaultKey ile sarilir, ayrica yeni bir kurtarma anahtariyla ikinci kez
 * sarilir. Kurtarma anahtari yalnizca bu donusle kullaniciya gosterilir.
 */
export async function createVaultIdentityWithKey(
  vaultKey: CryptoKey,
  kdf: VaultKdfParams,
): Promise<{ profile: VaultProfilePayload; privateKey: CryptoKey; recoveryKey: string }> {
  const keyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey"],
  );
  const publicKey = toEcP256PublicJwk(
    (await crypto.subtle.exportKey("jwk", keyPair.publicKey)) as JsonWebKeyObject,
  );
  const rewrapped = await rewrapVaultIdentity(keyPair.privateKey, publicKey, vaultKey, kdf, {
    regenerateRecoveryKey: true,
  });
  return {
    profile: rewrapped.profile,
    privateKey: keyPair.privateKey,
    recoveryKey: rewrapped.recoveryKey as string,
  };
}

export async function unlockVaultIdentityWithKey(
  profile: VaultProfilePayload,
  vaultKey: CryptoKey,
): Promise<{ privateKey: CryptoKey }> {
  if (isLegacyVaultProfile(profile)) {
    throw new Error("Vault profili eski surumde; migrasyon gerekli.");
  }
  try {
    return { privateKey: await decryptPrivateKey(profile.encryptedPrivateKey, vaultKey) };
  } catch {
    throw new Error("Vault anahtari gecersiz.");
  }
}

export async function unlockVaultIdentityWithRecoveryKey(
  profile: VaultProfilePayload,
  recoveryKey: string,
): Promise<{ privateKey: CryptoKey }> {
  if (!profile.recoveryEnvelope) {
    throw new Error("Bu vault icin kurtarma anahtari tanimli degil.");
  }
  let wrappingKey: CryptoKey;
  try {
    wrappingKey = await deriveRecoveryWrapKey(recoveryKey);
  } catch {
    throw new Error("Kurtarma anahtari gecersiz.");
  }
  try {
    return { privateKey: await decryptPrivateKey(profile.recoveryEnvelope, wrappingKey) };
  } catch {
    throw new Error("Kurtarma anahtari gecersiz.");
  }
}

/**
 * Bilinen bir private key'i yeni vaultKey ile yeniden sarar. Mevcut
 * recoveryEnvelope korunabilir (sifre degisikligi) veya yeni kurtarma
 * anahtari uretilebilir (ilk kurulum, kurtarma anahtari yenileme,
 * kurtarma ile sifirlama).
 */
export async function rewrapVaultIdentity(
  privateKey: CryptoKey,
  publicKey: JsonWebKeyObject,
  vaultKey: CryptoKey,
  kdf: VaultKdfParams,
  options: { recoveryEnvelope?: EncryptedPrivateKey | null; regenerateRecoveryKey?: boolean } = {},
): Promise<{ profile: VaultProfilePayload; recoveryKey?: string }> {
  const privateJwk = await crypto.subtle.exportKey("jwk", privateKey);
  const encryptedPrivateKey = await encryptPrivateKeyWithKey(privateJwk, vaultKey);

  let recoveryEnvelope = options.recoveryEnvelope ?? null;
  let recoveryKey: string | undefined;
  if (options.regenerateRecoveryKey || !recoveryEnvelope) {
    recoveryKey = generateRecoveryKey();
    const recoveryWrapKey = await deriveRecoveryWrapKey(recoveryKey);
    recoveryEnvelope = await encryptPrivateKeyWithKey(privateJwk, recoveryWrapKey);
  }

  return {
    profile: {
      publicKey: toEcP256PublicJwk(publicKey),
      encryptedPrivateKey,
      kdf,
      recoveryEnvelope,
    },
    recoveryKey,
  };
}

// ---- Kurtarma anahtari ------------------------------------------------

export function generateRecoveryKey(): string {
  const bytes = randomBytes(RECOVERY_KEY_BYTES);
  return formatRecoveryKey(bytesToBase32(bytes));
}

/** Kullanici girdisini normalize eder: bosluk/tire atilir, buyuk harfe cevrilir. */
export function normalizeRecoveryKey(value: string): string {
  return value.replace(/[\s-]/g, "").toUpperCase();
}

/** 32 karakteri "XXXX-XXXX-..." bicimine getirir. */
export function formatRecoveryKey(value: string): string {
  const normalized = normalizeRecoveryKey(value);
  return normalized.match(/.{1,4}/g)?.join("-") ?? normalized;
}

export function isRecoveryKeyShapeValid(value: string): boolean {
  const normalized = normalizeRecoveryKey(value);
  return normalized.length === 32 && /^[A-Z2-7]+$/.test(normalized);
}

async function deriveRecoveryWrapKey(recoveryKey: string): Promise<CryptoKey> {
  const normalized = normalizeRecoveryKey(recoveryKey);
  if (!isRecoveryKeyShapeValid(normalized)) {
    throw new Error("Kurtarma anahtari bicimi gecersiz.");
  }
  const raw = base32ToBytes(normalized);
  const material = await crypto.subtle.importKey("raw", toArrayBuffer(raw), "HKDF", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: toArrayBuffer(new TextEncoder().encode(RECOVERY_KEY_SALT)),
      info: toArrayBuffer(new TextEncoder().encode(RECOVERY_KEY_INFO)),
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

// ---- zkn-v1 (legacy, yalnizca migrasyon icin) ---------------------------

export async function createVaultIdentity(vaultPassword: string): Promise<{
  profile: VaultProfilePayload;
  privateKey: CryptoKey;
}> {
  const keyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey"],
  );
  const publicKey = toEcP256PublicJwk(
    (await crypto.subtle.exportKey("jwk", keyPair.publicKey)) as JsonWebKeyObject,
  );
  const privateJwk = await crypto.subtle.exportKey("jwk", keyPair.privateKey);
  const encrypted = await encryptPrivateKey(privateJwk, vaultPassword);

  return {
    profile: {
      publicKey,
      ...encrypted,
    },
    privateKey: keyPair.privateKey,
  };
}

export async function unlockVaultIdentity(
  profile: VaultProfilePayload,
  vaultPassword: string,
): Promise<{ privateKey: CryptoKey }> {
  try {
    const salt = base64UrlToBytes(profile.kdf.salt);
    const wrappingKey = await deriveVaultPasswordKey(
      vaultPassword,
      salt,
      profile.kdf.iterations,
    );
    return { privateKey: await decryptPrivateKey(profile.encryptedPrivateKey, wrappingKey) };
  } catch {
    throw new Error("Vault sifresi gecersiz.");
  }
}

export async function reencryptVaultIdentity(
  profile: VaultProfilePayload,
  currentPassword: string,
  newPassword: string,
): Promise<VaultProfilePayload> {
  const { privateKey } = await unlockVaultIdentity(profile, currentPassword);
  const privateJwk = await crypto.subtle.exportKey("jwk", privateKey);
  const encrypted = await encryptPrivateKey(privateJwk, newPassword);

  return {
    publicKey: profile.publicKey,
    ...encrypted,
  };
}

// ---- Project key wrap/unwrap (surumden bagimsiz) --------------------------

export async function wrapProjectVaultKey(
  projectKey: CryptoKey,
  recipientPublicKey: JsonWebKeyObject,
): Promise<ProjectVaultKeyEnvelope> {
  const publicKey = await crypto.subtle.importKey(
    "jwk",
    recipientPublicKey,
    { name: "ECDH", namedCurve: "P-256" },
    true,
    [],
  );
  const ephemeral = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey"],
  );
  const wrapKey = await deriveProjectWrapKey(ephemeral.privateKey, publicKey);
  const nonce = randomBytes(WRAP_NONCE_BYTES);
  const rawProjectKey = await crypto.subtle.exportKey("raw", projectKey);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(nonce) },
    wrapKey,
    rawProjectKey,
  );

  return {
    scheme: "zkn-v1",
    algorithm: "ECDH-ES+A256GCM",
    ephemeralPublicKey: toEcP256PublicJwk(
      (await crypto.subtle.exportKey("jwk", ephemeral.publicKey)) as JsonWebKeyObject,
    ),
    nonce: bytesToBase64Url(nonce),
    ciphertext: bytesToBase64Url(new Uint8Array(ciphertext)),
  };
}

export async function unwrapProjectVaultKey(
  envelope: ProjectVaultKeyEnvelope,
  privateKey: CryptoKey,
): Promise<CryptoKey> {
  try {
    const ephemeralPublicKey = await crypto.subtle.importKey(
      "jwk",
      envelope.ephemeralPublicKey,
      { name: "ECDH", namedCurve: "P-256" },
      true,
      [],
    );
    const wrapKey = await deriveProjectWrapKey(privateKey, ephemeralPublicKey);
    const rawProjectKey = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: toArrayBuffer(base64UrlToBytes(envelope.nonce)) },
      wrapKey,
      toArrayBuffer(base64UrlToBytes(envelope.ciphertext)),
    );
    return crypto.subtle.importKey(
      "raw",
      rawProjectKey,
      { name: "AES-GCM", length: 256 },
      true,
      ["encrypt", "decrypt"],
    );
  } catch {
    throw new Error("Project key cozulemedi.");
  }
}

// ---- Ic yardimcilar --------------------------------------------------

async function deriveCredentialSalt(email: string): Promise<Uint8Array> {
  const normalized = email.trim().toLowerCase();
  const digest = await crypto.subtle.digest(
    "SHA-256",
    toArrayBuffer(new TextEncoder().encode(CREDENTIAL_SALT_LABEL + normalized)),
  );
  return new Uint8Array(digest);
}

async function deriveMasterKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(new TextEncoder().encode(password)),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const masterBits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: toArrayBuffer(salt), iterations },
    material,
    256,
  );
  return crypto.subtle.importKey("raw", masterBits, "HKDF", false, ["deriveBits", "deriveKey"]);
}

async function deriveVaultPasswordKey(
  vaultPassword: string,
  salt: Uint8Array,
  iterations = KDF_ITERATIONS,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(new TextEncoder().encode(vaultPassword)),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: toArrayBuffer(salt), iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function encryptPrivateKey(
  privateJwk: JsonWebKeyObject,
  vaultPassword: string,
): Promise<Pick<VaultProfilePayload, "encryptedPrivateKey" | "kdf">> {
  const salt = randomBytes(16);
  const wrappingKey = await deriveVaultPasswordKey(vaultPassword, salt);
  const encryptedPrivateKey = await encryptPrivateKeyWithKey(privateJwk, wrappingKey, "zkn-v1");
  return {
    encryptedPrivateKey,
    kdf: {
      name: "PBKDF2-SHA-256",
      iterations: KDF_ITERATIONS,
      salt: bytesToBase64Url(salt),
    },
  };
}

async function encryptPrivateKeyWithKey(
  privateJwk: JsonWebKeyObject,
  wrappingKey: CryptoKey,
  scheme: VaultScheme = "zkn-v2",
): Promise<EncryptedPrivateKey> {
  const nonce = randomBytes(PROFILE_NONCE_BYTES);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(nonce) },
    wrappingKey,
    toArrayBuffer(new TextEncoder().encode(JSON.stringify(privateJwk))),
  );
  return {
    scheme,
    algorithm: "AES-256-GCM",
    nonce: bytesToBase64Url(nonce),
    ciphertext: bytesToBase64Url(new Uint8Array(ciphertext)),
  };
}

async function decryptPrivateKey(
  envelope: EncryptedPrivateKey,
  wrappingKey: CryptoKey,
): Promise<CryptoKey> {
  const privateJwkBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(base64UrlToBytes(envelope.nonce)) },
    wrappingKey,
    toArrayBuffer(base64UrlToBytes(envelope.ciphertext)),
  );
  const privateJwk = JSON.parse(new TextDecoder().decode(privateJwkBuffer));
  return crypto.subtle.importKey(
    "jwk",
    privateJwk,
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey"],
  );
}

function deriveProjectWrapKey(
  privateKey: CryptoKey,
  publicKey: CryptoKey,
): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    { name: "ECDH", public: publicKey },
    privateKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(
    Math.ceil(value.length / 4) * 4,
    "=",
  );
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function bytesToBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32ToBytes(value: string): Uint8Array {
  let bits = 0;
  let acc = 0;
  const out: number[] = [];
  for (const char of value) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index < 0) throw new Error("Gecersiz base32 karakteri.");
    acc = (acc << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((acc >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

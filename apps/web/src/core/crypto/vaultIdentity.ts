const PROFILE_NONCE_BYTES = 12;
const WRAP_NONCE_BYTES = 12;
const KDF_ITERATIONS = 600_000;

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

export type VaultKdfParams = {
  name: "PBKDF2-SHA-256";
  iterations: number;
  salt: string;
};

export type EncryptedPrivateKey = {
  scheme: "zkn-v1";
  algorithm: "AES-256-GCM";
  nonce: string;
  ciphertext: string;
};

export type VaultProfilePayload = {
  publicKey: JsonWebKeyObject;
  encryptedPrivateKey: EncryptedPrivateKey;
  kdf: VaultKdfParams;
};

export type ProjectVaultKeyEnvelope = {
  scheme: "zkn-v1";
  algorithm: "ECDH-ES+A256GCM";
  ephemeralPublicKey: JsonWebKeyObject;
  nonce: string;
  ciphertext: string;
};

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
  const salt = randomBytes(16);
  const nonce = randomBytes(PROFILE_NONCE_BYTES);
  const wrappingKey = await deriveVaultPasswordKey(vaultPassword, salt);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(nonce) },
    wrappingKey,
    toArrayBuffer(new TextEncoder().encode(JSON.stringify(privateJwk))),
  );

  return {
    profile: {
      publicKey,
      encryptedPrivateKey: {
        scheme: "zkn-v1",
        algorithm: "AES-256-GCM",
        nonce: bytesToBase64Url(nonce),
        ciphertext: bytesToBase64Url(new Uint8Array(ciphertext)),
      },
      kdf: {
        name: "PBKDF2-SHA-256",
        iterations: KDF_ITERATIONS,
        salt: bytesToBase64Url(salt),
      },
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
    const nonce = base64UrlToBytes(profile.encryptedPrivateKey.nonce);
    const ciphertext = base64UrlToBytes(profile.encryptedPrivateKey.ciphertext);
    const wrappingKey = await deriveVaultPasswordKey(
      vaultPassword,
      salt,
      profile.kdf.iterations,
    );
    const privateJwkBuffer = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: toArrayBuffer(nonce) },
      wrappingKey,
      toArrayBuffer(ciphertext),
    );
    const privateJwk = JSON.parse(new TextDecoder().decode(privateJwkBuffer));
    const privateKey = await crypto.subtle.importKey(
      "jwk",
      privateJwk,
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveKey"],
    );
    return { privateKey };
  } catch {
    throw new Error("Vault sifresi gecersiz.");
  }
}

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

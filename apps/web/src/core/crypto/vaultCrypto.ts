import type { EncryptedSecretValue } from "@core/types";

const NONCE_BYTES = 12;

export async function generateProjectVaultKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
}

export async function encryptSecretValue(
  value: string,
  projectKey: CryptoKey,
): Promise<EncryptedSecretValue> {
  const nonce = randomBytes(NONCE_BYTES);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(nonce) },
    projectKey,
    toArrayBuffer(new TextEncoder().encode(value)),
  );

  return {
    scheme: "zkn-v1",
    algorithm: "AES-256-GCM",
    nonce: bytesToBase64Url(nonce),
    ciphertext: bytesToBase64Url(new Uint8Array(ciphertext)),
  };
}

export async function decryptSecretValue(
  encryptedValue: EncryptedSecretValue,
  projectKey: CryptoKey,
): Promise<string> {
  if (
    encryptedValue.scheme !== "zkn-v1" ||
    encryptedValue.algorithm !== "AES-256-GCM"
  ) {
    throw new Error("Desteklenmeyen secret sifreleme formati.");
  }

  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: toArrayBuffer(base64UrlToBytes(encryptedValue.nonce)) },
      projectKey,
      toArrayBuffer(base64UrlToBytes(encryptedValue.ciphertext)),
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    throw new Error("Secret cozulemedi.");
  }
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

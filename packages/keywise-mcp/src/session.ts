/**
 * Oturum saklama (ADR-009'un CLI karsiligi).
 *
 * - Access/refresh token + kullanicinin PRIVATE KEY'i (JWK) diskte yalnizca
 *   rastgele bir cihaz anahtariyla AES-GCM sarili durur.
 * - Cihaz anahtari OS keychain'de (Windows Credential Manager / macOS Keychain /
 *   libsecret). Keychain yoksa 0600 izinli dosyaya duser ve uyarir.
 * - Login sifresi ve vaultKey HIC yazilmaz; `kw logout` her seyi siler.
 */
import fs from "node:fs";
import path from "node:path";
import { configDir } from "./config.js";

const SESSION_FILE = () => path.join(configDir(), "session.json");
const DEVICE_KEY_FILE = () => path.join(configDir(), "device.key");
const KEYRING_SERVICE = "keywise";
const KEYRING_ACCOUNT = "device-key";

export type StoredSession = {
  email: string;
  userId: string;
  accessToken: string;
  refreshToken: string;
  publicKey: JsonWebKey;
  // private key JWK, cihaz anahtariyla sarili
  wrapped: { nonce: string; ciphertext: string };
  savedAt: string;
};

type KeyringEntry = { getPassword(): string | null; setPassword(p: string): void; deletePassword(): boolean };

async function keyringEntry(): Promise<KeyringEntry | null> {
  try {
    const mod = (await import("@napi-rs/keyring")) as unknown as {
      Entry: new (service: string, account: string) => KeyringEntry;
    };
    return new mod.Entry(KEYRING_SERVICE, KEYRING_ACCOUNT);
  } catch {
    return null;
  }
}

async function loadOrCreateDeviceKey(create: boolean): Promise<CryptoKey | null> {
  let raw: string | null = null;
  const entry = await keyringEntry();
  if (entry) {
    try {
      raw = entry.getPassword();
    } catch {
      raw = null;
    }
  }
  if (!raw && fs.existsSync(DEVICE_KEY_FILE())) {
    raw = fs.readFileSync(DEVICE_KEY_FILE(), "utf8").trim();
  }
  if (!raw) {
    if (!create) return null;
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    raw = Buffer.from(bytes).toString("base64");
    let stored = false;
    if (entry) {
      try {
        entry.setPassword(raw);
        stored = true;
      } catch {
        stored = false;
      }
    }
    if (!stored) {
      fs.writeFileSync(DEVICE_KEY_FILE(), raw, { mode: 0o600 });
      process.stderr.write("uyari: OS keychain kullanilamadi; cihaz anahtari 0600 izinli dosyada tutuluyor.\n");
    }
  }
  return crypto.subtle.importKey("raw", Buffer.from(raw, "base64"), { name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
}

export async function saveSession(params: {
  email: string;
  userId: string;
  accessToken: string;
  refreshToken: string;
  publicKey: JsonWebKey;
  privateKey: CryptoKey;
}): Promise<void> {
  const deviceKey = (await loadOrCreateDeviceKey(true)) as CryptoKey;
  const jwk = await crypto.subtle.exportKey("jwk", params.privateKey);
  const nonce = new Uint8Array(12);
  crypto.getRandomValues(nonce);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce },
    deviceKey,
    new TextEncoder().encode(JSON.stringify(jwk)),
  );
  const session: StoredSession = {
    email: params.email,
    userId: params.userId,
    accessToken: params.accessToken,
    refreshToken: params.refreshToken,
    publicKey: params.publicKey,
    wrapped: { nonce: Buffer.from(nonce).toString("base64"), ciphertext: Buffer.from(ct).toString("base64") },
    savedAt: new Date().toISOString(),
  };
  fs.writeFileSync(SESSION_FILE(), JSON.stringify(session, null, 2) + "\n", { mode: 0o600 });
}

export function loadSession(): StoredSession | null {
  try {
    return JSON.parse(fs.readFileSync(SESSION_FILE(), "utf8")) as StoredSession;
  } catch {
    return null;
  }
}

export function updateTokens(accessToken: string, refreshToken: string): void {
  const s = loadSession();
  if (!s) return;
  s.accessToken = accessToken;
  s.refreshToken = refreshToken;
  fs.writeFileSync(SESSION_FILE(), JSON.stringify(s, null, 2) + "\n", { mode: 0o600 });
}

export async function loadPrivateKey(): Promise<CryptoKey> {
  const s = loadSession();
  if (!s) throw new Error("Oturum yok. Once `kw login` calistirin.");
  const deviceKey = await loadOrCreateDeviceKey(false);
  if (!deviceKey) throw new Error("Cihaz anahtari bulunamadi. `kw login` ile yeniden giris yapin.");
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(s.wrapped.nonce, "base64") },
    deviceKey,
    Buffer.from(s.wrapped.ciphertext, "base64"),
  );
  const jwk = JSON.parse(new TextDecoder().decode(pt)) as JsonWebKey;
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
}

export async function clearSession(): Promise<void> {
  for (const f of [SESSION_FILE(), DEVICE_KEY_FILE()]) {
    try {
      fs.rmSync(f, { force: true });
    } catch {
      // yoksa sorun degil
    }
  }
  const entry = await keyringEntry();
  if (entry) {
    try {
      entry.deletePassword();
    } catch {
      // keychain'de kayit yoksa sorun degil
    }
  }
}

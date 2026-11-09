/**
 * Vault oturumunun cihazda kalicilastirilmasi (ADR-009, "B modeli").
 *
 * IndexedDB'de tutulan tek kayit:
 *   - deviceKey: extractable=false AES-GCM CryptoKey. WebCrypto bu anahtarin
 *     ham bytes'ini hic kimseye vermez; XSS kodu depodan anahtari OKUYAMAZ,
 *     yalnizca sayfa acikken decrypt icin kullanabilir.
 *   - wrapped: user private key JWK'sinin deviceKey ile sifreli hali.
 *   - lastActivity: idle kilidi icin.
 *
 * Depoda ne vaultKey ne login sifresi ne de plaintext secret bulunur.
 * IndexedDB yoksa (eski tarayici, test ortami) tum fonksiyonlar sessizce
 * "yok" doner ve vault yalnizca bellekte yasar.
 */

const DB_NAME = "keywise-vault";
const DB_VERSION = 1;
const STORE_NAME = "session";
const RECORD_ID = "current";
const NONCE_BYTES = 12;

export type PersistedVaultRecord = {
  id: typeof RECORD_ID;
  userId: string;
  deviceKey: CryptoKey;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
  publicKey: JsonWebKey;
  savedAt: number;
  lastActivity: number;
};

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined" && indexedDB !== null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB açılamadı."));
    request.onblocked = () => reject(new Error("IndexedDB bloklandi."));
  });
}

function runTx<T>(
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode);
        let request: IDBRequest<T>;
        try {
          request = op(tx.objectStore(STORE_NAME));
        } catch (error) {
          tx.abort();
          db.close();
          reject(error);
          return;
        }
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error("IndexedDB işlemi başarısız."));
        tx.oncomplete = () => db.close();
        tx.onabort = () => db.close();
      }),
  );
}

export async function persistVaultRecord(params: {
  userId: string;
  privateKey: CryptoKey;
  publicKey: JsonWebKey;
}, isCurrent: () => boolean = () => true): Promise<boolean> {
  if (!hasIndexedDb() || !isCurrent()) return false;
  try {
    const deviceKey = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    const privateJwk = await crypto.subtle.exportKey("jwk", params.privateKey);
    const nonce = new Uint8Array(NONCE_BYTES);
    crypto.getRandomValues(nonce);
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(nonce) },
      deviceKey,
      toArrayBuffer(new TextEncoder().encode(JSON.stringify(privateJwk))),
    );
    const now = Date.now();
    const record: PersistedVaultRecord = {
      id: RECORD_ID,
      userId: params.userId,
      deviceKey,
      nonce,
      ciphertext: new Uint8Array(ciphertext),
      publicKey: params.publicKey,
      savedAt: now,
      lastActivity: now,
    };
    if (!isCurrent()) return false;
    await runTx("readwrite", (store) => {
      if (!isCurrent()) throw new Error("Vault işlemi iptal edildi.");
      return store.put(record);
    });
    return true;
  } catch {
    return false;
  }
}

export async function readVaultRecord(userId: string): Promise<PersistedVaultRecord | null> {
  if (!hasIndexedDb()) return null;
  try {
    const record = (await runTx("readonly", (store) => store.get(RECORD_ID))) as
      | PersistedVaultRecord
      | undefined;
    if (!record || record.userId !== userId) return null;
    return record;
  } catch {
    return null;
  }
}

export async function decryptVaultRecord(record: PersistedVaultRecord): Promise<CryptoKey> {
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(record.nonce) },
    record.deviceKey,
    toArrayBuffer(record.ciphertext),
  );
  const privateJwk = JSON.parse(new TextDecoder().decode(plaintext));
  return crypto.subtle.importKey(
    "jwk",
    privateJwk,
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey"],
  );
}

export async function touchVaultRecord(isCurrent: () => boolean = () => true): Promise<void> {
  if (!hasIndexedDb() || !isCurrent()) return;
  try {
    const record = (await runTx("readonly", (store) => store.get(RECORD_ID))) as
      | PersistedVaultRecord
      | undefined;
    if (!record || !isCurrent()) return;
    record.lastActivity = Date.now();
    await runTx("readwrite", (store) => {
      if (!isCurrent()) throw new Error("Vault işlemi iptal edildi.");
      return store.put(record);
    });
  } catch {
    // Kalicilik en-iyi-caba; hata vault'u kilitlemez.
  }
}

export async function clearVaultRecord(): Promise<void> {
  if (!hasIndexedDb()) return;
  try {
    await runTx("readwrite", (store) => store.delete(RECORD_ID));
  } catch {
    // Silinemezse bir sonraki restore userId/idle kontrolunde duser.
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

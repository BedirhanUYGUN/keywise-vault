/**
 * Dosya sirlari icin tarayici tarafi yardimcilari (Kapsam genisletme plani Adim 3).
 *
 * Dosya diskten okunur, base64'e cevrilir ve zarfa girer; sifreleme her zamanki
 * gibi `encryptSecretValue` ile bu cihazda yapilir. Sunucu yine opak bir
 * ciphertext gorur.
 */
import {
  encodeFileSecret,
  MAX_FILE_SECRET_BYTES,
  type FileSecretContent,
} from "@core/secrets/secretFields";
import { assertVaultGeneration, getVaultGeneration } from "@core/crypto/vaultLifecycle";

/** Bayti okunabilir birime cevirir (12,3 KB gibi). */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function bytesToBase64(bytes: Uint8Array): string {
  // Buyuk dosyalarda `String.fromCharCode(...bytes)` yigin tasmasi yapar;
  // parca parca cevrilir.
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Secilen dosyayi sifrelenmeye hazir zarf dizesine cevirir. */
export async function readFileAsSecretValue(file: File): Promise<string> {
  const generation = getVaultGeneration();
  if (file.size > MAX_FILE_SECRET_BYTES) {
    throw new Error(
      `Dosya çok büyük (${formatFileSize(file.size)}). Sınır ${formatFileSize(MAX_FILE_SECRET_BYTES)}.`,
    );
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  assertVaultGeneration(generation);
  return encodeFileSecret({
    name: file.name,
    mime: file.type,
    size: file.size,
    data: bytesToBase64(bytes),
  });
}

/** Cozulmus dosya sirrini kullanicinin diskine indirir. */
export function downloadFileSecret(file: FileSecretContent): void {
  const blob = new Blob([base64ToBytes(file.data) as unknown as BlobPart], { type: file.mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

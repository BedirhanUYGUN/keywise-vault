import { fetchLegacyUpgradeValue, updateProjectSecret } from "@core/api/client";
import { encryptSecretValue } from "@core/crypto/vaultCrypto";
import { getProjectVaultKey, type PromptUnlockPassword } from "@core/crypto/vaultSession";
import type { Secret } from "@core/types";

/**
 * Eski (backend) formattaki bir kaydi zero-knowledge (client) formata tasir:
 * sunucudan degeri bir kez alir, proje anahtariyla tarayicida sifreler, PATCH eder.
 * Deger yalnizca bu fonksiyonun icinde yasar.
 */
export async function upgradeLegacySecret(
  secret: Pick<Secret, "id" | "projectId">,
  userId: string,
  promptUnlockPassword?: PromptUnlockPassword,
): Promise<void> {
  const projectKey = await getProjectVaultKey(
    { projectId: secret.projectId, userId, allowCreate: true },
    promptUnlockPassword,
  );
  const legacy = await fetchLegacyUpgradeValue(secret.id);
  const encryptedValue = await encryptSecretValue(legacy.value, projectKey);
  await updateProjectSecret({ secretId: secret.id, payload: { encryptedValue } });
}

/** Birden fazla kaydi sirayla yukseltir; hatali olanlari atlayip raporlar. */
export async function upgradeLegacySecrets(
  secrets: Array<Pick<Secret, "id" | "projectId" | "keyName">>,
  userId: string,
  promptUnlockPassword?: PromptUnlockPassword,
  onProgress?: (done: number, total: number) => void,
): Promise<{ upgraded: string[]; failed: Array<{ keyName: string; error: string }> }> {
  const upgraded: string[] = [];
  const failed: Array<{ keyName: string; error: string }> = [];
  let done = 0;
  for (const secret of secrets) {
    try {
      await upgradeLegacySecret(secret, userId, promptUnlockPassword);
      upgraded.push(secret.keyName);
    } catch (error) {
      failed.push({ keyName: secret.keyName, error: error instanceof Error ? error.message : String(error) });
    }
    done += 1;
    onProgress?.(done, secrets.length);
  }
  return { upgraded, failed };
}

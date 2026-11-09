import { useCallback } from "react";
import { revealSecretValue, trackCopyEvent } from "@core/api/client";
import { useAuth } from "@core/auth/AuthContext";
import { decryptSecretValue } from "@core/crypto/vaultCrypto";
import { getProjectVaultKey } from "@core/crypto/vaultSession";
import { assertVaultGeneration, getVaultGeneration } from "@core/crypto/vaultLifecycle";
import type { Secret } from "@core/types";
import { useAppUi } from "@core/ui/AppUiContext";

export const LEGACY_SECRET_MESSAGE =
  "Bu kayıt eski şifreleme formatında. Projeler ekranında Düzenle ile değeri tekrar kaydedin.";

/**
 * Bir secret'in degerini client tarafinda cozup panoya kopyalar (palet +
 * liste icin ortak). Vault kilitliyse `promptUnlockPassword` ile login
 * sifresi istenir; sifre sunucuya gitmez.
 */
export function useSecretClipboard(promptUnlockPassword: () => Promise<string | null>) {
  const { user } = useAuth();
  const { copyWithTimer } = useAppUi();

  const readValue = useCallback(
    async (secret: Pick<Secret, "id">) => {
      const generation = getVaultGeneration();
      const revealed = await revealSecretValue({ secretId: secret.id });
      assertVaultGeneration(generation);
      if (revealed.encryptionMode === "client" && revealed.encryptedValue) {
        const projectKey = await getProjectVaultKey(
          { projectId: revealed.projectId, userId: user?.id ?? "", allowCreate: false },
          promptUnlockPassword,
        );
        assertVaultGeneration(generation);
        const value = await decryptSecretValue(revealed.encryptedValue, projectKey);
        assertVaultGeneration(generation);
        return value;
      }
      throw new Error(LEGACY_SECRET_MESSAGE);
    },
    [promptUnlockPassword, user?.id],
  );

  const copyValue = useCallback(
    async (secret: Pick<Secret, "id" | "keyName" | "projectId">) => {
      const generation = getVaultGeneration();
      const value = await readValue(secret);
      assertVaultGeneration(generation);
      await copyWithTimer({
        value,
        successMessage: `${secret.keyName} panoya kopyalandı`,
        onCopied: async () => {
          await trackCopyEvent({ projectId: secret.projectId, secretId: secret.id });
        },
      });
    },
    [copyWithTimer, readValue],
  );

  return { readValue, copyValue };
}

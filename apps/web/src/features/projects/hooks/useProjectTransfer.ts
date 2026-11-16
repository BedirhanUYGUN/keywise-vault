import { useCallback } from "react";

import {
  ApiError,
  createProjectSecret,
  fetchProjectSecrets,
  type ImportCommitResponse,
} from "@core/api/client";
import { decryptSecretValue, encryptSecretValue } from "@core/crypto/vaultCrypto";
import { getProjectVaultKey } from "@core/crypto/vaultSession";
import { assertVaultGeneration, getVaultGeneration } from "@core/crypto/vaultLifecycle";
import { formatSecretExport, type ImportSecretPair, type SecretExportRow } from "@core/crypto/secretTransfer";
import { decodeSecretValue } from "@core/secrets/secretFields";
import type { ProjectSummary } from "@core/api/client";
import type { Environment } from "@core/types";

const ALL_ENVIRONMENTS: Environment[] = ["local", "dev", "prod"];

type UseProjectTransferParams = {
  userId: string | undefined;
  activeProject: ProjectSummary | null;
  /** Projede hic anahtar yoksa ilk yazmada proje anahtari olusturulabilir. */
  existingSecretCount: number;
  requestVaultPassword: () => Promise<string | null>;
  readSecretValue: (secretId: string) => Promise<string>;
  showToast: (message: string, tone?: "success" | "error" | "info" | "warning") => void;
};

/**
 * Iceri/disari aktarma: sifreleme ve cozme client'ta yapilir, sunucu plaintext
 * gormez. ProjectsPage'den ayrildi (Temizlik plani Adim 4); davranis ayni.
 */
export function useProjectTransfer({
  userId,
  activeProject,
  existingSecretCount,
  requestVaultPassword,
  readSecretValue,
  showToast,
}: UseProjectTransferParams) {
  const importEncryptedPairs = useCallback(
    async (params: {
      environment: Environment;
      pairs: ImportSecretPair[];
      provider: string;
      type: string;
      conflictStrategy: "skip" | "overwrite";
      tags: string[];
    }): Promise<ImportCommitResponse> => {
      if (!activeProject || !userId) throw new Error("Aktif proje bulunamadı.");
      const generation = getVaultGeneration();
      const projectKey = await getProjectVaultKey(
        {
          projectId: activeProject.id,
          userId,
          allowCreate: (activeProject.keyCount ?? existingSecretCount) === 0,
        },
        requestVaultPassword,
      );
      assertVaultGeneration(generation);

      let inserted = 0;
      let skipped = 0;
      let failed = 0;
      for (const [index, pair] of params.pairs.entries()) {
        if (generation !== getVaultGeneration()) {
          failed += params.pairs.length - index;
          break;
        }
        try {
          const encryptedValue = await encryptSecretValue(pair.value, projectKey);
          assertVaultGeneration(generation);
          await createProjectSecret({
            projectId: activeProject.id,
            payload: {
              name: pair.key
                .toLowerCase()
                .split("_")
                .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
                .join(" "),
              provider: params.provider,
              type: params.type,
              environment: params.environment,
              keyName: pair.key,
              encryptedValue,
              tags: params.tags,
              notes: "Imported from local file",
            },
          });
          inserted += 1;
        } catch (error) {
          if (generation !== getVaultGeneration()) {
            failed += params.pairs.length - index;
            break;
          }
          // Yalnizca gercek cakismayi (409 = key zaten var) "atlandi" say. Diger
          // tum hatalar (network/encryption/validation/5xx) "failed" olur; aksi
          // halde sessizce kaybolan key'ler basariyla atlanmis gibi gorunur ve
          // kullanici kaynak dosyasini silip veri kaybeder.
          const isConflict = error instanceof ApiError && error.status === 409;
          if (isConflict) {
            skipped += 1;
          } else {
            failed += 1;
          }
        }
      }

      return {
        projectId: activeProject.id,
        environment: params.environment,
        inserted,
        updated: 0,
        skipped,
        failed,
        total: params.pairs.length,
      };
    },
    [activeProject, userId, existingSecretCount, requestVaultPassword],
  );

  const buildClientSideExport = useCallback(
    async (params: { scope: "current" | "all"; env: Environment; format: "env" | "json"; tag?: string }) => {
      if (!activeProject || !userId) throw new Error("Aktif proje bulunamadı.");
      const generation = getVaultGeneration();
      const requested = params.scope === "all" ? ALL_ENVIRONMENTS : [params.env];
      const allowed = activeProject.exportEnvironments;
      const environments = allowed ? requested.filter(env => allowed.includes(env)) : requested;
      if (environments.length === 0) throw new Error("Bu ortam için dışa aktarma iznin yok.");
      const rows: SecretExportRow[] = [];
      const skippedKeys: string[] = [];
      // Cok alanli kayitlar ve dosya sirlari tek satirlik ENV/JSON ciktisina
      // sigmaz; sessizce duzlestirmek yerine atlanip kullaniciya bildirilir.
      const structuredKeys: string[] = [];

      for (const env of environments) {
        let offset = 0;
        let hasMore = true;
        while (hasMore) {
          const page = await fetchProjectSecrets({
            projectId: activeProject.id,
            env,
            forExport: true,
            tag: params.tag,
            limit: 100,
            offset,
          });
          assertVaultGeneration(generation);
          for (const secret of page.items) {
            try {
              let value: string;
              if (secret.encryptedValue) {
                const key = await getProjectVaultKey({ projectId: activeProject.id, userId, allowCreate: false }, requestVaultPassword);
                assertVaultGeneration(generation);
                value = await decryptSecretValue(secret.encryptedValue, key);
              } else if (activeProject.exportEnvironments == null) {
                value = await readSecretValue(secret.id);
              } else {
                skippedKeys.push(secret.keyName);
                continue;
              }
              assertVaultGeneration(generation);
              if (decodeSecretValue(value).kind !== "single") {
                structuredKeys.push(secret.keyName);
                continue;
              }
              rows.push({
                keyName: secret.keyName,
                environment: secret.environment,
                tags: secret.tags,
                value,
              });
            } catch {
              assertVaultGeneration(generation);
              // Tek bir eski/bozuk kayit tum export'u cokertmesin: bu key'i atla,
              // geri kalanini disari aktar ve atlananlari kullaniciya bildir.
              skippedKeys.push(secret.keyName);
            }
          }
          hasMore = page.hasMore;
          offset += page.limit;
        }
      }
      assertVaultGeneration(generation);

      if (skippedKeys.length > 0) {
        const preview = skippedKeys.slice(0, 5).join(", ");
        const suffix = skippedKeys.length > 5 ? "…" : "";
        showToast(
          `${skippedKeys.length} anahtar dışa aktarılamadı (eski/bozuk format): ${preview}${suffix}`,
          "warning",
        );
      }

      if (structuredKeys.length > 0) {
        const preview = structuredKeys.slice(0, 5).join(", ");
        const suffix = structuredKeys.length > 5 ? "…" : "";
        showToast(
          `${structuredKeys.length} kayıt dışa aktarılmadı (çok alanlı veya dosya): ${preview}${suffix}`,
          "warning",
        );
      }

      return formatSecretExport(rows, params.format, params.scope);
    },
    [activeProject, userId, requestVaultPassword, readSecretValue, showToast],
  );

  return { importEncryptedPairs, buildClientSideExport };
}

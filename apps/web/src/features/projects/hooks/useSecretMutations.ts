import { useCallback, useState } from "react";

import {
  createProjectSecret,
  deleteProjectSecret,
  restoreSecretVersion,
  updateProjectSecret,
} from "@core/api/client";
import { encryptSecretValue } from "@core/crypto/vaultCrypto";
import { getProjectVaultKey } from "@core/crypto/vaultSession";
import { assertVaultGeneration, getVaultGeneration } from "@core/crypto/vaultLifecycle";
import { normalizeSecretMetadata } from "@core/secrets/normalize";
import { normalizeSecretContext } from "@core/secrets/secretContext";
import {
  encodeStructuredSecret,
  FILE_SECRET_TYPE,
  isStructuredSecretType,
  validateStructuredSecret,
} from "@core/secrets/secretFields";
import type { ProjectSummary } from "@core/api/client";
import type { Environment, Secret, SecretContext } from "@core/types";

import { parseTags } from "../projectHelpers";
import type { SecretFormState } from "../components/SecretFormFields";

type ConfirmFn = (params: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "default";
}) => Promise<boolean>;

/** Yalnizca acik sunucu bilgilerini kopyala; parola/anahtarlar metadata'ya girmez. */
function publicContextForForm(form: SecretFormState): SecretContext | undefined {
  const context = normalizeSecretContext(form.context);
  if (form.type.trim().toLowerCase() !== "ssh") return context;
  const host = context?.host?.trim() || form.fields.host?.trim();
  if (!host) return context;
  return { ...context, host, serverName: context?.serverName?.trim() || form.name.trim() };
}

type UseSecretMutationsParams = {
  userId: string | undefined;
  useTrash?: boolean;
  activeProject: ProjectSummary | null;
  activeEnv: Environment;
  /** Projede hic anahtar yoksa ilk kayitta proje anahtari olusturulabilir. */
  existingSecretCount: number;
  requestVaultPassword: () => Promise<string | null>;
  showToast: (message: string, variant?: "success" | "error" | "info" | "warning") => void;
  confirm: ConfirmFn;
  onError: (message: string) => void;
};

/**
 * Secret olustur/duzenle/sil/geri yukle akislari + proje anahtariyla sifreleme.
 *
 * Form state'i cagirana aittir; hook yalnizca dogrulama, normalizasyon,
 * sifreleme ve API cagrilarini yapar ve basari/basarisizlik doner.
 */
export function useSecretMutations({
  userId,
  useTrash = false,
  activeProject,
  activeEnv,
  existingSecretCount,
  requestVaultPassword,
  showToast,
  confirm,
  onError,
}: UseSecretMutationsParams) {
  // Mutasyon sirasinda double-submit'i engeller.
  const [submitting, setSubmitting] = useState(false);

  const encryptForActiveProject = useCallback(
    async (value: string, allowCreate: boolean) => {
      const generation = getVaultGeneration();
      if (!activeProject || !userId) throw new Error("Aktif proje bulunamadı.");
      const projectKey = await getProjectVaultKey(
        { projectId: activeProject.id, userId, allowCreate },
        requestVaultPassword,
      );
      assertVaultGeneration(generation);
      const encrypted = await encryptSecretValue(value, projectKey);
      assertVaultGeneration(generation);
      return encrypted;
    },
    [activeProject, userId, requestVaultPassword],
  );

  const createSecret = useCallback(
    async (form: SecretFormState) => {
      if (!userId || !activeProject || submitting) return false;
      const generation = getVaultGeneration();
      onError("");

      // Client-side dogrulama: bos/eksik form'u sunucuya gondermeden once yakala
      // (sifreleme round-trip'i + 422 yerine net inline mesaj).
      // Ad/saglayici normalizasyonu (Temizlik plani Adim 2).
      const normalized = normalizeSecretMetadata({
        keyName: form.keyName,
        name: form.name,
        provider: form.provider,
      });
      const type = form.type.trim();
      if (!normalized.name || !normalized.keyName || !type) {
        onError("Ad, ortam değişken adı, tip ve gizli değer zorunludur.");
        return false;
      }
      // Cok alanli tipte tek deger yerine sema alanlari dogrulanir.
      const structured = isStructuredSecretType(type);
      if (structured) {
        const problem = validateStructuredSecret(type, form.fields);
        if (problem) {
          onError(problem);
          return false;
        }
      } else if (form.value.length === 0) {
        onError(
          type === FILE_SECRET_TYPE
            ? "Ad, ortam değişken adı ve bir dosya zorunludur."
            : "Ad, ortam değişken adı, tip ve gizli değer zorunludur.",
        );
        return false;
      }

      setSubmitting(true);
      try {
        const plaintext = structured ? encodeStructuredSecret(type, form.fields) : form.value;
        const encryptedValue = await encryptForActiveProject(
          plaintext,
          (activeProject.keyCount ?? existingSecretCount) === 0,
        );
        assertVaultGeneration(generation);
        await createProjectSecret({
          projectId: activeProject.id,
          contextIsAutomatic: type.toLowerCase() === "ssh" && !Object.values(form.context ?? {}).some((value) =>
            typeof value === "string" ? value.trim().length > 0 : Array.isArray(value) ? value.length > 0 : value !== undefined,
          ),
          payload: {
            name: normalized.name,
            provider: normalized.provider,
            type,
            environment: activeEnv,
            keyName: normalized.keyName,
            encryptedValue,
            tags: parseTags(form.tags),
            notes: form.notes,
            sourceRef: form.sourceRef.trim(),
            context: publicContextForForm(form),
          },
        });
        showToast("Anahtar oluşturuldu", "success");
        return true;
      } catch (error) {
        if (error instanceof Error) onError(error.message);
        return false;
      } finally {
        setSubmitting(false);
      }
    },
    [
      userId,
      activeProject,
      submitting,
      activeEnv,
      existingSecretCount,
      encryptForActiveProject,
      showToast,
      onError,
    ],
  );

  const editSecret = useCallback(
    async (secret: Secret, form: SecretFormState) => {
      if (!userId || submitting) return false;
      const generation = getVaultGeneration();
      onError("");

      const normalized = normalizeSecretMetadata({
        keyName: form.keyName,
        name: form.name,
        provider: form.provider,
      });
      const type = form.type.trim();
      if (!normalized.name || !normalized.keyName || !type) {
        onError("Ad, ortam değişken adı ve tip zorunludur.");
        return false;
      }

      // Duzenlemede deger istege baglidir: hicbir alan doldurulmadiysa mevcut
      // deger korunur, doldurulduysa kayit tamamen yeni alanlarla degisir.
      let plaintext = form.value;
      if (isStructuredSecretType(type)) {
        const touched = Object.values(form.fields).some((value) => value.trim().length > 0);
        if (touched) {
          const problem = validateStructuredSecret(type, form.fields);
          if (problem) {
            onError(problem);
            return false;
          }
          plaintext = encodeStructuredSecret(type, form.fields);
        } else {
          plaintext = "";
        }
      }

      setSubmitting(true);
      try {
        const encryptedValue = plaintext
          ? await encryptForActiveProject(plaintext, false)
          : undefined;
        assertVaultGeneration(generation);
        await updateProjectSecret({
          secretId: secret.id,
          contextIsAutomatic: type.toLowerCase() === "ssh" && form.context === undefined,
          payload: {
            name: normalized.name,
            provider: normalized.provider,
            type,
            keyName: normalized.keyName,
            encryptedValue,
            tags: parseTags(form.tags),
            notes: form.notes,
            sourceRef: form.sourceRef.trim(),
            context: form.context !== undefined
              ? normalizeSecretContext(form.context)
              : publicContextForForm(form),
          },
        });
        showToast("Anahtar güncellendi", "success");
        return true;
      } catch (error) {
        if (error instanceof Error) onError(error.message);
        return false;
      } finally {
        setSubmitting(false);
      }
    },
    [userId, submitting, encryptForActiveProject, showToast, onError],
  );

  const deleteSecret = useCallback(
    async (secret: Secret) => {
      if (!userId || submitting) return false;
      const approved = await confirm({
        title: useTrash ? "Kayıt Çöp Kutusu’na taşınsın mı?" : "Anahtarı Sil",
        message: useTrash ? `“${secret.name}” aktif listeden kaldırılır. Kalıcı silme için yönetici onayı gerekir.` : "Bu anahtar silinsin mi? Bu işlem geri alınamaz.",
        confirmLabel: useTrash ? "Çöp Kutusu’na taşı" : "Sil",
        cancelLabel: "Vazgeç",
        variant: "danger",
      });
      if (!approved) return false;
      setSubmitting(true);
      try {
        await deleteProjectSecret({ secretId: secret.id });
        showToast(useTrash ? "Kayıt Çöp Kutusu’na taşındı." : "Anahtar silindi", "success");
        return true;
      } catch (error) {
        if (error instanceof Error) onError(error.message);
        return false;
      } finally {
        setSubmitting(false);
      }
    },
    [userId, useTrash, submitting, confirm, showToast, onError],
  );

  const restoreVersion = useCallback(
    async (secret: Secret, version: number) => {
      const approved = await confirm({
        title: "Sürümü Geri Yükle",
        message: `v${version} sürümüne geri dönülsün mü? Mevcut değer yeni bir sürüm olarak saklanacaktır.`,
        confirmLabel: "Geri Yükle",
        cancelLabel: "Vazgeç",
        variant: "danger",
      });
      if (!approved) return null;
      try {
        const restored = await restoreSecretVersion({ secretId: secret.id, version });
        showToast(`v${version} geri yüklendi`, "success");
        return restored;
      } catch (error) {
        if (error instanceof Error) onError(error.message);
        return null;
      }
    },
    [confirm, showToast, onError],
  );

  return { submitting, createSecret, editSecret, deleteSecret, restoreVersion };
}

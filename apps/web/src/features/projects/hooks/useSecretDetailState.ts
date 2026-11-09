import { useCallback, useEffect, useState } from "react";

import { fetchSecretVersions } from "@core/api/client";
import { subscribeVaultLock } from "@core/crypto/vaultLifecycle";
import { upgradeLegacySecret } from "@core/secrets/upgradeLegacySecret";
import type { Secret, SecretVersion } from "@core/types";

import { emptyForm, type SecretFormState } from "../components/SecretFormFields";
import { getSecretReadErrorMessage, type SecretModalMode } from "../secretShared";

type UseSecretDetailStateParams = {
  userId: string | undefined;
  selectedSecret: Secret | null;
  /** Modal acik mi: surum gecmisi yalnizca acikken yuklenir. */
  open: boolean;
  requestVaultPassword: () => Promise<string | null>;
  showToast: (message: string, tone?: "success" | "error" | "info" | "warning") => void;
  onError: (message: string) => void;
  /** Yukseltme sonrasi listeyi tazelemek icin. */
  onReload: () => Promise<void>;
};

/**
 * Detay/duzenle modalinin durumu: acik/mod, duzenleme formu, surum gecmisi ve
 * eski format yukseltmesi. ProjectsPage'den ayrildi (Temizlik plani Adim 4).
 */
export function useSecretDetailState({
  userId,
  selectedSecret,
  open,
  requestVaultPassword,
  showToast,
  onError,
  onReload,
}: UseSecretDetailStateParams) {
  const [mode, setMode] = useState<SecretModalMode>("detail");
  const [editForm, setEditForm] = useState<SecretFormState>(emptyForm);
  const [versions, setVersions] = useState<SecretVersion[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [upgrading, setUpgrading] = useState(false);

  useEffect(() => subscribeVaultLock(() => {
    setEditForm((previous) => ({ ...previous, value: "", fields: {} }));
    setMode("detail");
  }), []);

  // Secim degistiginde duzenleme formu secili kayitla eslesir.
  useEffect(() => {
    if (!selectedSecret) {
      setVersions([]);
      return;
    }
    setEditForm({
      name: selectedSecret.name,
      provider: selectedSecret.provider,
      type: selectedSecret.type,
      keyName: selectedSecret.keyName,
      value: "",
      // Cok alanli kayitlarda da bos baslar: doldurulmazsa mevcut deger korunur
      // (varsayilanlarla doldurmak sessizce degeri ezerdi).
      fields: {},
      tags: selectedSecret.tags.join(", "),
      notes: selectedSecret.notes,
      sourceRef: selectedSecret.sourceRef ?? "",
      context: selectedSecret.context,
    });
  }, [selectedSecret]);

  const loadVersions = useCallback(
    async (secretId: string) => {
      try {
        setLoadingVersions(true);
        setVersions(await fetchSecretVersions(secretId));
      } catch (error) {
        if (error instanceof Error) onError(error.message);
        setVersions([]);
      } finally {
        setLoadingVersions(false);
      }
    },
    [onError],
  );

  useEffect(() => {
    if (!selectedSecret || !open) return;
    void loadVersions(selectedSecret.id);
  }, [selectedSecret, open, loadVersions]);

  const changeEditForm = useCallback((updates: Partial<SecretFormState>) => {
    setEditForm((prev) => ({ ...prev, ...updates }));
  }, []);

  // Eski (backend) formattaki kaydi tek tikla zero-knowledge formata tasir:
  // deger sunucudan tarayiciya gelir, burada proje anahtariyla sifrelenir.
  const upgradeSelected = useCallback(async () => {
    if (!selectedSecret || !userId || upgrading) return;
    setUpgrading(true);
    onError("");
    try {
      await upgradeLegacySecret(selectedSecret, userId, requestVaultPassword);
      showToast(`${selectedSecret.keyName} yeni şifrelemeye taşındı`, "success");
      await onReload();
    } catch (error) {
      onError(getSecretReadErrorMessage(error));
    } finally {
      setUpgrading(false);
    }
  }, [selectedSecret, userId, upgrading, requestVaultPassword, showToast, onReload, onError]);

  return {
    mode,
    setMode,
    editForm,
    changeEditForm,
    versions,
    loadVersions,
    loadingVersions,
    upgrading,
    upgradeSelected,
  };
}

import { useCallback, useEffect, useRef, useState } from "react";

import { revealSecretValue, trackCopyEvent } from "@core/api/client";
import { decryptSecretValue } from "@core/crypto/vaultCrypto";
import { getProjectVaultKey } from "@core/crypto/vaultSession";
import { assertVaultGeneration, getVaultGeneration, subscribeVaultLock, VaultLockedError } from "@core/crypto/vaultLifecycle";
import type { Secret } from "@core/types";
import type { UnlockPromptState } from "@core/vault/UnlockPromptModal";

import {
  formatSecretSnippet,
  getSecretReadErrorMessage,
  LEGACY_SECRET_REVEAL_MESSAGE,
  type CopyMode,
} from "../secretShared";

type CopyWithTimer = (params: {
  value: string;
  successMessage: string;
  onCopied?: () => Promise<void> | void;
}) => Promise<void>;

type UseSecretRevealParams = {
  userId: string | undefined;
  selectedSecret: Secret | null;
  /** Detay modali acik mi (otomatik acma yalnizca acikken calisir). */
  modalOpen: boolean;
  /** Kullanici tercihi: degerler maskeli baslasin mi. */
  maskValues: boolean;
  onError: (message: string) => void;
  copyWithTimer: CopyWithTimer;
};

/**
 * Secret degerini okuma/gosterme/kopyalama akisi ve vault kilit istemi.
 *
 * Deger yalnizca bu cihazda cozulur; hook disina plaintext olarak yalnizca
 * `revealedValue` uzerinden (kullanici acikca istediginde) verilir.
 */
export function useSecretReveal({
  userId,
  selectedSecret,
  modalOpen,
  maskValues,
  onError,
  copyWithTimer,
}: UseSecretRevealParams) {
  const [unlockPrompt, setUnlockPrompt] = useState<UnlockPromptState | null>(null);
  const [revealedValue, setRevealedValue] = useState<string | null>(null);
  const [showPlainValue, setShowPlainValue] = useState(false);
  const [isRevealing, setIsRevealing] = useState(false);
  const [copyingSecret, setCopyingSecret] = useState(false);
  const autoRevealBlocked = useRef(false);

  useEffect(() => subscribeVaultLock(() => {
    autoRevealBlocked.current = true;
    setRevealedValue(null);
    setShowPlainValue(false);
    setIsRevealing(false);
    setCopyingSecret(false);
    setUnlockPrompt((current) => { current?.resolve(null); return null; });
  }), []);

  const requestVaultPassword = useCallback(
    () =>
      new Promise<string | null>((resolve) => {
        setUnlockPrompt({ value: "", resolve });
      }),
    [],
  );

  const changeUnlockPrompt = useCallback((value: string) => {
    setUnlockPrompt((current) => (current ? { ...current, value } : current));
  }, []);

  const cancelUnlockPrompt = useCallback(() => {
    setUnlockPrompt((current) => {
      current?.resolve(null);
      return null;
    });
  }, []);

  const submitUnlockPrompt = useCallback(() => {
    setUnlockPrompt((current) => {
      current?.resolve(current.value);
      return null;
    });
  }, []);

  const readSecretValue = useCallback(
    async (secretId: string) => {
      const generation = getVaultGeneration();
      const revealed = await revealSecretValue({ secretId });
      assertVaultGeneration(generation);
      if (revealed.encryptionMode === "client" && revealed.encryptedValue) {
        const projectKey = await getProjectVaultKey(
          { projectId: revealed.projectId, userId: userId ?? "", allowCreate: false },
          requestVaultPassword,
        );
        assertVaultGeneration(generation);
        const value = await decryptSecretValue(revealed.encryptedValue, projectKey);
        assertVaultGeneration(generation);
        return value;
      }
      if (revealed.value) {
        throw new Error(LEGACY_SECRET_REVEAL_MESSAGE);
      }
      throw new Error("Secret şifreli payload içermiyor. Kayıt bozuksa silip yeniden oluşturun.");
    },
    [userId, requestVaultPassword],
  );

  const copySecret = useCallback(
    async (secret: Secret, mode: CopyMode) => {
      if (!userId) return;
      const generation = getVaultGeneration();
      setCopyingSecret(true);
      try {
        const value = await readSecretValue(secret.id);
        assertVaultGeneration(generation);
        await copyWithTimer({
          value: formatSecretSnippet(secret.keyName, value, mode),
          successMessage: `${secret.keyName} panoya kopyalandı`,
          onCopied: async () => {
            await trackCopyEvent({ projectId: secret.projectId, secretId: secret.id });
          },
        });
      } catch (error) {
        if (!(error instanceof VaultLockedError)) onError(getSecretReadErrorMessage(error));
      } finally {
        setCopyingSecret(false);
      }
    },
    [userId, readSecretValue, copyWithTimer, onError],
  );

  const toggleReveal = useCallback(async () => {
    if (!selectedSecret) return;
    const generation = getVaultGeneration();
    autoRevealBlocked.current = false;
    if (showPlainValue) {
      setShowPlainValue(false);
      return;
    }
    setIsRevealing(true);
    try {
      const value = await readSecretValue(selectedSecret.id);
      assertVaultGeneration(generation);
      setRevealedValue(value);
      setShowPlainValue(true);
    } catch (error) {
      if (!(error instanceof VaultLockedError)) onError(getSecretReadErrorMessage(error));
    } finally {
      setIsRevealing(false);
    }
  }, [selectedSecret, showPlainValue, readSecretValue, onError]);

  // Secim degistiginde acilmis deger unutulur.
  useEffect(() => {
    setRevealedValue(null);
    setShowPlainValue(false);
    autoRevealBlocked.current = false;
  }, [selectedSecret]);

  // "Degerleri maskeleme" tercihi kapaliysa modal acilinca deger otomatik acilir.
  useEffect(() => {
    if (!selectedSecret || !modalOpen) return;
    if (maskValues) return;
    if (autoRevealBlocked.current) return;
    if (showPlainValue || isRevealing) return;
    void toggleReveal();
  }, [selectedSecret, modalOpen, maskValues, showPlainValue, isRevealing, toggleReveal]);

  return {
    unlockPrompt,
    changeUnlockPrompt,
    cancelUnlockPrompt,
    submitUnlockPrompt,
    requestVaultPassword,
    readSecretValue,
    copySecret,
    toggleReveal,
    revealedValue,
    showPlainValue,
    setShowPlainValue,
    isRevealing,
    copyingSecret,
  };
}

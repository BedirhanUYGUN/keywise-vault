import { useCallback, useEffect, useRef, useState } from "react";
import { fetchSessions, fetchVaultProfile, revokeAllSessions, revokeSession, updatePreferences, updateProfile, upgradeAccountToCompany } from "@core/api/client";
import { useAuth } from "@core/auth/AuthContext";
import { getVaultLockMode, setVaultLockMode, type VaultLockMode } from "@core/crypto/vaultSession";
import { subscribeVaultLock } from "@core/crypto/vaultLifecycle";
import { usePolling } from "@core/hooks/usePolling";
import type { SessionInfo, UserPreferences } from "@core/types";
import { useAppUi } from "@core/ui/AppUiContext";

export function useSettings() {
  const { user, refreshUser, vaultStatus, lockVaultNow, unlockVault } = useAuth();
  const { clipboardSeconds, setClipboardSeconds, showToast, confirm } = useAppUi();
  const [section, setSection] = useState<"security" | "sessions" | "profile">("security");
  const [modal, setModal] = useState<"password" | "recovery" | "unlock" | null>(null);
  const [recoveryKit, setRecoveryKit] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState(user?.name ?? "");
  const [maskValues, setMaskValues] = useState(user?.preferences.maskValues ?? true);
  const [localClipboard, setLocalClipboard] = useState(clipboardSeconds);
  const [lockMode, setLockMode] = useState<VaultLockMode>(getVaultLockMode);
  const [saving, setSaving] = useState(false);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [preferenceError, setPreferenceError] = useState("");
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [sessionsError, setSessionsError] = useState("");
  const [revoking, setRevoking] = useState(false);
  const [vault, setVault] = useState<{ configured: boolean; recovery: boolean } | null>(null);
  const [vaultError, setVaultError] = useState("");
  const sessionRequest = useRef(0);

  useEffect(() => subscribeVaultLock(() => {
    setModal(null);
    setRecoveryKit(null);
  }), []);

  useEffect(() => { setDisplayName(user?.name ?? ""); }, [user?.name]);
  useEffect(() => { setMaskValues(user?.preferences.maskValues ?? true); }, [user?.preferences.maskValues]);
  useEffect(() => { setLocalClipboard(clipboardSeconds); }, [clipboardSeconds]);

  const loadSessions = useCallback(async (silent = false, cancelled: () => boolean = () => false) => {
    const requestId = ++sessionRequest.current;
    if (!silent) setLoadingSessions(true);
    try {
      const rows = await fetchSessions();
      if (cancelled() || requestId !== sessionRequest.current) return;
      setSessions(rows); setSessionsLoaded(true); setSessionsError("");
    } catch (error) {
      if (!cancelled() && requestId === sessionRequest.current) setSessionsError(error instanceof Error ? error.message : "Oturumlar yüklenemedi.");
    } finally {
      if (!cancelled() && requestId === sessionRequest.current) setLoadingSessions(false);
    }
  }, []);
  usePolling(({ initial, cancelled }) => loadSessions(!initial, cancelled), { intervalMs: 30_000 });

  const loadVault = useCallback(async () => {
    try {
      const profile = await fetchVaultProfile();
      setVault({ configured: profile.configured, recovery: Boolean(profile.recoveryEnvelope) });
      setVaultError("");
    } catch (error) {
      setVaultError(error instanceof Error ? error.message : "Kasa durumu yüklenemedi.");
    }
  }, []);
  useEffect(() => { void loadVault(); }, [loadVault]);

  const savePreferences = async (patch: UserPreferences) => {
    setSavingPreferences(true); setPreferenceError("");
    try {
      await updatePreferences(patch);
      if (patch.clipboardSeconds !== undefined) { setLocalClipboard(patch.clipboardSeconds); setClipboardSeconds(patch.clipboardSeconds); }
      if (patch.maskValues !== undefined) setMaskValues(patch.maskValues);
      await refreshUser();
      showToast("Tercihin kaydedildi.", "success");
    } catch (error) {
      setPreferenceError(error instanceof Error ? error.message : "Tercih kaydedilemedi.");
    } finally { setSavingPreferences(false); }
  };

  const saveProfile = async () => {
    setSaving(true);
    try {
      await updateProfile({ displayName: displayName.trim() });
      await refreshUser(); showToast("Profil bilgileri kaydedildi.", "success");
    } catch (error) { showToast(error instanceof Error ? error.message : "Profil kaydedilemedi.", "error"); }
    finally { setSaving(false); }
  };
  const changeLockMode = (mode: VaultLockMode) => {
    setVaultLockMode(mode); setLockMode(mode);
    showToast("Bu tarayıcıdaki kasa kilidi tercihin güncellendi.", "success");
  };
  const revoke = async (id?: string) => {
    const approved = await confirm({
      title: id ? "Oturumu sonlandır" : "Diğer oturumları kapat",
      message: `${id ? "Bu oturumun" : "Diğer oturumların"} yeniden giriş yapması gerekecek. Erişim, mevcut yetkinin süresi dolduğunda tamamen kesilir.${id ? "" : " Bu oturum açık kalır."}`,
      confirmLabel: id ? "Sonlandır" : "Diğerlerini kapat", cancelLabel: "Vazgeç", variant: "danger",
    });
    if (!approved) return;
    setRevoking(true);
    try {
      if (id) await revokeSession(id); else await revokeAllSessions();
      await loadSessions(); showToast(id ? "Oturum sonlandırıldı. Yeniden giriş gerekecek." : "Diğer oturumlar sonlandırıldı. Bu oturum açık kaldı.", "success");
    } catch (error) { showToast(error instanceof Error ? error.message : "Oturum kapatılamadı.", "error"); }
    finally { setRevoking(false); }
  };
  const upgrade = async () => {
    if (!await confirm({ title: "Ekip hesabına geç", message: "Ekip ve erişim yönetimi açılacak. Bireysel hesaba dönüş şu an desteklenmiyor.", confirmLabel: "Ekip hesabına geç", cancelLabel: "Vazgeç" })) return;
    setSaving(true);
    try { await upgradeAccountToCompany(); await refreshUser(); showToast("Ekip hesabına geçildi.", "success"); }
    catch (error) { showToast(error instanceof Error ? error.message : "Hesap güncellenemedi.", "error"); }
    finally { setSaving(false); }
  };
  return { user, vaultStatus, lockVaultNow, unlockVault, showToast, section, setSection, modal, setModal, recoveryKit, setRecoveryKit, displayName, setDisplayName, maskValues, localClipboard, lockMode, saving, savingPreferences, preferenceError, sessions, sessionsLoaded, loadingSessions, sessionsError, revoking, vault, vaultError, loadVault, loadSessions, savePreferences, saveProfile, changeLockMode, revoke, upgrade };
}
export type SettingsModel = ReturnType<typeof useSettings>;

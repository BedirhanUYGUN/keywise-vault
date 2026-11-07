import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Eye, EyeOff, KeyRound, Lock, Monitor, Save, Settings2, Shield, User, Users } from "lucide-react";
import {
  changeCredentials,
  fetchSessions,
  fetchVaultProfile,
  revokeAllSessions,
  revokeSession,
  updatePreferences,
  updateProfile,
  upgradeAccountToCompany,
} from "@core/api/client";
import { useAuth } from "@core/auth/AuthContext";
import { validatePasswordStrength } from "@core/auth/passwordRules";
import {
  getVaultLockMode,
  prepareCredentialChange,
  rotateRecoveryKey,
  setVaultLockMode,
  type VaultLockMode,
} from "@core/crypto/vaultSession";
import { RecoveryKitModal } from "@core/vault/RecoveryKitModal";
import { AccountDataCard } from "./AccountDataCard";
import { PlanUsageCard } from "./PlanUsageCard";
import { formatDateTimeTr } from "@core/format";
import type { SessionInfo } from "@core/types";
import { useAppUi } from "@core/ui/AppUiContext";
import { Badge } from "@core/ui/Badge";
import { Button } from "@core/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@core/ui/Card";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { Select } from "@core/ui/Select";
import { Spinner } from "@core/ui/Spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@core/ui/Tabs";

export function SettingsPage() {
  const { user, refreshUser, vaultStatus, lockVaultNow } = useAuth();
  const [upgradingAccount, setUpgradingAccount] = useState(false);

  const handleUpgradeToCompany = async () => {
    setUpgradingAccount(true);
    try {
      await upgradeAccountToCompany();
      await refreshUser();
      showToast("Ekip hesabına geçildi; Ekip & Erişim menüsü artık açık.", "success");
    } catch (error) {
      if (error instanceof Error) showToast(error.message, "error");
    } finally {
      setUpgradingAccount(false);
    }
  };
  const { clipboardSeconds, setClipboardSeconds, showToast, confirm } = useAppUi();

  const [activeTab, setActiveTab] = useState("profil");

  const [displayName, setDisplayName] = useState(user?.name ?? "");
  const [maskValues, setMaskValues] = useState<boolean>(user?.preferences.maskValues ?? true);
  const [localClipboard, setLocalClipboard] = useState(clipboardSeconds);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [saving, setSaving] = useState(false);
  const [loadingSessions, setLoadingSessions] = useState(false);

  // Password change form state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [vaultConfigured, setVaultConfigured] = useState(false);
  const [vaultRecoveryConfigured, setVaultRecoveryConfigured] = useState(false);
  const [vaultUpdatedAt, setVaultUpdatedAt] = useState<string | null>(null);
  const [lockMode, setLockMode] = useState<VaultLockMode>(() => getVaultLockMode());
  // Kurtarma anahtari yenileme: mevcut sifre dogrulanir, yeni anahtar bir kez gosterilir.
  const [recoveryRotateOpen, setRecoveryRotateOpen] = useState(false);
  const [recoveryRotatePassword, setRecoveryRotatePassword] = useState("");
  const [rotatingRecovery, setRotatingRecovery] = useState(false);
  const [recoveryRotateError, setRecoveryRotateError] = useState("");
  const [recoveryKit, setRecoveryKit] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.name);
    setMaskValues(user.preferences.maskValues ?? true);
  }, [user]);

  const loadSessions = useCallback(async () => {
    try {
      setLoadingSessions(true);
      const rows = await fetchSessions();
      setSessions(rows);
    } catch (error) {
      if (error instanceof Error) {
        showToast(error.message || "Oturumlar yüklenemedi", "error");
      }
    } finally {
      setLoadingSessions(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const loadVaultProfile = useCallback(async () => {
    if (!user) return;
    try {
      const profile = await fetchVaultProfile();
      setVaultConfigured(profile.configured);
      setVaultRecoveryConfigured(Boolean(profile.recoveryEnvelope));
      setVaultUpdatedAt(profile.updatedAt ?? null);
    } catch (error) {
      if (error instanceof Error) {
        showToast(error.message || "Vault durumu yüklenemedi", "error");
      }
    }
  }, [showToast, user]);

  useEffect(() => {
    void loadVaultProfile();
  }, [loadVaultProfile]);

  if (!user) return null;

  const handleProfileSave = async () => {
    try {
      setSaving(true);
      await updateProfile({ displayName: displayName.trim() });
      await refreshUser();
      showToast("Profil bilgileri kaydedildi", "success");
    } catch (error) {
      if (error instanceof Error) {
        showToast(error.message || "Profil kaydedilemedi", "error");
      }
    } finally {
      setSaving(false);
    }
  };

  const handlePreferencesSave = async () => {
    try {
      setSaving(true);
      // Bos/gecersiz girdi (Number("")=0 veya NaN) [5,300] araligina kistirilir;
      // aksi halde pano hic temizlenmeyebilir (guvenlik ozelligini bozar) ya da
      // sunucuya aralik disi bir deger gider.
      const boundedClipboard = Math.max(5, Math.min(300, Math.floor(localClipboard || 30)));
      await updatePreferences({
        maskValues,
        clipboardSeconds: boundedClipboard,
      });
      setClipboardSeconds(boundedClipboard);
      setLocalClipboard(boundedClipboard);
      await refreshUser();
      showToast("Ayarlar kaydedildi", "success");
    } catch (error) {
      if (error instanceof Error) {
        showToast(error.message || "Ayarlar kaydedilemedi", "error");
      }
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async () => {
    setPasswordError("");
    if (!currentPassword.trim() || !newPassword.trim() || !confirmPassword.trim()) {
      setPasswordError("Tüm alanlar zorunludur.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Yeni şifreler eşleşmiyor.");
      return;
    }
    const problem = validatePasswordStrength(newPassword);
    if (problem) {
      setPasswordError(problem);
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("Yeni şifre mevcut şifre ile aynı olamaz.");
      return;
    }
    try {
      setSavingPassword(true);
      // ADR-009: sifre = vault anahtari. Mevcut sifreyle vault dogrulanir,
      // private key yeni sifreyle yeniden sarilir ve sifre hash'i ile birlikte
      // TEK istekte gider; proje erisimleri degismez.
      let prepared;
      try {
        prepared = await prepareCredentialChange({ currentPassword, newPassword });
      } catch (error) {
        if (error instanceof Error && error.message === "Vault anahtarı geçersiz.") {
          setPasswordError("Mevcut şifre hatalı.");
          return;
        }
        throw error;
      }
      await changeCredentials({
        currentPassword: prepared.currentAuthKey,
        newPassword: prepared.newAuthKey,
        vaultProfile: prepared.profile,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      await loadVaultProfile();
      showToast("Şifre değiştirildi. Vault erişiminiz korundu.", "success");
    } catch (error) {
      if (error instanceof Error) {
        setPasswordError(error.message || "Şifre değiştirilemedi.");
      }
    } finally {
      setSavingPassword(false);
    }
  };

  const closeRecoveryRotate = () => {
    setRecoveryRotateOpen(false);
    setRecoveryRotatePassword("");
    setRecoveryRotateError("");
  };

  const handleRotateRecoveryKey = async () => {
    setRecoveryRotateError("");
    if (!recoveryRotatePassword) {
      setRecoveryRotateError("Şifrenizi girin.");
      return;
    }
    try {
      setRotatingRecovery(true);
      const key = await rotateRecoveryKey(recoveryRotatePassword);
      closeRecoveryRotate();
      setRecoveryKit(key);
      await loadVaultProfile();
    } catch (error) {
      if (error instanceof Error && error.message === "Vault anahtarı geçersiz.") {
        setRecoveryRotateError("Şifre hatalı.");
      } else if (error instanceof Error) {
        setRecoveryRotateError(error.message || "Kurtarma anahtarı yenilenemedi.");
      }
    } finally {
      setRotatingRecovery(false);
    }
  };

  const handleLockModeChange = (mode: VaultLockMode) => {
    setLockMode(mode);
    setVaultLockMode(mode);
    showToast(
      mode === "persist"
        ? "Vault bu cihazda açık kalır; 8 saat kullanılmazsa kilitlenir."
        : "Vault yalnızca bellekte tutulur; sayfa yenilenince şifre istenir.",
      "info",
    );
  };

  const handleRevokeSession = async (sessionId: string) => {
    const approved = await confirm({
      title: "Oturumu Sonlandır",
      message: "Bu oturum sonlandırılsın mı? Bu cihaz tekrar giriş yapmak zorunda kalacaktır.",
      confirmLabel: "Sonlandır",
      cancelLabel: "Vazgeç",
      variant: "danger",
    });
    if (!approved) return;

    try {
      await revokeSession(sessionId);
      showToast("Oturum sonlandırıldı", "success");
      await loadSessions();
    } catch (error) {
      if (error instanceof Error) {
        showToast(error.message || "Oturum sonlandırılamadı", "error");
      }
    }
  };

  const handleRevokeAllSessions = async () => {
    const approved = await confirm({
      title: "Tüm Oturumları Sonlandır",
      message: "Tüm aktif oturumlar sonlandırılsın mı? Mevcut cihazınız da tekrar giriş yapmak zorunda kalabilir.",
      confirmLabel: "Hepsini Sonlandır",
      cancelLabel: "Vazgeç",
      variant: "danger",
    });
    if (!approved) return;

    try {
      await revokeAllSessions();
      showToast("Tüm oturumlar sonlandırıldı", "success");
      await loadSessions();
    } catch (error) {
      if (error instanceof Error) {
        showToast(error.message || "Oturumlar sonlandırılamadı", "error");
      }
    }
  };

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <Settings2 className="h-6 w-6 text-[var(--muted-foreground)]" />
        <h1 className="text-2xl font-semibold text-[var(--foreground)]">Hesap ve Güvenlik</h1>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="mb-6">
          <TabsTrigger value="profil">
            <User className="h-4 w-4 mr-1.5" />
            Profil
          </TabsTrigger>
          <TabsTrigger value="guvenlik">
            <Shield className="h-4 w-4 mr-1.5" />
            Güvenlik
          </TabsTrigger>
          <TabsTrigger value="tercihler">
            <Settings2 className="h-4 w-4 mr-1.5" />
            Tercihler
          </TabsTrigger>
          <TabsTrigger value="oturumlar">
            <Monitor className="h-4 w-4 mr-1.5" />
            Oturumlar
          </TabsTrigger>
        </TabsList>

        {/* Profil Tab */}
        <TabsContent value="profil" className="space-y-4">
          <PlanUsageCard />
          <AccountDataCard />

          {user?.accountType !== "company" && (
            <Card className="border-brand-500/30">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Users className="h-4 w-4" />
                  Ekiple çalışmaya başla
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-[var(--muted-foreground)]">
                  Hesabınız şu an yalnızca size ait. Ekip arkadaşlarınızı davet edip
                  projelerinizi paylaşmak için ekip hesabına geçin. Mevcut projeleriniz
                  ve anahtarlarınız olduğu gibi kalır; kimse otomatik olarak erişim
                  kazanmaz, kimi davet edeceğinize siz karar verirsiniz.
                </p>
                <p className="text-sm text-[var(--muted-foreground)]">
                  Bu geçiş geri alınamaz.
                </p>
                <Button
                  disabled={upgradingAccount}
                  onClick={() => void handleUpgradeToCompany()}
                >
                  <Users className="h-4 w-4" />
                  {upgradingAccount ? "Geçiliyor…" : "Ekip hesabına geç"}
                </Button>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <User className="h-4 w-4" />
                Profil Bilgileri
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="displayName">Görünen Ad</Label>
                  <Input
                    id="displayName"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ad Soyad"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="email">E-posta</Label>
                  <Input
                    id="email"
                    value={user.email}
                    disabled
                    className="opacity-60"
                  />
                </div>
              </div>
              <div className="flex justify-end pt-2">
                <Button
                  onClick={() => void handleProfileSave()}
                  disabled={saving || !displayName.trim()}
                >
                  <Save className="h-4 w-4" />
                  {saving ? "Kaydediliyor..." : "Profili Kaydet"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Güvenlik Tab */}
        <TabsContent value="guvenlik">
          <Card className="mb-4">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Shield className="h-4 w-4" />
                Vault
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-[var(--muted-foreground)]">
                Secret'larınız bu cihazda şifrelenir; sunucu içeriği göremez. Vault anahtarı giriş
                şifrenizden türetilir — ayrı bir vault şifresi yoktur.
              </p>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--border)] px-3 py-2">
                <div>
                  <p className="text-sm font-medium text-[var(--foreground)]">
                    {vaultConfigured ? "Vault kurulu" : "Vault ilk girişte kurulur"}
                  </p>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    {vaultUpdatedAt ? `Son güncelleme: ${formatDateTimeTr(vaultUpdatedAt)}` : "Henüz vault profili yok"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={vaultStatus === "unlocked" ? "success" : "secondary"}>
                    {vaultStatus === "unlocked" ? "Açık" : "Kilitli"}
                  </Badge>
                  <Badge variant={vaultRecoveryConfigured ? "success" : "warning"}>
                    {vaultRecoveryConfigured ? "Kurtarma anahtarı var" : "Kurtarma anahtarı yok"}
                  </Badge>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="vaultLockMode">Bu cihazda kilit davranışı</Label>
                  <Select
                    id="vaultLockMode"
                    value={lockMode}
                    onChange={(event) => handleLockModeChange(event.target.value as VaultLockMode)}
                  >
                    <option value="persist">Açık kalsın (8 saat kullanılmazsa kilitle)</option>
                    <option value="memory">Her açılışta şifre iste</option>
                  </Select>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    "Açık kalsın" modunda anahtar tarayıcının deposunda, dışa aktarılamaz bir cihaz
                    anahtarıyla sarılı tutulur.
                  </p>
                </div>
                <div className="flex items-end justify-end gap-2">
                  <Button
                    variant="outline"
                    onClick={lockVaultNow}
                    disabled={vaultStatus !== "unlocked"}
                  >
                    <Lock className="h-4 w-4" />
                    Şimdi Kilitle
                  </Button>
                  {vaultConfigured && !recoveryRotateOpen && (
                    <Button variant="outline" onClick={() => setRecoveryRotateOpen(true)}>
                      <KeyRound className="h-4 w-4" />
                      Kurtarma Anahtarını Yenile
                    </Button>
                  )}
                </div>
              </div>

              {vaultConfigured && recoveryRotateOpen && (
                <div className="space-y-3 rounded-md border border-[var(--border)] p-4">
                  <p className="text-sm text-[var(--muted-foreground)]">
                    Yeni bir kurtarma anahtarı üretilir ve bir kez gösterilir; eski anahtar geçersiz olur.
                  </p>
                  <div className="space-y-1.5">
                    <Label htmlFor="recoveryRotatePassword">Şifreniz</Label>
                    <Input
                      id="recoveryRotatePassword"
                      type="password"
                      autoComplete="current-password"
                      value={recoveryRotatePassword}
                      onChange={(event) => setRecoveryRotatePassword(event.target.value)}
                    />
                  </div>
                  {recoveryRotateError && (
                    <div className="rounded-md border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive-text)]">
                      {recoveryRotateError}
                    </div>
                  )}
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={closeRecoveryRotate} disabled={rotatingRecovery}>
                      Vazgeç
                    </Button>
                    <Button
                      onClick={() => void handleRotateRecoveryKey()}
                      disabled={rotatingRecovery || !recoveryRotatePassword}
                    >
                      <KeyRound className="h-4 w-4" />
                      {rotatingRecovery ? "Yenileniyor..." : "Yeni Anahtar Üret"}
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <KeyRound className="h-4 w-4" />
                Hesap Şifresini Değiştir
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-[var(--muted-foreground)]">
                Şifreniz aynı zamanda vault anahtarınızı türetir; değiştirdiğinizde vault yeni şifreyle
                yeniden sarılır, secret ve proje erişimleriniz korunur. Kurtarma anahtarınız geçerli kalır.
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="currentPassword">Mevcut Şifre</Label>
                <div className="relative">
                  <Input
                    id="currentPassword"
                    type={showCurrentPw ? "text" : "password"}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Mevcut şifreniz"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
                    onClick={() => setShowCurrentPw((prev) => !prev)}
                    aria-label={showCurrentPw ? "Şifreyi gizle" : "Şifreyi göster"}
                  >
                    {showCurrentPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="newPassword">Yeni Şifre</Label>
                <div className="relative">
                  <Input
                    id="newPassword"
                    type={showNewPw ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="En az 8 karakter"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
                    onClick={() => setShowNewPw((prev) => !prev)}
                    aria-label={showNewPw ? "Şifreyi gizle" : "Şifreyi göster"}
                  >
                    {showNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="confirmPassword">Yeni Şifre (Tekrar)</Label>
                <div className="relative">
                  <Input
                    id="confirmPassword"
                    type={showConfirmPw ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Şifreyi tekrar girin"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
                    onClick={() => setShowConfirmPw((prev) => !prev)}
                    aria-label={showConfirmPw ? "Şifreyi gizle" : "Şifreyi göster"}
                  >
                    {showConfirmPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {passwordError && (
                <div className="rounded-md border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive-text)]">
                  {passwordError}
                </div>
              )}

              <div className="flex justify-end pt-2">
                <Button
                  onClick={() => void handlePasswordChange()}
                  disabled={savingPassword || !currentPassword || !newPassword || !confirmPassword}
                >
                  <KeyRound className="h-4 w-4" />
                  {savingPassword ? "Değiştiriliyor..." : "Şifreyi Değiştir"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tercihler Tab */}
        <TabsContent value="tercihler">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Settings2 className="h-4 w-4" />
                Güvenlik Tercihleri
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="clipboardSeconds">Pano temizleme süresi (saniye)</Label>
                  <Input
                    id="clipboardSeconds"
                    type="number"
                    value={localClipboard}
                    min={5}
                    max={300}
                    onChange={(e) => setLocalClipboard(Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="maskValues">Değerleri varsayılan olarak maskele</Label>
                  <Select
                    id="maskValues"
                    value={maskValues ? "yes" : "no"}
                    onChange={(e) => setMaskValues(e.target.value === "yes")}
                  >
                    <option value="yes">Evet</option>
                    <option value="no">Hayır</option>
                  </Select>
                </div>
              </div>
              <div className="flex justify-end pt-2">
                <Button
                  onClick={() => void handlePreferencesSave()}
                  disabled={saving}
                >
                  <Save className="h-4 w-4" />
                  {saving ? "Kaydediliyor..." : "Tercihleri Kaydet"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Oturumlar Tab */}
        <TabsContent value="oturumlar">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Monitor className="h-4 w-4" />
                  Aktif Oturumlar
                </CardTitle>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => void handleRevokeAllSessions()}
                  disabled={sessions.length === 0}
                >
                  Tümünü Sonlandır
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {loadingSessions && <Spinner text="Oturumlar yükleniyor..." />}
              <p className="mb-4 text-sm text-[var(--muted-foreground)]">
                Hesabınızdaki son işlemler için{" "}
                <Link to="/activity" className="text-[var(--primary-text)] hover:underline">Geçmişim</Link> sayfasına bakın.
              </p>
              {!loadingSessions && sessions.length === 0 && (
                <p className="text-sm text-[var(--muted-foreground)] py-4 text-center">
                  Aktif oturum bulunmuyor.
                </p>
              )}
              <div className="space-y-3">
                {sessions.map((session) => (
                  <div
                    key={session.id}
                    className="flex items-start justify-between gap-4 rounded-lg border border-[var(--border)] p-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <Monitor className="h-4 w-4 text-[var(--muted-foreground)] shrink-0" />
                        <span className="font-medium text-sm truncate">{session.sessionLabel}</span>
                        <Badge variant="success" className="shrink-0">Aktif</Badge>
                      </div>
                      <p className="text-xs text-[var(--muted-foreground)] pl-6">
                        {session.ipAddress || "IP bilinmiyor"}
                      </p>
                      <p className="text-xs text-[var(--muted-foreground)] pl-6">
                        Oluşturuldu: {formatDateTimeTr(session.createdAt)}
                      </p>
                      <p className="text-xs text-[var(--muted-foreground)] pl-6">
                        Son kullanım: {formatDateTimeTr(session.lastUsedAt)}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleRevokeSession(session.id)}
                      className="shrink-0"
                    >
                      Sonlandır
                    </Button>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {recoveryKit && user && (
        <RecoveryKitModal
          open
          recoveryKey={recoveryKit}
          email={user.email}
          onDone={() => setRecoveryKit(null)}
        />
      )}
    </div>
  );
}

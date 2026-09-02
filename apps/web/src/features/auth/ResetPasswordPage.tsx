import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  prepareResetPassword,
  updatePasswordFromRecovery,
  type PasswordResetPrepareResponse,
} from "@core/api/client";
import { validatePasswordStrength } from "@core/auth/passwordRules";
import {
  deriveCredentialKeys,
  isLegacyVaultProfile,
  isRecoveryKeyShapeValid,
  rewrapVaultIdentity,
  unlockVaultIdentityWithRecoveryKey,
  type VaultProfilePayload,
} from "@core/crypto/vaultIdentity";
import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@core/ui/Card";
import { FolderKey, Loader2 } from "lucide-react";

const SUPABASE_AUTH_ENABLED = String(import.meta.env.VITE_SUPABASE_AUTH_ENABLED ?? "false").toLowerCase() === "true";

function readRecoveryToken() {
  if (SUPABASE_AUTH_ENABLED) {
    const hash = window.location.hash.replace(/^#/, "");
    const params = new URLSearchParams(hash);
    return params.get("access_token") ?? "";
  }
  const query = new URLSearchParams(window.location.search);
  return query.get("token") ?? "";
}

type VaultMode =
  // Hesapta vault yok: sadece sifre degisir.
  | "none"
  // zkn-v2 profil: kurtarma anahtariyla private key korunur.
  | "recovery"
  // zkn-v1 profil: kurtarma envelope'u yok; vault ancak sifirlanabilir.
  | "legacy";

function toVaultProfile(response: PasswordResetPrepareResponse["vaultProfile"]): VaultProfilePayload | null {
  if (!response.configured || !response.publicKey || !response.encryptedPrivateKey || !response.kdf) {
    return null;
  }
  return {
    publicKey: response.publicKey,
    encryptedPrivateKey: response.encryptedPrivateKey,
    kdf: response.kdf,
    recoveryEnvelope: response.recoveryEnvelope ?? null,
  };
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const accessToken = useMemo(() => readRecoveryToken(), []);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryKey, setRecoveryKey] = useState("");
  const [discardVault, setDiscardVault] = useState(false);
  const [loading, setLoading] = useState(false);
  const [preparing, setPreparing] = useState(!SUPABASE_AUTH_ENABLED && Boolean(accessToken));
  const [email, setEmail] = useState("");
  const [vaultProfile, setVaultProfile] = useState<VaultProfilePayload | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const vaultMode: VaultMode = !vaultProfile
    ? "none"
    : isLegacyVaultProfile(vaultProfile) || !vaultProfile.recoveryEnvelope
      ? "legacy"
      : "recovery";

  useEffect(() => {
    if (SUPABASE_AUTH_ENABLED || !accessToken) return;
    let cancelled = false;
    void (async () => {
      try {
        const prepared = await prepareResetPassword({ token: accessToken });
        if (cancelled) return;
        setEmail(prepared.email);
        setVaultProfile(toVaultProfile(prepared.vaultProfile));
      } catch (error) {
        if (cancelled) return;
        setErrorMessage(
          error instanceof Error && error.message
            ? error.message
            : "Şifre sıfırlama bağlantısı geçersiz veya süresi dolmuş.",
        );
      } finally {
        if (!cancelled) setPreparing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

    if (!accessToken) {
      setErrorMessage("Geçerli bir şifre sıfırlama bağlantısı bulunamadı.");
      return;
    }
    const passwordProblem = validatePasswordStrength(password);
    if (passwordProblem) {
      setErrorMessage(passwordProblem);
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage("Şifreler eşleşmiyor.");
      return;
    }
    if (vaultMode === "recovery" && !discardVault && !isRecoveryKeyShapeValid(recoveryKey)) {
      setErrorMessage("Kurtarma anahtarı 32 karakter olmalıdır (XXXX-XXXX-... biçiminde).");
      return;
    }
    if (vaultMode !== "none" && discardVault) {
      const approved = window.confirm(
        "Vault sıfırlanacak: mevcut secret değerlerine erişim kalıcı olarak kaybolur (paylaşımlı projelerde başka bir üye anahtarı yeniden paylaşabilir). Devam edilsin mi?",
      );
      if (!approved) return;
    }

    try {
      setLoading(true);
      if (SUPABASE_AUTH_ENABLED) {
        await updatePasswordFromRecovery({ accessToken, password });
      } else {
        const credentials = await deriveCredentialKeys(password, email);
        if (vaultMode === "recovery" && !discardVault && vaultProfile) {
          let privateKey: CryptoKey;
          try {
            ({ privateKey } = await unlockVaultIdentityWithRecoveryKey(vaultProfile, recoveryKey));
          } catch {
            setErrorMessage("Kurtarma anahtarı hatalı.");
            return;
          }
          const rewrapped = await rewrapVaultIdentity(
            privateKey,
            vaultProfile.publicKey,
            credentials.vaultKey,
            credentials.kdf,
            { recoveryEnvelope: vaultProfile.recoveryEnvelope },
          );
          await updatePasswordFromRecovery({
            accessToken,
            password: credentials.authKey,
            vaultProfile: rewrapped.profile,
          });
        } else {
          await updatePasswordFromRecovery({
            accessToken,
            password: credentials.authKey,
            discardVault: vaultMode !== "none",
          });
        }
      }
      setSuccessMessage("Şifreniz güncellendi. Giriş sayfasına yönlendiriliyorsunuz.");
      window.setTimeout(() => navigate("/login", { replace: true }), 1200);
    } catch (error) {
      // Error-olmayan reddetmelerde de mesaj goster: aksi halde (ornegin
      // suresi dolmus token) buton donmesi durur ama hicbir geri bildirim
      // olmaz -> kullanici sessiz bir no-op ile takilir.
      setErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : "Şifre güncellenemedi. Bağlantı geçersiz veya süresi dolmuş olabilir.",
      );
    } finally {
      setLoading(false);
    }
  };

  const disabled = loading || preparing;

  return (
    <div className="auth-background flex min-h-screen items-center justify-center p-4">
      <Card className="auth-card w-full max-w-md">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)]">
            <FolderKey className="h-6 w-6" />
          </div>
          <CardTitle className="text-2xl">Şifre Yenile</CardTitle>
          <CardDescription>Yeni bir şifre belirleyin ve hesabınıza tekrar giriş yapın.</CardDescription>
        </CardHeader>
        <CardContent>
          {errorMessage && (
            <div className="mb-4 rounded-md border border-danger-500/30 bg-danger-500/10 px-3 py-2 text-sm text-danger-400">
              <p>{errorMessage}</p>
              <p className="mt-1.5">
                <Link to="/login" className="font-medium underline hover:no-underline">
                  Yeni bir şifre sıfırlama bağlantısı isteyin
                </Link>
              </p>
            </div>
          )}
          {successMessage && (
            <div className="mb-4 rounded-md border border-brand-500/30 bg-brand-500/10 px-3 py-2 text-sm text-brand-400">
              {successMessage}
            </div>
          )}

          <form className="space-y-4" onSubmit={(event) => void handleSubmit(event)}>
            <div className="space-y-2">
              <Label htmlFor="new-password">Yeni Şifre</Label>
              <Input
                id="new-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                disabled={disabled}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-password">Yeni Şifre Tekrar</Label>
              <Input
                id="confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                disabled={disabled}
              />
            </div>

            {vaultMode === "recovery" && (
              <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--muted)] p-3">
                <Label htmlFor="recovery-key">Kurtarma anahtarı</Label>
                <Input
                  id="recovery-key"
                  value={recoveryKey}
                  onChange={(event) => setRecoveryKey(event.target.value)}
                  placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={disabled || discardVault}
                  className="font-mono tracking-wider"
                />
                <p className="text-xs text-[var(--muted-foreground)]">
                  Vault'unuz şifrenizle korunuyor; secret'larınızı kaybetmemek için ilk kurulumda
                  size verilen kurtarma anahtarını girin.
                </p>
                <label className="flex items-start gap-2 text-sm text-[var(--muted-foreground)]">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={discardVault}
                    onChange={(event) => setDiscardVault(event.target.checked)}
                    disabled={disabled}
                  />
                  <span>Kurtarma anahtarım yok — vault sıfırlansın (mevcut secret'lara erişim kaybolur)</span>
                </label>
              </div>
            )}

            {vaultMode === "legacy" && (
              <div className="rounded-md border border-warning-500/40 bg-warning-500/10 p-3 text-sm text-[var(--foreground)]">
                <p>
                  Bu hesabın vault'u eski formatta ve kurtarma anahtarı yok. Şifre sıfırlandığında
                  vault <strong>sıfırlanır</strong>; mevcut secret değerlerine erişim kaybolur (paylaşımlı
                  projelerde başka bir üye anahtarı yeniden paylaşabilir).
                </p>
                <label className="mt-2 flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={discardVault}
                    onChange={(event) => setDiscardVault(event.target.checked)}
                    disabled={disabled}
                  />
                  <span>Anlıyorum, vault sıfırlansın</span>
                </label>
              </div>
            )}

            <Button
              type="submit"
              className="w-full"
              disabled={disabled || (vaultMode === "legacy" && !discardVault)}
            >
              {(loading || preparing) && <Loader2 className="h-4 w-4 animate-spin" />}
              {preparing ? "Bağlantı doğrulanıyor..." : loading ? "Güncelleniyor..." : "Şifreyi Güncelle"}
            </Button>
            <p className="text-center text-sm text-[var(--muted-foreground)]">
              <Link to="/login" className="text-[var(--primary)] hover:underline">Giriş ekranına dön</Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

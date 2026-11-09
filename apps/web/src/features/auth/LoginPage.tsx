import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ApiError, requestPasswordReset, resendEmailVerification } from "@core/api/client";
import { useAuth } from "@core/auth/AuthContext";
import { Button } from "@core/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@core/ui/Card";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { FolderKey, Loader2 } from "lucide-react";

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login, loading, isAuthenticated } = useAuth();

  // Davet baglantisi gibi akislar giristen sonra kaldiklari yere donebilsin.
  // Yalnizca uygulama ici yollar kabul edilir; disari yonlendirme yapilmaz.
  const nextParam = searchParams.get("next") ?? "";
  const redirectTo = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [legacyMigration, setLegacyMigration] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [resetEmail, setResetEmail] = useState("");
  const [showResetForm, setShowResetForm] = useState(false);
  const [resetMessage, setResetMessage] = useState("");
  const [unverifiedEmail, setUnverifiedEmail] = useState("");
  const [resendVerificationMessage, setResendVerificationMessage] = useState("");
  const [resendVerificationLoading, setResendVerificationLoading] = useState(false);

  useEffect(() => {
    if (isAuthenticated) {
      navigate(redirectTo, { replace: true });
    }
  }, [isAuthenticated, navigate, redirectTo]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage("");
    setUnverifiedEmail("");
    setResendVerificationMessage("");

    if (!email.trim() || !password.trim()) {
      setErrorMessage("E-posta ve şifre alanları zorunludur.");
      return;
    }

    try {
      if (legacyMigration) await login(email.trim(), password, { legacyMigration: true });
      else await login(email.trim(), password);
      navigate(redirectTo, { replace: true });
    } catch (error) {
      if (error instanceof ApiError && error.code === "email_not_verified") {
        const detail = error.detail as { email?: string } | undefined;
        setUnverifiedEmail(detail?.email ?? email.trim());
        setErrorMessage("E-posta adresinizi doğrulayın.");
        return;
      }
      if (error instanceof ApiError && error.status === 401) {
        setErrorMessage("E-posta veya şifre hatalı.");
        return;
      }
      if (error instanceof Error) {
        const msg = error.message;
        if (msg.includes("401") || msg.toLowerCase().includes("invalid") || msg.toLowerCase().includes("credentials")) {
          setErrorMessage("E-posta veya şifre hatalı.");
        } else if (msg.includes("fetch") || msg.includes("network") || msg.includes("Failed")) {
          setErrorMessage("Sunucuya bağlanılamıyor. Lütfen tekrar deneyin.");
        } else {
          setErrorMessage(msg || "Giriş başarısız.");
        }
      }
    } finally {
      setPassword("");
    }
  };

  const handleResendVerification = async () => {
    if (!unverifiedEmail) return;
    setResendVerificationMessage("");
    try {
      setResendVerificationLoading(true);
      await resendEmailVerification({ email: unverifiedEmail });
      setResendVerificationMessage("Doğrulama bağlantısı e-posta adresinize gönderildi.");
    } catch (error) {
      if (error instanceof Error) {
        setResendVerificationMessage(error.message || "Doğrulama bağlantısı gönderilemedi.");
      }
    } finally {
      setResendVerificationLoading(false);
    }
  };

  const handlePasswordReset = async (event: React.FormEvent) => {
    event.preventDefault();
    setResetMessage("");
    setErrorMessage("");

    const targetEmail = resetEmail.trim() || email.trim();
    if (!targetEmail) {
      setErrorMessage("Şifre sıfırlama için e-posta adresi gereklidir.");
      return;
    }

    try {
      await requestPasswordReset({ email: targetEmail });
      setResetMessage("Şifre sıfırlama bağlantısı e-posta adresinize gönderildi.");
    } catch (error) {
      if (error instanceof Error) {
        setErrorMessage(error.message || "Şifre sıfırlama bağlantısı gönderilemedi.");
      }
    }
  };

  return (
    <div className="auth-background flex min-h-screen items-center justify-center p-4">
      <Card className="auth-card w-full max-w-md">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)]">
            <FolderKey className="h-6 w-6" />
          </div>
          <CardTitle className="text-2xl">Giriş Yap</CardTitle>
          <CardDescription>API anahtarlarınızı yönetmek için giriş yapın.</CardDescription>
        </CardHeader>
        <CardContent>
          {errorMessage && (
            <div role="alert" className="mb-4 rounded-md border border-danger-500/30 bg-danger-500/10 px-3 py-2 text-sm text-danger-400">
              {errorMessage}
            </div>
          )}

          {unverifiedEmail && (
            <div className="mb-4 space-y-2 rounded-md border border-[var(--border)] bg-[var(--muted)] p-3 text-sm">
              <p className="text-[var(--muted-foreground)]">
                <strong className="text-[var(--foreground)]">{unverifiedEmail}</strong> adresine
                gönderilen bağlantıyla hesabınızı doğrulayın.
              </p>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => void handleResendVerification()}
                disabled={resendVerificationLoading}
              >
                {resendVerificationLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                {resendVerificationLoading
                  ? "Gönderiliyor..."
                  : "Doğrulama Bağlantısını Tekrar Gönder"}
              </Button>
              {resendVerificationMessage && (
                <p className="text-brand-400">{resendVerificationMessage}</p>
              )}
            </div>
          )}

          <form className="space-y-4" onSubmit={(event) => void handleSubmit(event)}>
            <div className="space-y-2">
              <Label htmlFor="email">E-posta</Label>
              <Input
                id="email"
                type="email"
                placeholder="ornek@sirket.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                autoFocus
                disabled={loading}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">Şifre</Label>
              <Input
                id="password"
                type="password"
                placeholder="Şifrenizi girin"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                disabled={loading}
              />
            </div>

            <div className="space-y-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={legacyMigration} onChange={(event) => setLegacyMigration(event.target.checked)} disabled={loading} />
                Eski hesabımı taşıyorum
              </label>
              {legacyMigration && (
                <p className="text-[var(--muted-foreground)]">
                  Yalnız önceki sürüm hesabınız için seçin. Eski giriş doğrulaması için şifreniz sunucuya gönderilir; ardından tek şifre modeline geçiş tamamlanır.
                </p>
              )}
            </div>

            <Button type="submit" className="w-full" disabled={loading}>
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {loading ? "Giriş yapılıyor..." : "Giriş Yap"}
            </Button>
          </form>

          <div className="mt-4 space-y-4">
            <button
              type="button"
              className="w-full text-center text-sm text-[var(--primary-text)] hover:underline cursor-pointer"
              onClick={() => setShowResetForm((prev) => !prev)}
            >
              {showResetForm ? "Şifre sıfırlama formunu kapat" : "Şifremi unuttum"}
            </button>

            {showResetForm && (
              <div className="rounded-md border border-[var(--border)] bg-[var(--muted)] p-4">
                <form className="space-y-3" onSubmit={(event) => void handlePasswordReset(event)}>
                  <div className="space-y-2">
                    <Label htmlFor="reset-email">Şifre sıfırlama e-postası</Label>
                    <Input
                      id="reset-email"
                      type="email"
                      placeholder="ornek@sirket.com"
                      value={resetEmail}
                      onChange={(event) => setResetEmail(event.target.value)}
                      autoComplete="email"
                      disabled={loading}
                    />
                  </div>
                  <Button type="submit" variant="outline" className="w-full" disabled={loading}>
                    Sıfırlama Bağlantısı Gönder
                  </Button>
                </form>
                {resetMessage && (
                  <p className="mt-2 text-sm text-brand-400">{resetMessage}</p>
                )}
              </div>
            )}
          </div>

          <p className="mt-4 text-center text-sm text-[var(--muted-foreground)]">
            Hesabın yok mu?{" "}
            <Link to="/register" className="text-[var(--primary-text)] hover:underline">
              Kayıt Ol
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

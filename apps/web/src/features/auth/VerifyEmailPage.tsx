import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError, resendEmailVerification, verifyEmail } from "@core/api/client";
import { deriveCredentialKeys } from "@core/crypto/vaultIdentity";
import { Button } from "@core/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@core/ui/Card";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { FolderKey, Loader2 } from "lucide-react";

type Status = "verifying" | "success" | "error" | "missing" | "password";

function readToken() {
  const query = new URLSearchParams(window.location.search);
  return query.get("token")?.trim() ?? "";
}

export function VerifyEmailPage() {
  const navigate = useNavigate();
  const token = useMemo(() => readToken(), []);
  const [status, setStatus] = useState<Status>(token ? "verifying" : "missing");
  const [errorMessage, setErrorMessage] = useState("");
  const [resendEmail, setResendEmail] = useState("");
  const [resendMessage, setResendMessage] = useState("");
  const [resendError, setResendError] = useState("");
  const [resendLoading, setResendLoading] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const verification = useRef<ReturnType<typeof verifyEmail> | null>(null);

  useEffect(() => {
    if (!token) return;
    verification.current ??= verifyEmail({ token });
    const result = verification.current;
    let cancelled = false;

    (async () => {
      try {
        await result;
        if (cancelled) return;
        setStatus("success");
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.code === "INVITE_PASSWORD_REQUIRED") {
          const detail = error.detail as { email?: string } | undefined;
          if (detail?.email) {
            setInviteEmail(detail.email);
            setStatus("password");
            return;
          }
        }
        setStatus("error");
        if (error instanceof Error) {
          setErrorMessage(error.message || "Doğrulama bağlantısı geçersiz veya süresi dolmuş.");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (status !== "success") return;
    const timer = window.setTimeout(() => navigate("/login", { replace: true }), 1800);
    return () => window.clearTimeout(timer);
  }, [status, navigate]);

  const confirmInvite = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage("");
    setSubmitting(true);
    try {
      const { authKey } = await deriveCredentialKeys(password, inviteEmail);
      await verifyEmail({ token, authKey });
      setPassword("");
      setStatus("success");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Davet doğrulanamadı.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async (event: React.FormEvent) => {
    event.preventDefault();
    setResendError("");
    setResendMessage("");

    const target = resendEmail.trim();
    if (!target) {
      setResendError("E-posta adresi gereklidir.");
      return;
    }

    try {
      setResendLoading(true);
      await resendEmailVerification({ email: target });
      setResendMessage("Doğrulama bağlantısı e-posta adresinize gönderildi.");
    } catch (error) {
      if (error instanceof Error) {
        setResendError(error.message || "Doğrulama bağlantısı gönderilemedi.");
      }
    } finally {
      setResendLoading(false);
    }
  };

  return (
    <div className="auth-background flex min-h-screen items-center justify-center p-4">
      <Card className="auth-card w-full max-w-md">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)]">
            <FolderKey className="h-6 w-6" />
          </div>
          <CardTitle className="text-2xl">E-posta Doğrulama</CardTitle>
          <CardDescription>
            {status === "verifying" && "Doğrulama bağlantınız kontrol ediliyor..."}
            {status === "success" && "E-postanız doğrulandı. Giriş sayfasına yönlendiriliyorsunuz."}
            {status === "error" && "Doğrulama bağlantısı geçersiz veya süresi dolmuş."}
            {status === "missing" && "Doğrulama bağlantısı bulunamadı."}
            {status === "password" && "Daveti tamamlamak için Keywise şifrenizi girin."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {status === "password" && (
            <form className="space-y-4" onSubmit={confirmInvite}>
              <p className="text-sm text-[var(--muted-foreground)]">{inviteEmail}</p>
              <div className="space-y-2">
                <Label htmlFor="invite-confirm-password">Keywise şifresi</Label>
                <Input id="invite-confirm-password" type="password" autoComplete="current-password" required
                  value={password} onChange={event => setPassword(event.target.value)} disabled={submitting} />
              </div>
              {errorMessage && <p role="alert" className="text-sm text-danger-400">{errorMessage}</p>}
              <Button type="submit" className="w-full" disabled={submitting || !password}>
                {submitting ? "Doğrulanıyor…" : "Daveti doğrula"}
              </Button>
            </form>
          )}
          {status === "verifying" && (
            <div className="flex items-center justify-center gap-2 py-6 text-sm text-[var(--muted-foreground)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Doğrulanıyor...
            </div>
          )}

          {status === "success" && (
            <div className="space-y-4">
              <div className="rounded-md border border-brand-500/30 bg-brand-500/10 px-3 py-2 text-sm text-brand-400">
                Hesabınız doğrulandı.
              </div>
              {/* Timer'a guvenme: arka plandaki sekmede setTimeout kisitlanabilir.
                  Kullaniciya her zaman manuel bir cikis yolu sun. */}
              <Button className="w-full" onClick={() => navigate("/login", { replace: true })}>
                Giriş Yap
              </Button>
            </div>
          )}

          {(status === "error" || status === "missing") && (
            <div className="space-y-4">
              {errorMessage && (
                <div className="rounded-md border border-danger-500/30 bg-danger-500/10 px-3 py-2 text-sm text-danger-400">
                  {errorMessage}
                </div>
              )}
              <form className="space-y-3" onSubmit={(event) => void handleResend(event)}>
                <div className="space-y-2">
                  <Label htmlFor="resend-email">Doğrulama e-postasını tekrar gönder</Label>
                  <Input
                    id="resend-email"
                    type="email"
                    placeholder="ornek@sirket.com"
                    value={resendEmail}
                    onChange={(event) => setResendEmail(event.target.value)}
                    autoComplete="email"
                    disabled={resendLoading}
                  />
                </div>
                <Button type="submit" className="w-full" disabled={resendLoading}>
                  {resendLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                  {resendLoading ? "Gönderiliyor..." : "Bağlantıyı Tekrar Gönder"}
                </Button>
                {resendError && (
                  <p className="text-sm text-danger-400">{resendError}</p>
                )}
                {resendMessage && (
                  <p className="text-sm text-brand-400">{resendMessage}</p>
                )}
              </form>
            </div>
          )}

          <p className="mt-6 text-center text-sm text-[var(--muted-foreground)]">
            <Link to="/login" className="text-[var(--primary-text)] hover:underline">
              Giriş ekranına dön
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

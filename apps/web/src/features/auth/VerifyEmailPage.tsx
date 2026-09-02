import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { resendEmailVerification, verifyEmail } from "@core/api/client";
import { Button } from "@core/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@core/ui/Card";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { FolderKey, Loader2 } from "lucide-react";

type Status = "verifying" | "success" | "error" | "missing";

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
  const hasRun = useRef(false);

  useEffect(() => {
    if (!token || hasRun.current) {
      return;
    }
    hasRun.current = true;
    let cancelled = false;

    (async () => {
      try {
        await verifyEmail({ token });
        if (cancelled) return;
        setStatus("success");
        window.setTimeout(() => {
          if (!cancelled) navigate("/login", { replace: true });
        }, 1800);
      } catch (error) {
        if (cancelled) return;
        setStatus("error");
        if (error instanceof Error) {
          setErrorMessage(error.message || "Doğrulama bağlantısı geçersiz veya süresi dolmuş.");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [token, navigate]);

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
          </CardDescription>
        </CardHeader>
        <CardContent>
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

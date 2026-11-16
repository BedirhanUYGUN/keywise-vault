import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { registerWithProfile, resendEmailVerification, type RegisterOrganizationMode, type RegisterPurpose } from "@core/api/client";
import { validatePasswordStrength } from "@core/auth/passwordRules";
import { deriveCredentialKeys } from "@core/crypto/vaultIdentity";
import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { Select } from "@core/ui/Select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@core/ui/Card";
import { FolderKey, Loader2 } from "lucide-react";

const purposeOptions: Array<{ label: string; value: RegisterPurpose }> = [
  { label: "Bireysel", value: "personal" },
  { label: "Organizasyon", value: "organization" },
];

const organizationModeOptions: Array<{ label: string; value: RegisterOrganizationMode }> = [
  { label: "Organizasyon oluştur", value: "create" },
  { label: "Key ile organizasyona katıl", value: "join" },
];

function mapRegisterErrorMessage(rawMessage: string): string {
  const message = rawMessage.trim();
  const normalized = message.toLowerCase();

  if (normalized.includes("başka bir e-posta adresine")) return message;

  if (normalized.includes("already") || normalized.includes("email already registered") || normalized.includes("409") || normalized.includes("zaten kayitli")) {
    return "Bu e-posta adresi zaten kayıtlı. Şifrenizi hatırlamıyorsanız, giriş sayfasındaki 'Şifremi unuttum' seçeneğini kullanın.";
  }
  if (normalized.includes("invite") || normalized.includes("davet") || normalized.includes("400")) {
    return "Kayıt bilgileri geçersiz veya davet key hatalı.";
  }
  if (normalized.includes("fetch") || normalized.includes("network") || normalized.includes("failed")) {
    return "Sunucuya bağlanılamıyor. Lütfen tekrar deneyin.";
  }
  if (normalized.includes("password must include at least one special character")) {
    return "Şifre en az bir özel karakter içermelidir.";
  }

  try {
    const parsed = JSON.parse(message) as {
      detail?: string | Array<{ msg?: string }>;
      message?: string;
    };
    const detail = parsed.detail;
    if (typeof detail === "string" && detail.trim()) return mapRegisterErrorMessage(detail);
    if (Array.isArray(detail)) {
      const msg = detail.find((item) => typeof item?.msg === "string" && item.msg.trim())?.msg?.trim();
      if (msg) return mapRegisterErrorMessage(msg);
    }
    if (typeof parsed.message === "string" && parsed.message.trim()) return mapRegisterErrorMessage(parsed.message);
  } catch { /* not JSON */ }

  return "Kayıt işlemi başarısız.";
}

export function RegisterPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const inviteFromQuery = searchParams.get("inviteCode")?.trim() ?? "";
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [purpose, setPurpose] = useState<RegisterPurpose>(inviteFromQuery ? "organization" : "personal");
  const [organizationMode, setOrganizationMode] = useState<RegisterOrganizationMode>(inviteFromQuery ? "join" : "create");
  const [organizationName, setOrganizationName] = useState("");
  const [inviteCode, setInviteCode] = useState(inviteFromQuery);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [issuedInviteCode, setIssuedInviteCode] = useState<string | null>(null);
  const [verificationEmail, setVerificationEmail] = useState("");
  const [invitedTeam, setInvitedTeam] = useState<string | null>(null);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessage] = useState("");

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage("");

    if (!firstName.trim() || !lastName.trim() || !email.trim() || !password.trim()) {
      setErrorMessage("Tüm alanlar zorunludur.");
      return;
    }
    const passwordProblem = validatePasswordStrength(password);
    if (passwordProblem) {
      setErrorMessage(passwordProblem);
      return;
    }
    if (purpose === "organization" && organizationMode === "create" && !organizationName.trim()) {
      setErrorMessage("Organizasyon adı zorunludur.");
      return;
    }
    if (purpose === "organization" && organizationMode === "join" && !inviteCode.trim()) {
      setErrorMessage("Davet key alanı zorunludur.");
      return;
    }

    setLoading(true);
    try {
      // ADR-009: sunucuya ham sifre degil turetilmis authKey gider; vault
      // anahtari ilk giriste ayni sifreden turetilir.
      const credentials = await deriveCredentialKeys(password, email.trim());
      const result = await registerWithProfile({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        password: credentials.authKey,
        purpose,
        organizationMode: purpose === "organization" ? organizationMode : "create",
        organizationName: purpose === "organization" && organizationMode === "create" ? organizationName.trim() : undefined,
        inviteCode: purpose === "organization" && organizationMode === "join" ? inviteCode.trim() : undefined,
      });

      if (result.inviteCode) {
        setIssuedInviteCode(result.inviteCode);
      }
      setInvitedTeam(result.teamName ?? null);
      setVerificationEmail(email.trim());
    } catch (error) {
      if (error instanceof Error) {
        setErrorMessage(mapRegisterErrorMessage(error.message));
      } else {
        setErrorMessage("Kayıt işlemi başarısız.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-background flex min-h-screen items-center justify-center p-4">
      <Card className="auth-card w-full max-w-md">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)]">
            <FolderKey className="h-6 w-6" />
          </div>
          <CardTitle className="text-2xl">Kayıt Ol</CardTitle>
          <CardDescription>Hesap oluşturun ve çalışma alanına erişin.</CardDescription>
        </CardHeader>
        <CardContent>
          {inviteFromQuery && !issuedInviteCode && (
            <div className="mb-4 rounded-md border border-brand-500/30 bg-brand-500/10 px-3 py-2 text-sm text-brand-400">
              Davetin gönderildiği e-posta adresiyle kayıt olun.
            </div>
          )}

          {issuedInviteCode && (
            <div className="mb-4 space-y-3 rounded-md border border-brand-500/30 bg-brand-500/10 p-4">
              <p className="text-sm font-medium text-brand-400">Organizasyon davet key oluşturuldu:</p>
              <code className="block rounded bg-[var(--muted)] px-3 py-2 font-mono text-sm">{issuedInviteCode}</code>
              <p className="text-xs text-[var(--muted-foreground)]">Bu key'i ekibinizle paylaşabilirsiniz. Kaydetmeden sayfadan ayrılmayın.</p>
            </div>
          )}

          {verificationEmail && (
            <div className="space-y-3 rounded-md border border-brand-500/30 bg-brand-500/10 p-4">
              <p className="text-sm font-medium text-brand-400">Doğrulama e-postası gönderildi</p>
              <p className="text-sm text-[var(--muted-foreground)]">
                <strong className="text-[var(--foreground)]">{verificationEmail}</strong> adresine gönderilen
                bağlantıyla hesabınızı doğrulayın. Giriş yapmadan önce e-postanızı doğrulamanız gerekiyor.
              </p>
              {invitedTeam && <p className="text-sm text-[var(--muted-foreground)]">
                Adresinizi doğruladığınızda <strong>{invitedTeam}</strong> ekibine katılacaksınız.
              </p>}
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={async () => {
                  setResendMessage("");
                  try {
                    setResendLoading(true);
                    await resendEmailVerification({ email: verificationEmail });
                    setResendMessage("Doğrulama bağlantısı tekrar gönderildi.");
                  } catch (err) {
                    if (err instanceof Error) {
                      setResendMessage(err.message || "Doğrulama bağlantısı gönderilemedi.");
                    }
                  } finally {
                    setResendLoading(false);
                  }
                }}
                disabled={resendLoading}
              >
                {resendLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                {resendLoading ? "Gönderiliyor..." : "Bağlantıyı Tekrar Gönder"}
              </Button>
              {resendMessage && (
                <p className="text-sm text-brand-400">{resendMessage}</p>
              )}
              <Button className="w-full" onClick={() => navigate("/login", { replace: true })}>
                Giriş ekranına dön
              </Button>
            </div>
          )}

          {!verificationEmail && (
            <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
              {errorMessage && (
                <div className="rounded-md border border-danger-500/30 bg-danger-500/10 px-3 py-2 text-sm text-danger-400">
                  {errorMessage}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="firstName">İsim</Label>
                  <Input id="firstName" value={firstName} onChange={(e) => setFirstName(e.target.value)} disabled={loading} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lastName">Soyisim</Label>
                  <Input id="lastName" value={lastName} onChange={(e) => setLastName(e.target.value)} disabled={loading} />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="reg-email">E-posta</Label>
                <Input id="reg-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" disabled={loading} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="reg-password">Şifre</Label>
                <Input id="reg-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" disabled={loading} />
              </div>

              <div className="space-y-2">
                <Label>Ne için kullanacaksınız?</Label>
                <Select value={purpose} onChange={(e) => setPurpose(e.target.value as RegisterPurpose)} disabled={loading}>
                  {purposeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {purpose === "personal"
                    ? "Bireysel kullanım: anahtarlar yalnızca size ait olur, ekip yönetimi ekranları gizlenir."
                    : "Organizasyon: anahtarları ekiple paylaşır, kullanıcı ve erişim yönetimi açılır."}
                </p>
              </div>

              {purpose === "organization" && (
                <>
                  <div className="space-y-2">
                    <Label>Organizasyon seçimi</Label>
                    <Select value={organizationMode} onChange={(e) => setOrganizationMode(e.target.value as RegisterOrganizationMode)} disabled={loading}>
                      {organizationModeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </Select>
                  </div>

                  {organizationMode === "create" && (
                    <div className="space-y-2">
                      <Label htmlFor="orgName">Organizasyon adı</Label>
                      <Input id="orgName" value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} disabled={loading} />
                    </div>
                  )}

                  {organizationMode === "join" && (
                    <div className="space-y-2">
                      <Label htmlFor="inviteCode">Davet key</Label>
                      <Input id="inviteCode" value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} disabled={loading} />
                    </div>
                  )}
                </>
              )}

              <Button type="submit" className="w-full" disabled={loading}>
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                {loading ? "Kayıt oluşturuluyor..." : "Kayıt Ol"}
              </Button>

              <p className="text-center text-sm text-[var(--muted-foreground)]">
                Zaten hesabın var mı?{" "}
                <Link to="/login" className="text-[var(--primary-text)] hover:underline">Giriş Yap</Link>
              </p>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

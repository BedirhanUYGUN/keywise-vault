import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import { acceptOrganizationInvite } from "@core/api/client";
import { useAuth } from "@core/auth/AuthContext";
import { Button } from "@core/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@core/ui/Card";
import { Spinner } from "@core/ui/Spinner";

type Durum = "hazirlaniyor" | "katiliyor" | "katildi" | "hata" | "giris-gerekli" | "dogrulama-bekliyor";

/**
 * Davet baglantisinin acildigi sayfa (`/join?code=...`).
 *
 * Oturum acikken davet dogrudan kabul edilir. Oturum yoksa kod korunarak
 * kayit/giris ekranina yonlendirilir; kullanicinin kodu elle tasimasi gerekmez.
 */
export function JoinPage() {
  const [searchParams] = useSearchParams();
  const code = searchParams.get("code")?.trim() ?? "";
  const { isAuthenticated, initializing, refreshUser, logout } = useAuth();
  const navigate = useNavigate();

  const [durum, setDurum] = useState<Durum>("hazirlaniyor");
  const [hata, setHata] = useState("");
  const [target, setTarget] = useState<{ name: string; team: boolean } | null>(null);
  const denendi = useRef(false);

  useEffect(() => {
    if (!code) {
      setDurum("hata");
      setHata("Davet bağlantısı eksik veya bozuk görünüyor.");
      return;
    }
    if (initializing) return;
    if (!isAuthenticated) {
      setDurum("giris-gerekli");
      return;
    }
    // Etkin sekmede iki kez calismasin: davet tek kullanimlik olabilir.
    if (denendi.current) return;
    denendi.current = true;

    setDurum("katiliyor");
    void (async () => {
      try {
        const sonuc = await acceptOrganizationInvite(code);
        setTarget({ name: sonuc.teamName ?? sonuc.projectName ?? "", team: Boolean(sonuc.teamName) });
        if (sonuc.pendingVerification) {
          setDurum("dogrulama-bekliyor");
          return;
        }
        setDurum("katildi");
        // Yeni proje uyeligi oturum bilgisine yansisin (nav ve yetkiler).
        await refreshUser?.();
      } catch (error) {
        setDurum("hata");
        setHata(
          error instanceof Error && error.message
            ? error.message
            : "Davet kabul edilemedi.",
        );
      }
    })();
  }, [code, initializing, isAuthenticated, refreshUser]);

  const loginLink = `/login?next=${encodeURIComponent(`/join?code=${encodeURIComponent(code)}`)}`;

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Ekibe katıl</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {(durum === "hazirlaniyor" || durum === "katiliyor") && (
            <div className="flex items-center gap-3 text-sm text-[var(--muted-foreground)]">
              <Spinner />
              <span>Davet kontrol ediliyor…</span>
            </div>
          )}

          {durum === "giris-gerekli" && (
            <>
              <p className="text-sm text-[var(--muted-foreground)]">
                Davetin gönderildiği e-posta adresiyle giriş yapın. Hesabınız yoksa bu davetle
                yeni bir hesap oluşturabilirsiniz.
              </p>
              <div className="flex gap-2">
                <Button
                  onClick={() => navigate(loginLink)}
                >
                  Giriş yap
                </Button>
                <Button
                  variant="outline"
                  onClick={() => navigate(`/register?inviteCode=${encodeURIComponent(code)}`)}
                >
                  Hesap oluştur
                </Button>
              </div>
            </>
          )}

          {durum === "dogrulama-bekliyor" && (
            <p role="status" className="text-sm text-[var(--foreground)]">
              Daveti tamamlamak için e-postanıza gönderilen doğrulama bağlantısını açın.
            </p>
          )}

          {durum === "katildi" && target && (
            <>
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-brand-400" />
                <p className="text-sm text-[var(--foreground)]">
                  <strong>{target.name}</strong> {target.team ? "ekibine katıldınız." : "projesine katıldınız."}
                </p>
              </div>
              <p className="text-sm text-[var(--muted-foreground)]">
                {target.team
                  ? "Ekibe atanan projeleri izinlerinize göre görebilirsiniz. Kayıt değerlerini açmak için yöneticinizin kasa erişimini paylaşması gerekebilir."
                  : "Değerleri görebilmeniz için proje yöneticisinin kasa erişimini sizin için bir kez paylaşması gerekiyor."}
              </p>
              <Button onClick={() => navigate("/projects", { replace: true })}>
                Projelere git
              </Button>
            </>
          )}

          {durum === "hata" && (
            <>
              <div className="flex items-start gap-3">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-danger-400" />
                <p className="text-sm text-[var(--foreground)]">{hata}</p>
              </div>
              <Button variant="outline" onClick={() => navigate("/projects")}>
                Projelere dön
              </Button>
              {code && isAuthenticated && hata.includes("başka bir e-posta adresine") && (
                <Button className="ml-2" onClick={async () => {
                  try { await logout(); navigate(loginLink, { replace: true }); }
                  catch { setHata("Oturum kapatılamadı. Tekrar deneyin."); }
                }}>Başka hesapla giriş yap</Button>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

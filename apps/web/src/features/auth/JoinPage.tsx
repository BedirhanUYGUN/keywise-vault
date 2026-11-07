import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import { acceptOrganizationInvite } from "@core/api/client";
import { useAuth } from "@core/auth/AuthContext";
import { Button } from "@core/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@core/ui/Card";
import { Spinner } from "@core/ui/Spinner";

type Durum = "hazirlaniyor" | "katiliyor" | "katildi" | "hata" | "giris-gerekli";

/**
 * Davet baglantisinin acildigi sayfa (`/join?code=...`).
 *
 * Oturum acikken davet dogrudan kabul edilir. Oturum yoksa kod korunarak
 * kayit/giris ekranina yonlendirilir; kullanicinin kodu elle tasimasi gerekmez.
 */
export function JoinPage() {
  const [searchParams] = useSearchParams();
  const code = searchParams.get("code")?.trim() ?? "";
  const { isAuthenticated, initializing, refreshUser } = useAuth();
  const navigate = useNavigate();

  const [durum, setDurum] = useState<Durum>("hazirlaniyor");
  const [hata, setHata] = useState("");
  const [projeAdi, setProjeAdi] = useState("");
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
        setProjeAdi(sonuc.projectName);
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
                Davete katılmak için hesabınıza giriş yapın. Hesabınız yoksa bu davetle
                yeni bir hesap oluşturabilirsiniz.
              </p>
              <div className="flex gap-2">
                <Button
                  onClick={() =>
                    navigate(`/login?next=${encodeURIComponent(`/join?code=${code}`)}`)
                  }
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

          {durum === "katildi" && (
            <>
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-brand-400" />
                <p className="text-sm text-[var(--foreground)]">
                  <strong>{projeAdi}</strong> projesine katıldınız.
                </p>
              </div>
              <p className="text-sm text-[var(--muted-foreground)]">
                Değerleri görebilmeniz için proje yöneticisinin kasa erişimini sizin için
                bir kez paylaşması gerekiyor. Paylaşılana kadar liste boş görünür.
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
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

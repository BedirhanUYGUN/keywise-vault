import { useEffect, useState } from "react";
import { Download, Trash2, TriangleAlert } from "lucide-react";
import { deleteMyAccount, exportMyData } from "@core/api/client";
import { useAuth } from "@core/auth/AuthContext";
import { deriveCredentialKeys } from "@core/crypto/vaultIdentity";
import { assertVaultGeneration, getVaultGeneration, subscribeVaultLock } from "@core/crypto/vaultLifecycle";
import { Button } from "@core/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@core/ui/Card";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { useAppUi } from "@core/ui/AppUiContext";

/**
 * Hesap ve veriler karti.
 *
 * KVKK m.7 / GDPR m.17 (silme) ve GDPR m.20 (tasinabilirlik) icin gereken iki
 * islem kullanicinin kendi elinde olmali; destek talebine baglanmamali.
 */
export function AccountDataCard() {
  const { logout, user } = useAuth();
  const { showToast } = useAppUi();

  const [indiriliyor, setIndiriliyor] = useState(false);
  const [silmeAcik, setSilmeAcik] = useState(false);
  const [sifre, setSifre] = useState("");
  const [siliniyor, setSiliniyor] = useState(false);
  const [hata, setHata] = useState("");
  useEffect(() => subscribeVaultLock(() => setSifre("")), []);

  const handleExport = async () => {
    setIndiriliyor(true);
    try {
      const veri = await exportMyData();
      const blob = new Blob([JSON.stringify(veri, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const baglanti = document.createElement("a");
      baglanti.href = url;
      baglanti.download = `keywise-verilerim-${new Date().toISOString().slice(0, 10)}.json`;
      baglanti.click();
      URL.revokeObjectURL(url);
      showToast("Verileriniz indirildi", "success");
    } catch (error) {
      if (error instanceof Error) showToast(error.message, "error");
    } finally {
      setIndiriliyor(false);
    }
  };

  const handleDelete = async () => {
    if (!sifre.trim() || !user?.email) return;
    const generation = getVaultGeneration();
    setSiliniyor(true);
    setHata("");
    try {
      const credentials = await deriveCredentialKeys(sifre, user.email);
      assertVaultGeneration(generation);
      await deleteMyAccount(credentials.authKey);
      // Hesap gitti; oturumu da kapatip giris ekranina donuyoruz.
      await logout();
    } catch (error) {
      if (error instanceof Error) setHata(error.message);
    } finally {
      setSifre("");
      setSiliniyor(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Download className="h-4 w-4" />
          Hesap ve veriler
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-2">
          <p className="text-sm text-[var(--muted-foreground)]">
            Hesabınızla ilgili sunucuda tutulan her şeyi JSON olarak indirebilirsiniz:
            profil, projeler, kayıtlar ve denetim geçmişi. Kayıt değerleri şifreli
            olarak çıkar — sunucu bunları zaten çözemez.
          </p>
          <Button variant="outline" disabled={indiriliyor} onClick={() => void handleExport()}>
            <Download className="h-4 w-4" />
            {indiriliyor ? "Hazırlanıyor…" : "Verilerimi indir"}
          </Button>
        </div>

        <div className="space-y-3 border-t border-[var(--border)] pt-5">
          <div className="flex items-start gap-3">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-danger-400" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-[var(--foreground)]">Hesabı sil</p>
              <p className="text-sm text-[var(--muted-foreground)]">
                Hesabınız, projeleriniz ve tüm kayıtlarınız kalıcı olarak silinir.
                Geri alınamaz. Silmeden önce verilerinizi indirmek isteyebilirsiniz.
                Ekibinizde başka kullanıcı varsa önce onları kaldırmanız gerekir.
              </p>
            </div>
          </div>

          {!silmeAcik ? (
            <Button variant="outline" onClick={() => setSilmeAcik(true)}>
              <Trash2 className="h-4 w-4" />
              Hesabımı silmek istiyorum
            </Button>
          ) : (
            <div className="space-y-3 rounded-lg border border-danger-400/40 p-4">
              <div className="space-y-1.5">
                <Label htmlFor="delete-password">Onaylamak için şifrenizi girin</Label>
                <Input
                  id="delete-password"
                  type="password"
                  value={sifre}
                  onChange={(event) => setSifre(event.target.value)}
                  placeholder="Şifreniz"
                />
              </div>
              {hata && <p className="text-sm text-danger-400">{hata}</p>}
              <div className="flex gap-2">
                <Button
                  variant="destructive"
                  disabled={!sifre.trim() || siliniyor}
                  onClick={() => void handleDelete()}
                >
                  {siliniyor ? "Siliniyor…" : "Hesabı kalıcı olarak sil"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setSilmeAcik(false);
                    setSifre("");
                    setHata("");
                  }}
                >
                  Vazgeç
                </Button>
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

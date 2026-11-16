import { KeyRound, ShieldAlert } from "lucide-react";
import { Link } from "react-router-dom";

import type { AccountType } from "@core/types";

/**
 * Kasa erisimi durumunu anlatan bilgi seridi.
 *
 * Zero-knowledge mimaride bir uye, proje anahtari kendisi icin sarilana kadar
 * hicbir siri cozemez. Bunu sessizce bos/okunamayan bir liste olarak gostermek
 * "uygulama bozuk" hissi veriyordu; durum acikca anlatiliyor.
 */
export function VaultAccessNotice({
  vaultKeyReady,
  pendingVaultKeys,
  canInitializeVault = false,
  accountType = "personal",
  companyAdmin = false,
}: {
  vaultKeyReady: boolean;
  pendingVaultKeys: number;
  /** Ilk kaydi ekleyebilen proje yoneticisine bilgi verir; yetki vermez. */
  canInitializeVault?: boolean;
  accountType?: AccountType;
  companyAdmin?: boolean;
}) {
  const companyAccount = accountType === "company";

  if (!vaultKeyReady && canInitializeVault) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-brand-500/30 bg-brand-500/10 p-4">
        <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-brand-400" />
        <div className="space-y-1">
          <p className="text-sm font-medium text-[var(--foreground)]">
            İlk anahtarı eklemeye hazırsınız
          </p>
          <p className="text-sm text-[var(--muted-foreground)]">
            İlk anahtarı eklediğinizde proje kasası bu cihazda otomatik oluşturulur.
            Değerler cihazınızda şifrelenir; sunucu kasa anahtarını görmez.
          </p>
        </div>
      </div>
    );
  }

  if (!vaultKeyReady) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-warning-500/30 bg-warning-500/10 p-4">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning-500" />
        <div className="space-y-1">
          <p className="text-sm font-medium text-[var(--foreground)]">
            Bu projenin anahtarlarını henüz açamıyorsunuz
          </p>
          <p className="text-sm text-[var(--muted-foreground)]">
            {companyAdmin ? (
              <>Bu eski kasanın erişimi henüz aktarılmamış. Anahtarı olan biri <strong>Ayarlar → Güvenlik → Şirket kasa erişimi</strong> bölümünden tek seferlik aktarımı tamamlayabilir.</>
            ) : companyAccount ? (
              <>
                Değerler yalnızca sizin cihazınızda çözülebilir. Bunun için şirket yöneticisinin
                kasa erişimini sizin için bir kez paylaşması gerekiyor. Yönetici bunu
                <span className="whitespace-nowrap"> “Ekip &amp; Erişim”</span> ekranından yapar.
                Paylaşıldıktan sonra bu uyarı kaybolur.
              </>
            ) : (
              <>
                Bu cihazda bu proje için kasa erişimi bulunamadı. Kasa erişimi geri
                kazanılana kadar mevcut değerler açılamaz.
              </>
            )}
          </p>
        </div>
      </div>
    );
  }

  if (pendingVaultKeys > 0) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-brand-500/30 bg-brand-500/10 p-4">
        <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-brand-400" />
        <div className="space-y-1">
          <p className="text-sm font-medium text-[var(--foreground)]">
            {pendingVaultKeys} kişi bu projenin kasasını bekliyor
          </p>
          <p className="text-sm text-[var(--muted-foreground)]">
            Kasa erişimini paylaşana kadar bu kişiler hiçbir değeri göremez. Paylaşım
            sizin cihazınızda yapılır; sunucu hiçbir aşamada anahtarı görmez.{" "}
            {companyAccount && (
              <Link to="/team-access" className="font-medium text-brand-400 underline-offset-2 hover:underline">
                Ekip &amp; Erişim’den paylaş
              </Link>
            )}
          </p>
        </div>
      </div>
    );
  }

  return null;
}

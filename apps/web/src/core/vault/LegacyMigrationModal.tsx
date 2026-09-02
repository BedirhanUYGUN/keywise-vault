import { useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { Modal } from "@core/ui/Modal";

type LegacyMigrationModalProps = {
  open: boolean;
  hasLegacyVault: boolean;
  onComplete: (params: { legacyVaultPassword?: string; resetIdentity?: boolean }) => Promise<void>;
  onLogout: () => void;
};

/**
 * Tek sifre modeline gecis (ADR-009). Iki durum:
 * - Eski vault profili var: eski vault sifresi bir kez istenir, private key
 *   yeni semaya sarilir; proje erisimleri korunur.
 * - Vault profili yok: sadece sunucu sifre hash'i turetilmis authKey'e cevrilir
 *   ve yeni kimlik olusturulur.
 * Her iki yolda ardindan kurtarma anahtari gosterilir.
 */
export function LegacyMigrationModal({ open, hasLegacyVault, onComplete, onLogout }: LegacyMigrationModalProps) {
  const [legacyVaultPassword, setLegacyVaultPassword] = useState("");
  const [resetMode, setResetMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    if (hasLegacyVault && !resetMode && !legacyVaultPassword) {
      setError("Eski vault şifrenizi girin.");
      return;
    }
    try {
      setSubmitting(true);
      await onComplete(
        hasLegacyVault && !resetMode
          ? { legacyVaultPassword }
          : { resetIdentity: true },
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      setError(
        message === "Vault şifresi geçersiz."
          ? "Eski vault şifresi hatalı."
          : message || "Geçiş tamamlanamadı. Tekrar deneyin.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={() => undefined} title="Hesabınız tek şifreye geçiyor" busy>
      <form className="flex flex-col gap-4" onSubmit={(event) => void handleSubmit(event)}>
        <div className="flex items-start gap-3 rounded-md border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-sm">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" />
          <p className="text-[var(--muted-foreground)]">
            Artık ayrı bir vault şifresi yok: giriş şifreniz cihazınızda vault anahtarını türetir,
            sunucu bu anahtarı hiç görmez. Bu tek seferlik adımdan sonra bir daha ikinci şifre sorulmaz.
          </p>
        </div>

        {hasLegacyVault && !resetMode && (
          <div className="space-y-1.5">
            <Label htmlFor="legacy-vault-password">Eski vault şifreniz</Label>
            <Input
              id="legacy-vault-password"
              type="password"
              autoFocus
              autoComplete="off"
              value={legacyVaultPassword}
              onChange={(event) => setLegacyVaultPassword(event.target.value)}
              disabled={submitting}
            />
            <p className="text-xs text-[var(--muted-foreground)]">
              Mevcut proje anahtarlarınız korunur; secret'larınıza kesintisiz erişirsiniz.
            </p>
            <button
              type="button"
              className="text-sm font-medium text-[var(--primary-text)] hover:underline"
              onClick={() => {
                setResetMode(true);
                setLegacyVaultPassword("");
                setError("");
              }}
              disabled={submitting}
            >
              Eski vault şifremi hatırlamıyorum
            </button>
          </div>
        )}

        {hasLegacyVault && resetMode && (
          <div className="rounded-md border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-2 text-sm text-[var(--foreground)]">
            <p>
              Eski vault şifresi olmadan mevcut kişisel anahtar kurtarılamaz. Yeni bir vault kimliği
              oluşturulur; <strong>mevcut secret değerlerine erişim</strong>, proje anahtarına sahip başka bir
              üye yeniden paylaşmazsa <strong>kalıcı olarak kaybolur</strong>.
            </p>
            <button
              type="button"
              className="mt-2 text-sm font-medium text-[var(--primary-text)] hover:underline"
              onClick={() => {
                setResetMode(false);
                setError("");
              }}
              disabled={submitting}
            >
              Vazgeç, eski şifremi gireyim
            </button>
          </div>
        )}

        {!hasLegacyVault && (
          <p className="text-sm text-[var(--muted-foreground)]">
            Hesabınızda henüz vault yok; yeni vault kimliğiniz şimdi oluşturulacak ve size bir kurtarma
            anahtarı verilecek.
          </p>
        )}

        {error && (
          <div className="rounded-md border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-3 py-2 text-sm text-[var(--destructive-text)]">
            {error}
          </div>
        )}

        <div className="flex justify-between gap-2 border-t border-[var(--border)] pt-4">
          <Button type="button" variant="ghost" onClick={onLogout} disabled={submitting}>
            Çıkış yap
          </Button>
          <Button type="submit" disabled={submitting} variant={resetMode ? "destructive" : "default"}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting
              ? "Taşınıyor..."
              : resetMode
                ? "Yeni vault oluştur"
                : "Geçişi Tamamla"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

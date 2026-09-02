import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, Download, KeyRound } from "lucide-react";
import { Button } from "@core/ui/Button";
import { Modal } from "@core/ui/Modal";

type RecoveryKitModalProps = {
  open: boolean;
  recoveryKey: string;
  email: string;
  onDone: () => void;
};

/**
 * Kurtarma anahtari yalnizca bu ekranda gosterilir (ADR-009). Kullanici
 * kopyalamadan / indirmeden ve onay kutusunu isaretlemeden kapanmaz:
 * sifresini unutan biri bu anahtar olmadan vault'u geri alamaz.
 */
export function RecoveryKitModal({ open, recoveryKey, email, onDone }: RecoveryKitModalProps) {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");

  useEffect(() => {
    if (!open) {
      setCopied(false);
      setSaved(false);
      setAcknowledged(false);
      setQrDataUrl("");
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(recoveryKey, { errorCorrectionLevel: "M", margin: 1, width: 180 })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        // QR opsiyonel; metin ve indirme yeterli.
      });
    return () => {
      cancelled = true;
    };
  }, [open, recoveryKey]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setCopied(true);
      setSaved(true);
    } catch {
      // Pano erisimi yoksa indirme yolu kalir.
    }
  };

  const handleDownload = () => {
    const content = [
      "Keywise Kurtarma Anahtari",
      "==========================",
      "",
      `Hesap: ${email}`,
      `Tarih: ${new Date().toISOString()}`,
      "",
      recoveryKey,
      "",
      "Bu anahtar sifrenizi unuttugunuzda vault'unuzu geri almanin TEK yoludur.",
      "Guvenli bir yerde saklayin (sifre yoneticisi, kasa). Kimseyle paylasmayin.",
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "keywise-kurtarma-anahtari.txt";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setSaved(true);
  };

  return (
    <Modal open={open} onClose={() => undefined} title="Kurtarma Anahtarınız" busy>
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3 rounded-md border border-warning-500/40 bg-warning-500/10 px-3 py-2 text-sm">
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-warning-400" />
          <p className="text-[var(--foreground)]">
            Şifrenizi unutursanız vault'unuzu geri almanın <strong>tek yolu</strong> bu anahtardır.
            Sunucuda saklanmaz; bir daha gösterilmez. Şifre yöneticinize kaydedin veya çıktısını alın.
          </p>
        </div>

        <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
          <div className="flex-1 space-y-2">
            <code
              data-testid="recovery-key"
              className="block break-all rounded-md border border-[var(--border)] bg-[var(--muted)] px-3 py-3 text-center font-mono text-base tracking-wider text-[var(--foreground)]"
            >
              {recoveryKey}
            </code>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => void handleCopy()}>
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? "Kopyalandı" : "Kopyala"}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={handleDownload}>
                <Download className="h-4 w-4" />
                .txt indir
              </Button>
            </div>
          </div>
          {qrDataUrl && (
            <img
              src={qrDataUrl}
              alt="Kurtarma anahtarı QR kodu"
              width={140}
              height={140}
              className="rounded-md border border-[var(--border)] bg-white p-1"
            />
          )}
        </div>

        <label className="flex items-start gap-2 text-sm text-[var(--muted-foreground)]">
          <input
            type="checkbox"
            className="mt-1"
            checked={acknowledged}
            onChange={(event) => setAcknowledged(event.target.checked)}
          />
          <span>Kurtarma anahtarımı güvenli bir yere kaydettim; kaybedersem vault'umu geri alamayacağımı anlıyorum.</span>
        </label>

        <div className="flex justify-end border-t border-[var(--border)] pt-4">
          <Button type="button" onClick={onDone} disabled={!acknowledged || !saved}>
            Devam Et
          </Button>
        </div>
      </div>
    </Modal>
  );
}

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, Download, KeyRound } from "lucide-react";
import { Button } from "@core/ui/Button";
import { Modal } from "@core/ui/Modal";
import { getVaultGeneration, subscribeVaultLock } from "@core/crypto/vaultLifecycle";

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
  // A retained prop cannot become current again merely by reopening the modal.
  // A newly generated key establishes a new disclosure lifetime.
  const [snapshot, setSnapshot] = useState(() => ({ value: recoveryKey, generation: getVaultGeneration() }));
  const currentDisclosure = useRef<typeof snapshot | null>(null);
  const [, redrawAfterLock] = useState(0);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");

  // React retries this render before committing children. Save/ack state belongs
  // to one actual key, never to a memo cache or a previous disclosure's async work.
  if (snapshot.value !== recoveryKey) {
    setSnapshot({ value: recoveryKey, generation: getVaultGeneration() });
    setCopied(false); setSaved(false); setAcknowledged(false); setQrDataUrl("");
  }

  useLayoutEffect(() => {
    currentDisclosure.current = open ? snapshot : null;
    return () => { currentDisclosure.current = null; };
  }, [open, snapshot]);

  useLayoutEffect(() => {
    const clear = () => {
      setCopied(false); setSaved(false); setAcknowledged(false); setQrDataUrl("");
      redrawAfterLock(value => value + 1);
    };
    const unsubscribe = subscribeVaultLock(clear);
    if (snapshot.generation !== getVaultGeneration()) clear();
    return unsubscribe;
  }, [snapshot]);

  useEffect(() => {
    setCopied(false); setSaved(false); setAcknowledged(false); setQrDataUrl("");
    if (!open || snapshot.generation !== getVaultGeneration()) return;
    let cancelled = false;
    QRCode.toDataURL(snapshot.value, { errorCorrectionLevel: "M", margin: 1, width: 180 })
      .then((url) => {
        if (!cancelled && snapshot.generation === getVaultGeneration()) setQrDataUrl(url);
      })
      .catch(() => {
        // QR opsiyonel; metin ve indirme yeterli.
      });
    return () => {
      cancelled = true;
    };
  }, [open, snapshot]);

  const usable = () => open && currentDisclosure.current === snapshot && snapshot.generation === getVaultGeneration();

  const handleCopy = async () => {
    if (!usable()) return;
    try {
      await navigator.clipboard.writeText(snapshot.value);
      if (!usable()) return;
      setCopied(true);
      setSaved(true);
    } catch {
      // Pano erisimi yoksa indirme yolu kalir.
    }
  };

  const handleDownload = () => {
    if (!usable()) return;
    const content = [
      "Keywise Kurtarma Anahtarı",
      "==========================",
      "",
      `Hesap: ${email}`,
      `Tarih: ${new Date().toISOString()}`,
      "",
      snapshot.value,
      "",
      "Bu anahtar şifrenizi unuttuğunuzda vault'unuzu geri almanın TEK yoludur.",
      "Güvenli bir yerde saklayın (şifre yöneticisi, kasa). Kimseyle paylaşmayın.",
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
    <Modal open={open && snapshot.generation === getVaultGeneration()} onClose={() => undefined} title="Kurtarma Anahtarınız" busy>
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
              {snapshot.value}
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
          <Button type="button" onClick={() => { if (usable()) onDone(); }} disabled={!acknowledged || !saved}>
            Devam Et
          </Button>
        </div>
      </div>
    </Modal>
  );
}

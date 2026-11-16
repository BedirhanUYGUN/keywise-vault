import { useState } from "react";
import { KeyRound } from "lucide-react";
import { transferLegacyCompanyAdminAccess } from "@core/crypto/vaultSession";
import { Button } from "@core/ui/Button";
import { UnlockPromptModal } from "@core/vault/UnlockPromptModal";
import { useVaultUnlockPrompt } from "@core/vault/useVaultUnlockPrompt";

export function CompanyVaultTransfer() {
  const unlock = useVaultUnlockPrompt();
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  async function run() {
    setRunning(true);
    setStatus("");
    setError("");
    try {
      const count = await transferLegacyCompanyAdminAccess(unlock.request);
      setStatus(count ? `${count} proje kasası için yönetici erişimi hazır.` : "Bu hesabın aktarabileceği bekleyen proje kasası yok.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kasa erişimi aktarılamadı.");
    } finally {
      setRunning(false);
    }
  }

  return <section className="settings-panel" aria-labelledby="company-vault-title">
    <header><KeyRound aria-hidden="true" /><div>
      <h2 id="company-vault-title">Şirket kasa erişimi</h2>
      <p>Eski projelerde yönetici erişimini tamamla.</p>
    </div></header>
    <div className="settings-row">
      <div><h3>Tek seferlik aktarım</h3><p>Bu hesapta açabildiğin eski proje kasalarının anahtarları yöneticiler için cihazında şifrelenir.</p></div>
      <Button variant="outline" disabled={running} onClick={() => void run()}>{running ? "Aktarılıyor…" : "Kasa erişimini aktar"}</Button>
    </div>
    {status && <p className="settings-note" role="status">{status}</p>}
    {error && <p className="settings-error" role="alert">{error}</p>}
    <UnlockPromptModal {...unlock.modal} />
  </section>;
}

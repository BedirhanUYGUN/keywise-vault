import { useEffect, useId, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { changeCredentials } from "@core/api/client";
import { validatePasswordStrength } from "@core/auth/passwordRules";
import { prepareCredentialChange, rotateRecoveryKey } from "@core/crypto/vaultSession";
import { getVaultGeneration, subscribeVaultLock } from "@core/crypto/vaultLifecycle";
import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Modal } from "@core/ui/Modal";
import { RecoveryKitModal } from "@core/vault/RecoveryKitModal";
import type { SettingsModel } from "../hooks/useSettings";

function PasswordField({ label, value, onChange, autoComplete = "current-password", disabled }: { label: string; value: string; onChange: (value: string) => void; autoComplete?: string; disabled: boolean }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return <div className="space-y-1.5"><label htmlFor={id} className="text-sm font-medium">{label}</label><div className="relative"><Input id={id} type={visible ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={e => onChange(e.target.value)} required disabled={disabled} className="pr-12" /><button className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-md text-[var(--muted-foreground)] focus-visible:outline-2 focus-visible:outline-[var(--ring)]" type="button" aria-label={`${label}: ${visible ? "gizle" : "göster"}`} aria-pressed={visible} onClick={() => setVisible(v => !v)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></div>;
}

function SecurityForm({ model: m, kind }: { model: SettingsModel; kind: "password" | "recovery" | "unlock" }) {
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invalidated, setInvalidated] = useState(false);
  const generation = useRef(getVaultGeneration());
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const unsubscribe = subscribeVaultLock(() => {
      setPassword(""); setNewPassword(""); setRepeated(""); setError("");
      setBusy(false); setInvalidated(true);
    });
    return () => { mounted.current = false; unsubscribe(); };
  }, []);
  const current = () => mounted.current && generation.current === getVaultGeneration();
  const passwordChange = kind === "password";
  const title = passwordChange ? "Giriş şifreni değiştir" : kind === "recovery" ? "Yeni kurtarma anahtarı" : "Kasa kilidini aç";
  const action = passwordChange ? "Şifreyi güncelle" : kind === "recovery" ? "Yeni anahtarı üret" : "Kilidi aç";
  const submit = async () => {
    if (!current()) return;
    setError("");
    if (passwordChange) {
      if (newPassword !== repeated) { setError("Yeni şifreler eşleşmiyor."); return; }
      const problem = validatePasswordStrength(newPassword);
      if (problem) { setError(problem); return; }
      if (password === newPassword) { setError("Yeni şifre mevcut şifre ile aynı olamaz."); return; }
    }
    setBusy(true);
    try {
      if (passwordChange) {
        const prepared = await prepareCredentialChange({ currentPassword: password, newPassword });
        if (!current()) return;
        await changeCredentials({ currentPassword: prepared.currentAuthKey, newPassword: prepared.newAuthKey, vaultProfile: prepared.profile });
        if (!current()) return;
        m.showToast("Şifren değiştirildi. Kasa erişimin korundu; diğer oturumların yenileme yetkisi kaldırıldı.", "success");
        void m.loadSessions(); void m.loadVault();
      } else if (kind === "recovery") {
        const key = await rotateRecoveryKey(password);
        if (!current()) return;
        m.setRecoveryKit(key); void m.loadVault();
      } else {
        await m.unlockVault(password);
        if (!current()) return;
        m.showToast("Kasa kilidi açıldı.", "success");
      }
      setPassword(""); setNewPassword(""); setRepeated(""); m.setModal(null);
    } catch (cause) {
      if (!current()) return;
      const message = cause instanceof Error ? cause.message : "İşlem tamamlanamadı. Yeniden dene.";
      setError(message === "Vault anahtarı geçersiz." ? (passwordChange ? "Mevcut şifre hatalı." : "Şifre hatalı.") : message);
    } finally { if (current()) setBusy(false); }
  };
  if (invalidated) return null;
  return <Modal open title={title} busy={busy} onClose={() => m.setModal(null)}>
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (!busy) void submit(); }}>
      <p className="text-sm leading-6 text-[var(--muted-foreground)]">{passwordChange ? "Giriş ve kasa kilidi için kullandığın tek şifreyi değiştirirsin. Kayıtlarına erişimin korunur. Diğer oturumların yeniden giriş yapması gerekir." : kind === "recovery" ? "Giriş şifrenle doğrula. Yeni anahtar üretildiği anda önceki kurtarma anahtarın geçersiz olur. Yeni anahtarı bir sonraki adımda güvenli bir yere kaydet." : "Keywise’a giriş yaparken kullandığın şifreyi gir. Kayıtların bu tarayıcıda açılacak."}</p>
      <PasswordField label={passwordChange ? "Mevcut şifre" : "Giriş şifren"} value={password} onChange={setPassword} disabled={busy} />
      {passwordChange && <><PasswordField label="Yeni şifre" value={newPassword} onChange={setNewPassword} autoComplete="new-password" disabled={busy} /><p className="text-xs text-[var(--muted-foreground)]">En az 8 karakter; büyük harf, küçük harf, rakam ve özel karakter.</p><PasswordField label="Yeni şifre tekrar" value={repeated} onChange={setRepeated} autoComplete="new-password" disabled={busy} /></>}
      {error && <p role="alert" className="settings-error">{error}</p>}
      <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4"><Button variant="outline" type="button" disabled={busy} onClick={() => m.setModal(null)}>Vazgeç</Button><Button type="submit" disabled={busy || !password || (passwordChange && (!newPassword || !repeated))}>{busy ? "İşleniyor…" : action}</Button></div>
    </form>
  </Modal>;
}

export function SecurityModals({ model }: { model: SettingsModel }) {
  return <>{model.modal && <SecurityForm key={model.modal} model={model} kind={model.modal} />}{model.recoveryKit && <RecoveryKitModal open recoveryKey={model.recoveryKit} email={model.user?.email ?? ""} onDone={() => model.setRecoveryKit(null)} />}</>;
}

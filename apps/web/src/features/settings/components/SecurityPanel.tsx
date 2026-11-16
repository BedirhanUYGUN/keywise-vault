import { ArrowRight, KeyRound, LockKeyhole, Monitor, ShieldCheck } from "lucide-react";
import { Button } from "@core/ui/Button";
import { Select } from "@core/ui/Select";
import type { SettingsModel } from "../hooks/useSettings";
import { CompanyVaultTransfer } from "./CompanyVaultTransfer";

export function SecurityPanel({ model: m }: { model: SettingsModel }) {
  const unlocked = m.vaultStatus === "unlocked";
  const clipboardOptions = [...new Set([5, 15, 30, 60, 120, 300, m.localClipboard])].sort((a, b) => a - b);
  return <div className="settings-stack">
    <div className={`settings-vault-status ${unlocked ? "is-open" : ""}`}>
      <span className="settings-icon"><LockKeyhole /></span>
      <div><strong>{unlocked ? "Kasa açık" : "Kasa kilitli"}</strong><p>{unlocked ? "Kayıtlarını bu tarayıcıda kullanabilirsin." : "Kayıtlarını kullanmak için giriş şifrenle kilidi aç."} Kilitlemek hesaptan çıkış yapmaz.</p></div>
      <Button variant="outline" onClick={() => unlocked ? m.lockVaultNow() : m.setModal("unlock")}>{unlocked ? "Şimdi kilitle" : "Kilidi aç"}</Button>
    </div>
    <section className="settings-panel" aria-labelledby="settings-login-title">
      <header><ShieldCheck /><div><h2 id="settings-login-title">Giriş ve kasa</h2><p>Kayıtlarına nasıl erişeceğini belirle.</p></div></header>
      <div className="settings-row"><div><h3>Giriş şifresi</h3><p>Keywise’a giriş ve kasa kilidi için aynı şifreyi kullanırsın.</p></div><Button variant="outline" onClick={() => m.setModal("password")}>Şifreyi değiştir</Button></div>
      <div className="settings-row"><div><label htmlFor="settings-lock-mode">Bu cihazda kasa kilidi</label><p>{m.lockMode === "persist" ? "Bu tarayıcıda açık kalır. Kasa 8 saat kullanılmazsa kilitlenir." : "Anahtar yalnızca bellekte tutulur. Sayfayı yenilediğinde yeniden şifre istenir."}</p></div><Select id="settings-lock-mode" value={m.lockMode} onChange={e => m.changeLockMode(e.target.value === "memory" ? "memory" : "persist")}><option value="persist">Bu tarayıcıda açık tut</option><option value="memory">Yenileyince kilitle</option></Select></div>
      <div className="settings-row"><div><label htmlFor="settings-clipboard">Kopyalanan değeri panodan temizle</label><p>Keywise açıkken, pano izni varsa kopyalanan değer temizlenir.</p></div><Select id="settings-clipboard" disabled={m.savingPreferences} value={m.localClipboard} onChange={e => void m.savePreferences({ clipboardSeconds: Number(e.target.value) })}>{clipboardOptions.map(n => <option key={n} value={n}>{n < 60 ? `${n} saniye sonra` : `${n / 60} dakika sonra`}</option>)}</Select></div>
      {m.preferenceError && <p className="settings-error" role="alert">{m.preferenceError}</p>}
    </section>
    <section className="settings-panel settings-recovery" aria-labelledby="settings-recovery-title">
      <header><KeyRound /><div><h2 id="settings-recovery-title">Kurtarma anahtarı</h2><p>Şifreni unutursan kayıtlarına erişmenin tek yolu.</p></div><span className={`settings-badge ${m.vault?.recovery && !m.vaultError ? "is-success" : ""}`}>{m.vaultError ? "Kontrol edilemedi" : !m.vault ? "Kontrol ediliyor" : m.vault.recovery ? "Etkin" : "Eksik"}</span></header>
      <div className="settings-recovery-content"><p>Anahtarın yalnızca oluşturulduğunda gösterilir. Güvenli bir yerde sakla. Yeni anahtar oluşturduğunda önceki anahtar geçersiz olur.</p><Button variant="outline" disabled={!m.vault?.configured || Boolean(m.vaultError)} onClick={() => m.setModal("recovery")}>Yeni anahtar oluştur</Button></div>
      {m.vaultError && <div className="settings-error" role="alert">{m.vaultError} <button type="button" onClick={() => void m.loadVault()}>Tekrar dene</button></div>}
      {m.vault && !m.vault.configured && !m.vaultError && <p className="settings-note">Kasa henüz kurulmamış. Kayıt ekleme akışında kasa kurulumunu tamamla.</p>}
    </section>
    {m.user?.accountType === "company" && <CompanyVaultTransfer />}
    <button className="settings-session-shortcut" type="button" onClick={() => m.setSection("sessions")}><Monitor /><span><strong>Açık oturumlar</strong><small>{m.sessionsError ? "Oturumlar şu an kontrol edilemiyor." : m.sessionsLoaded ? `${m.sessions.length} açık oturum. Girişlerini kontrol et, kullanmadıklarını kapat.` : "Oturumlar kontrol ediliyor…"}</small></span><ArrowRight /></button>
    <p className="settings-footnote"><ShieldCheck /> Kayıtların şifrelenir; kasa anahtarın sunucuya gönderilmez.</p>
  </div>;
}

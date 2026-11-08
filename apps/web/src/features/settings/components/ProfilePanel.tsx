import { UserRound, Users } from "lucide-react";
import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { AccountDataCard } from "../AccountDataCard";
import { PlanUsageCard } from "../PlanUsageCard";
import type { SettingsModel } from "../hooks/useSettings";

export function ProfilePanel({ model: m }: { model: SettingsModel }) {
  return <div className="settings-stack">
    <section className="settings-panel" aria-labelledby="settings-profile-title"><header><UserRound /><div><h2 id="settings-profile-title">Profil bilgileri</h2><p>Keywise’da nasıl göründüğünü düzenle.</p></div></header><form className="settings-profile-form" onSubmit={e => { e.preventDefault(); void m.saveProfile(); }}><div><label htmlFor="settings-name">Ad soyad</label><Input id="settings-name" autoComplete="name" required value={m.displayName} onChange={e => m.setDisplayName(e.target.value)} /></div><div><label htmlFor="settings-email">E-posta adresi</label><Input id="settings-email" type="email" value={m.user?.email ?? ""} readOnly /><p>Giriş ve kurtarma e-postaların bu adrese gönderilir.</p></div><Button type="submit" disabled={m.saving || !m.displayName.trim()}>{m.saving ? "Kaydediliyor…" : "Değişiklikleri kaydet"}</Button></form></section>
    <section className="settings-panel"><div className="settings-row"><div><label htmlFor="settings-mask">Değerleri gizli göster</label><p>Kayıt değerleri, görüntüleyene kadar maskeli kalsın.</p></div><input id="settings-mask" type="checkbox" checked={m.maskValues} disabled={m.savingPreferences} onChange={e => void m.savePreferences({ maskValues: e.target.checked })} /></div>{m.preferenceError && <p className="settings-error" role="alert">{m.preferenceError}</p>}</section>
    <details className="settings-extra"><summary>Plan ve kullanım</summary><PlanUsageCard /></details>
    <details className="settings-extra"><summary>Hesap ve veriler</summary><AccountDataCard /></details>
    {(m.user?.accountType ?? "personal") === "personal" && <details className="settings-extra"><summary>Ekiple çalışmaya başla</summary><div className="settings-team"><Users /><div><h3>Birlikte yönetin</h3><p>Projelerini paylaşmak ve erişim yetkilerini yönetmek için ekip hesabına geçebilirsin. Bireysel hesaba geri dönüş şu an desteklenmiyor.</p></div><Button variant="outline" disabled={m.saving} onClick={() => void m.upgrade()}>Ekip hesabına geç</Button></div></details>}
  </div>;
}

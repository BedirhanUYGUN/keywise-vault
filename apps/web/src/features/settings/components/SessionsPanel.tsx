import { Monitor, RefreshCw, Smartphone } from "lucide-react";
import { Link } from "react-router-dom";
import { formatDateTimeTr } from "@core/format";
import { Button } from "@core/ui/Button";
import type { SettingsModel } from "../hooks/useSettings";

export function SessionsPanel({ model: m }: { model: SettingsModel }) {
  const currentKnown = m.sessions.some(s => s.isCurrent);
  const others = m.sessions.filter(s => !s.isCurrent);
  return <section className="settings-panel settings-sessions" aria-labelledby="settings-sessions-title">
    <header><Monitor /><div><h2 id="settings-sessions-title">Açık oturumlar</h2><p>Hesabına giriş yapılan tarayıcı ve uygulamalar.</p></div><Button variant="ghost" disabled={m.loadingSessions} onClick={() => void m.loadSessions()}><RefreshCw />Yenile</Button></header>
    <p className="settings-note">Her giriş ayrı bir oturumdur; aynı cihazda birden fazla oturum olabilir. Son yenileme zamanı, canlı çevrimiçi durumu göstermez.</p>
    {m.loadingSessions && <p className="settings-note" role="status">Oturumlar yükleniyor…</p>}
    {m.sessionsError && <p className="settings-error" role="alert">{m.sessionsError} Görünen liste güncel olmayabilir.</p>}
    {!m.loadingSessions && !m.sessionsError && !m.sessions.length && <p className="settings-note">Aktif oturum bulunmuyor.</p>}
    <ul className="settings-session-list">{m.sessions.map(s => {
      const DeviceIcon = /iphone|android|mobile/i.test(s.userAgent ?? "") ? Smartphone : Monitor;
      return <li key={s.id}><span className="settings-icon"><DeviceIcon /></span><div className="settings-session-info"><div className="settings-session-name"><h3>{s.sessionLabel || "Bilinmeyen tarayıcı"}</h3>{s.isCurrent && <span className="settings-badge is-success">Bu oturum</span>}</div><p>Son yenileme: {formatDateTimeTr(s.lastUsedAt)}</p><details><summary>Oturum ayrıntıları</summary><dl><div><dt>IP adresi</dt><dd>{s.ipAddress || "Bilinmiyor"}</dd></div><div><dt>Oluşturulma</dt><dd>{formatDateTimeTr(s.createdAt)}</dd></div><div><dt>Geçerlilik sonu</dt><dd>{formatDateTimeTr(s.expiresAt)}</dd></div><div><dt>Tarayıcı bilgisi</dt><dd>{s.userAgent || "Bilinmiyor"}</dd></div></dl></details></div>{!s.isCurrent && <Button variant="outline" disabled={m.revoking || Boolean(m.sessionsError)} onClick={() => void m.revoke(s.id)}>Sonlandır</Button>}</li>;
    })}</ul>
    {currentKnown && others.length === 0 && !m.sessionsError && <p className="settings-note">Yalnızca bu oturum açık.</p>}
    {!currentKnown && m.sessionsLoaded && !m.sessionsError && <p className="settings-note">Bu tarayıcıdaki oturum eşleştirilemedi. Kendi oturumunu ayırt etmek için yeniden giriş yapabilirsin.</p>}
    <footer><div><p>Sonlandırma, oturumun yenilenmesini engeller. Mevcut erişim yetkisi süresi dolana kadar devam edebilir.</p><Link to="/activity">Hesap hareketlerini Geçmişim’de gör</Link></div>{currentKnown && others.length > 0 && <Button variant="outline" disabled={m.revoking || Boolean(m.sessionsError)} onClick={() => void m.revoke()}>Diğer oturumları kapat</Button>}</footer>
  </section>;
}

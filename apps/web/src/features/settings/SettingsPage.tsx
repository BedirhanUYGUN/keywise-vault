import { Monitor, ShieldCheck, UserRound } from "lucide-react";
import { ProfilePanel } from "./components/ProfilePanel";
import { SecurityModals } from "./components/SecurityModals";
import { SecurityPanel } from "./components/SecurityPanel";
import { SessionsPanel } from "./components/SessionsPanel";
import { useSettings } from "./hooks/useSettings";
import "./SettingsPage.css";

export function SettingsPage() {
  const model = useSettings();
  if (!model.user) return null;
  return <div className="settings-page">
    <div className="settings-heading"><h1>Ayarlar</h1><p>Hesabın, güvenliğin ve açık oturumların.</p></div>
    <div className="settings-sections" role="group" aria-label="Ayarlar bölümleri">
      <button type="button" aria-pressed={model.section === "security"} onClick={() => model.setSection("security")}><ShieldCheck />Güvenlik</button>
      <button type="button" aria-pressed={model.section === "sessions"} onClick={() => model.setSection("sessions")}><Monitor />Oturumlar <span>{model.sessionsError ? "?" : model.sessionsLoaded ? model.sessions.length : "…"}</span></button>
      <button type="button" aria-pressed={model.section === "profile"} onClick={() => model.setSection("profile")}><UserRound />Profil</button>
    </div>
    {model.section === "security" && <SecurityPanel model={model} />}
    {model.section === "sessions" && <SessionsPanel model={model} />}
    {model.section === "profile" && <ProfilePanel model={model} />}
    <SecurityModals model={model} />
  </div>;
}

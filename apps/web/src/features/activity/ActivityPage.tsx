import { useCallback, useEffect, useState } from "react";
import {
  ClipboardList,
  Copy,
  Eye,
  FolderKey,
  History,
  KeyRound,
  Lock,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { fetchRecentActivity, type RecentActivityEvent } from "@core/api/client";
import { useAuth } from "@core/auth/AuthContext";
import { formatDateTimeTr } from "@core/format";
import { Badge } from "@core/ui/Badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@core/ui/Card";
import { Spinner } from "@core/ui/Spinner";

const PAGE_LIMIT = 50;

type ActionMeta = {
  icon: typeof Copy;
  label: (event: RecentActivityEvent) => string;
};

function secretLabel(event: RecentActivityEvent): string {
  return event.secretName && event.secretName !== "unknown" ? `"${event.secretName}"` : "Bir anahtar";
}

function projectLabel(event: RecentActivityEvent): string {
  return event.projectId && event.projectId !== "unknown" ? `"${event.projectId}"` : "bir proje";
}

const ACTION_META: Record<string, ActionMeta> = {
  secret_created: { icon: Plus, label: (e) => `${secretLabel(e)} anahtarı oluşturuldu` },
  secret_added: { icon: Plus, label: (e) => `${secretLabel(e)} anahtarı oluşturuldu` },
  secret_updated: { icon: Pencil, label: (e) => `${secretLabel(e)} anahtarı güncellendi` },
  secret_deleted: { icon: Trash2, label: (e) => `${secretLabel(e)} anahtarı silindi` },
  secret_revealed: { icon: Eye, label: (e) => `${secretLabel(e)} anahtarının değeri görüntülendi` },
  secret_reveal: { icon: Eye, label: (e) => `${secretLabel(e)} anahtarının değeri görüntülendi` },
  secret_copied: { icon: Copy, label: (e) => `${secretLabel(e)} anahtarı panoya kopyalandı` },
  secret_restored: { icon: RotateCcw, label: (e) => `${secretLabel(e)} anahtarı eski sürüme geri yüklendi` },
  secret_trashed: { icon: Trash2, label: (e) => `${secretLabel(e)} kaydı Çöp Kutusu’na taşındı` },
  secret_restored_from_trash: { icon: RotateCcw, label: (e) => `${secretLabel(e)} kaydı Çöp Kutusu’ndan geri yüklendi` },
  secret_purged: { icon: Trash2, label: (e) => `${secretLabel(e)} kaydı kalıcı olarak silindi` },
  project_created: { icon: FolderKey, label: (e) => `${projectLabel(e)} projesi oluşturuldu` },
  project_updated: { icon: FolderKey, label: (e) => `${projectLabel(e)} projesi güncellendi` },
  project_deleted: { icon: Trash2, label: (e) => `${projectLabel(e)} projesi silindi` },
  project_trashed: { icon: Trash2, label: (e) => `${projectLabel(e)} projesi Çöp Kutusu’na taşındı` },
  project_restored_from_trash: { icon: RotateCcw, label: (e) => `${projectLabel(e)} projesi Çöp Kutusu’ndan geri yüklendi` },
  project_purged: { icon: Trash2, label: (e) => `${projectLabel(e)} projesi kalıcı olarak silindi` },
  member_added: { icon: UserPlus, label: (e) => `${projectLabel(e)} projesine üye eklendi` },
  member_joined: { icon: UserPlus, label: (e) => `${projectLabel(e)} projesine yeni katılım oldu` },
  member_removed: { icon: Users, label: (e) => `${projectLabel(e)} projesinden üye çıkarıldı` },
  member_role_changed: { icon: Users, label: (e) => `${projectLabel(e)} projesinde üye rolü değişti` },
  env_access_changed: { icon: ShieldCheck, label: (e) => `${projectLabel(e)} projesinde ortam erişimi güncellendi` },
  invite_created: { icon: UserPlus, label: () => "Davet anahtarı oluşturuldu" },
  invite_rotated: { icon: RotateCcw, label: () => "Davet anahtarı yenilendi" },
  invite_revoked: { icon: Trash2, label: () => "Davet anahtarı iptal edildi" },
  vault_profile_updated: { icon: Lock, label: () => "Vault profili güncellendi" },
  project_vault_key_wrapped: { icon: KeyRound, label: (e) => `${projectLabel(e)} projesi için vault anahtarı paylaşıldı` },
  password_changed: { icon: ShieldCheck, label: () => "Hesap şifresi değiştirildi" },
  password_reset: { icon: ShieldCheck, label: () => "Hesap şifresi sıfırlandı" },
  email_verified: { icon: Mail, label: () => "E-posta adresi doğrulandı" },
  user_created: { icon: UserPlus, label: () => "Yeni kullanıcı oluşturuldu" },
  service_token_created: { icon: KeyRound, label: () => "Servis token'ı oluşturuldu" },
  service_token_revoked: { icon: Trash2, label: () => "Servis token'ı iptal edildi" },
};

const FALLBACK_META: ActionMeta = {
  icon: ClipboardList,
  label: (e) => e.action.replaceAll("_", " "),
};

function actorLocalPart(actor: string): string {
  if (!actor || actor === "unknown") return "";
  return actor.split("@")[0] ?? actor;
}

export function ActivityPage() {
  const { user } = useAuth();
  const [events, setEvents] = useState<RecentActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const payload = await fetchRecentActivity({ limit: PAGE_LIMIT });
      setEvents(payload);
    } catch (error) {
      if (error instanceof Error) setErrorMessage(error.message || "Geçmiş yüklenemedi.");
      setEvents([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <History className="h-6 w-6 text-[var(--muted-foreground)]" />
        <div>
          <h1 className="text-xl font-semibold text-[var(--foreground)]">Geçmişim</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Hesabınla yapılan son işlemlerin listesi.
          </p>
        </div>
      </div>

      {errorMessage && (
        <div className="rounded-md border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive-text)]">
          {errorMessage}
        </div>
      )}

      {loading && <Spinner text="Geçmiş yükleniyor..." />}

      {!loading && !errorMessage && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Son işlemler</CardTitle>
            <CardDescription>En yeni {PAGE_LIMIT} kayıt gösterilir.</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            {events.length === 0 ? (
              <p className="py-6 text-sm text-[var(--muted-foreground)]">
                Henüz kayıtlı bir işlem yok.
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-[var(--border)]">
                {events.map((event) => {
                  const meta = ACTION_META[event.action] ?? FALLBACK_META;
                  const Icon = meta.icon;
                  const actor = actorLocalPart(event.actor);
                  const isSelf = !!user && event.actor === user.email;
                  return (
                    <div key={event.id} className="flex items-start gap-3 py-3">
                      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[var(--muted)] text-[var(--muted-foreground)]">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-sm text-[var(--foreground)]">{meta.label(event)}</span>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted-foreground)]">
                          <span>{formatDateTimeTr(event.occurredAt)}</span>
                          {!isSelf && actor && (
                            <Badge variant="outline" className="text-[11px]">{actor}</Badge>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

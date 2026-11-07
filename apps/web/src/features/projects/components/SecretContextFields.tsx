import { useId } from "react";

import type { SecretContext } from "@core/types";
import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { Textarea } from "@core/ui/Textarea";

/** Arama baglami gizli degerden ayridir; zorunlu olmayan alanlar katlanir. */
export function SecretContextFields({ context, isServer, onChange }: {
  context?: SecretContext;
  isServer: boolean;
  onChange: (context: SecretContext) => void;
}) {
  const instanceId = useId();
  const fieldId = (field: string) => `${instanceId}-context-${field}`;
  const value = context ?? {};
  const change = (updates: Partial<SecretContext>) => onChange({ ...value, ...updates });
  const projects = value.hostedProjects ?? [];
  const showServer = isServer || Boolean(value.host || value.serverName || projects.length);

  return (
    <details className="rounded-md border border-[var(--border)] p-4">
      <summary className="cursor-pointer text-sm font-medium text-[var(--primary-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
        Kullanım amacı ve agent bilgileri
      </summary>
      <div className="mt-4 flex flex-col gap-4">
        <p id={fieldId("visibility")} className="text-sm text-[var(--muted-foreground)]">
          Bu bilgiler agentlar tarafından görülebilir ve sunucuda şifrelenmeden saklanır.
          Buraya token, parola veya özel anahtar yazmayın. Gizli değerler yukarıdaki alanlarda kalmalıdır.
        </p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={fieldId("description")}>Kullanım amacı</Label>
          <Textarea id={fieldId("description")} rows={2} maxLength={2000}
            placeholder="Örn: example.com DNS kayıtlarını yalnız okumak için"
            aria-describedby={fieldId("visibility")} value={value.description ?? ""}
            onChange={(event) => change({ description: event.target.value })}
          />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={fieldId("permissions")}>İzinler</Label>
            <Input id={fieldId("permissions")} placeholder="dns:read, dns:write"
              value={value.permissions?.join(",") ?? ""}
              aria-describedby={fieldId("permissions-help")}
              onChange={(event) => change({ permissions: event.target.value.split(",") })}
            />
            <p id={fieldId("permissions-help")} className="text-xs text-[var(--muted-foreground)]">
              Virgülle ayırın. Bilgi amaçlıdır; sağlayıcıdaki izinleri değiştirmez.
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={fieldId("resource")}>Hedef kaynak</Label>
            <Input id={fieldId("resource")} placeholder="Örn: example.com / Cloudflare hesabı"
              maxLength={500} value={value.resource ?? ""}
              onChange={(event) => change({ resource: event.target.value })}
            />
          </div>
        </div>
        {showServer && (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={fieldId("server-name")}>Sunucu adı</Label>
                <Input id={fieldId("server-name")} placeholder="Örn: A sunucusu" maxLength={200}
                  value={value.serverName ?? ""}
                  onChange={(event) => change({ serverName: event.target.value })}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={fieldId("host")}>IP / sunucu adresi</Label>
                <Input id={fieldId("host")} placeholder="Örn: 192.0.2.10" maxLength={255}
                  value={value.host ?? ""}
                  onChange={(event) => change({ host: event.target.value })}
                />
              </div>
            </div>
            <p className="text-xs text-[var(--muted-foreground)]">
              Boş bırakılırsa SSH adresi ve kayıt adı aramada kullanılmak üzere buraya eklenir.
              Bu bilgiler bağlantı bilgilerini değiştirmez.
            </p>
            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">Sunucudaki projeler</legend>
              {projects.map((project, index) => (
                <div key={index} className="grid grid-cols-1 gap-2 rounded-md border border-[var(--border)] p-3 sm:grid-cols-2">
                  {([['name', 'adı', 'Apollo'], ['path', 'yolu', '/srv/apollo'], ['url', 'adresi', 'https://example.com']] as const).map(([field, label, placeholder]) => (
                    <div key={field} className={`flex flex-col gap-1.5 ${field === "url" ? "sm:col-span-2" : ""}`}>
                      <Label htmlFor={fieldId(`project-${index}-${field}`)}>{index + 1}. proje {label}</Label>
                      <Input id={fieldId(`project-${index}-${field}`)} placeholder={placeholder}
                        maxLength={field === "name" ? 200 : 500} value={project[field] ?? ""}
                        onChange={(event) => change({ hostedProjects: projects.map((row, rowIndex) => rowIndex === index ? { ...row, [field]: event.target.value } : row) })}
                      />
                    </div>
                  ))}
                  <Button type="button" variant="ghost" size="sm" className="w-fit"
                    aria-label={`${index + 1}. proje bilgisini kaldır`}
                    onClick={() => change({ hostedProjects: projects.filter((_, rowIndex) => rowIndex !== index) })}>
                    Kaldır
                  </Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" disabled={projects.length >= 50}
                onClick={() => change({ hostedProjects: [...projects, { name: "" }] })}>
                Proje bilgisi ekle
              </Button>
            </fieldset>
          </>
        )}
      </div>
    </details>
  );
}

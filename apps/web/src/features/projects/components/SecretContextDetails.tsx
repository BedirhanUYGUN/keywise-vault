import type { SecretContext } from "@core/types";
import { Badge } from "@core/ui/Badge";

export function SecretContextDetails({ context }: { context?: SecretContext }) {
  if (!context || !Object.values(context).some((value) => Array.isArray(value) ? value.length : Boolean(value))) {
    return null;
  }
  const permissions = context.permissions ?? [];
  const projects = context.hostedProjects ?? [];

  return (
    <section aria-label="Kullanım amacı ve agent bilgileri" className="space-y-3 rounded-md border border-[var(--border)] p-4 text-sm">
      {context.description && (
        <div>
          <p className="mb-1 text-xs text-[var(--muted-foreground)]">Kullanım amacı</p>
          <p className="whitespace-pre-wrap break-words">{context.description}</p>
        </div>
      )}
      {permissions.length > 0 && (
        <div>
          <p className="mb-1 text-xs text-[var(--muted-foreground)]">İzinler</p>
          <div className="flex flex-wrap gap-1.5">
            {permissions.map((permission) => <Badge key={permission} variant="secondary">{permission}</Badge>)}
          </div>
        </div>
      )}
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {([
          ["Hedef kaynak", context.resource],
          ["Sunucu adı", context.serverName],
          ["IP / sunucu adresi", context.host],
        ] as const).map(([label, value]) => value && (
          <div key={label}>
            <dt className="text-xs text-[var(--muted-foreground)]">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {projects.length > 0 && (
        <div>
          <p className="mb-1 text-xs text-[var(--muted-foreground)]">Sunucudaki projeler ({projects.length})</p>
          <ul className="space-y-2">
            {projects.map((project, index) => (
              <li key={index} className="flex flex-col gap-0.5">
                <span className="font-medium">{project.name}</span>
                {project.path && <code className="break-all text-xs text-[var(--muted-foreground)]">{project.path}</code>}
                {project.url && <span className="break-all text-xs text-[var(--muted-foreground)]">{project.url}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-[var(--muted-foreground)]">Bu bilgiler agentlara açıktır. İzinler bilgi amaçlıdır.</p>
    </section>
  );
}

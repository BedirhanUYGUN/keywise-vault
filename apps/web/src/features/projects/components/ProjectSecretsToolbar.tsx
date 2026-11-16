import { ArrowLeft, Plus, Settings2, Trash2 } from "lucide-react";
import type { Environment } from "@core/types";
import { Button } from "@core/ui/Button";
import { Select } from "@core/ui/Select";

const environments: Array<Environment | "all"> = ["all", "prod", "dev", "local"];
const labels = { all: "Tümü", prod: "Üretim", dev: "Geliştirme", local: "Yerel" };

export function ProjectSecretsHeader({ projectName, description, counts, secretCount, activeEnv, canAccessProd, readEnvironments, isViewer, onBack, onEnvChange, onToggleCreateForm, onEdit, onTrash, trashPending }: {
  projectName: string; description?: string; counts?: Partial<Record<Environment, number>>; secretCount: number;
  activeEnv: Environment | "all"; canAccessProd: boolean; isViewer: boolean;
  readEnvironments?: Environment[] | null;
  onBack: () => void; onEnvChange: (env: Environment | "all") => void; onToggleCreateForm: () => void; onEdit?: () => void;
  onTrash?: () => void; trashPending?: boolean;
}) {
  const hasRecordAccess = readEnvironments?.length !== 0;
  return <>
    <button type="button" className="projects-back" aria-label="Projelere dön" onClick={onBack}><ArrowLeft aria-hidden="true" />Tüm projeler</button>
    <header className="projects-heading projects-detail-heading">
      <div><h1>{projectName}</h1><p>{description || "Bu projeye ait erişim bilgileri."}</p></div>
      <div className="projects-heading-actions">
        {onEdit && <Button variant="outline" size="icon" aria-label="Proje bilgilerini düzenle" onClick={onEdit}><Settings2 aria-hidden="true" /></Button>}
        {onTrash && <Button variant="outline" onClick={onTrash} disabled={trashPending}><Trash2 aria-hidden="true" />Çöp Kutusu’na taşı</Button>}
        {hasRecordAccess && <Button onClick={onToggleCreateForm} disabled={isViewer}><Plus aria-hidden="true" />Yeni kayıt</Button>}
      </div>
    </header>
    {hasRecordAccess && <div className="project-environment-tabs" role="group" aria-label="Proje ortamları">
      {environments.map(env => {
        const restricted = env !== "all" && (readEnvironments ? !readEnvironments.includes(env) : env === "prod" && !canAccessProd);
        const count = env === "all" ? secretCount : counts?.[env];
        return <button type="button" key={env} aria-pressed={activeEnv === env} disabled={restricted} onClick={() => onEnvChange(env)}>{labels[env]}{count !== undefined && !restricted && <span>{count}</span>}{restricted && <small>(kısıtlı)</small>}</button>;
      })}
    </div>}
  </>;
}

export function SecretFilters({ providers, tags, secretTypes, providerFilter, tagFilter, typeFilter, onProviderChange, onTagChange, onTypeChange }: {
  providers: string[]; tags: string[]; secretTypes: string[]; providerFilter: string; tagFilter: string; typeFilter: string;
  onProviderChange: (value: string) => void; onTagChange: (value: string) => void; onTypeChange: (value: string) => void;
}) {
  return <details className="projects-extra-filters" open={providerFilter !== "all" || tagFilter !== "all" || typeFilter !== "all" ? true : undefined}>
    <summary>Diğer filtreler</summary>
    <div className="projects-filter-controls">
      <Select aria-label="Sağlayıcı" value={providerFilter} onChange={e => onProviderChange(e.target.value)}><option value="all">Tüm sağlayıcılar</option>{providers.map(p => <option key={p} value={p}>{p}</option>)}</Select>
      <Select aria-label="Etiket" value={tagFilter} onChange={e => onTagChange(e.target.value)}><option value="all">Tüm etiketler</option>{tags.map(t => <option key={t} value={t}>{t}</option>)}</Select>
      <Select aria-label="Kayıt türü" value={typeFilter} onChange={e => onTypeChange(e.target.value)}><option value="all">Tüm tipler</option>{secretTypes.map(t => <option key={t} value={t}>{t.toUpperCase()}</option>)}</Select>
    </div>
  </details>;
}

export function SecretPagination({ offset, limit, total, hasMore, onPrevious, onNext }: {
  offset: number; limit: number; total: number; hasMore: boolean; onPrevious: () => void; onNext: () => void;
}) {
  return <div className="projects-pagination"><span>{offset + 1}-{Math.min(offset + limit, total)} / {total}</span><div><Button variant="outline" size="sm" onClick={onPrevious} disabled={offset === 0}>Önceki</Button><Button variant="outline" size="sm" onClick={onNext} disabled={!hasMore}>Sonraki</Button></div></div>;
}

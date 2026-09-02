import { ArrowLeft, Download, Filter, Plus, Upload } from "lucide-react";

import type { Environment } from "@core/types";
import { Button } from "@core/ui/Button";
import { Select } from "@core/ui/Select";
import { Tabs, TabsList, TabsTrigger } from "@core/ui/Tabs";
import { cn } from "@core/ui/cn";

const envTabs: Environment[] = ["local", "dev", "prod"];

/** Proje basligi + ortam sekmeleri (ProjectsPage'den ayrildi). */
export function ProjectSecretsHeader({
  projectName,
  secretCount,
  activeEnv,
  canAccessProd,
  isViewer,
  onBack,
  onEnvChange,
  onImport,
  onExport,
  onToggleCreateForm,
}: {
  projectName: string;
  secretCount: number;
  activeEnv: Environment;
  canAccessProd: boolean;
  isViewer: boolean;
  onBack: () => void;
  onEnvChange: (env: Environment) => void;
  onImport: () => void;
  onExport: () => void;
  onToggleCreateForm: () => void;
}) {
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={onBack} title="Projelere dön">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-xl font-semibold text-[var(--foreground)]">{projectName}</h1>
            <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">{secretCount} anahtar</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={onImport} disabled={isViewer}>
            <Upload className="h-4 w-4" />
            İçeri Aktar
          </Button>
          <Button variant="outline" size="sm" onClick={onExport} disabled={isViewer}>
            <Download className="h-4 w-4" />
            Dışarı Aktar
          </Button>
          <Button size="sm" onClick={onToggleCreateForm} disabled={isViewer}>
            <Plus className="h-4 w-4" />
            Anahtar Ekle
          </Button>
        </div>
      </div>

      <Tabs value={activeEnv} onValueChange={(value) => onEnvChange(value as Environment)}>
        <TabsList className="gap-1">
          {envTabs.map((env) => {
            const restricted = env === "prod" && !canAccessProd;
            return (
              <TabsTrigger
                key={env}
                value={env}
                className={cn(restricted && "pointer-events-none opacity-40")}
              >
                {env.toUpperCase()}
                {restricted && (
                  <span className="ml-1.5 text-[11px] text-[var(--muted-foreground)]">(kısıtlı)</span>
                )}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>
    </>
  );
}

/** Saglayici / etiket / tip filtreleri. */
export function SecretFilters({
  providers,
  tags,
  secretTypes,
  providerFilter,
  tagFilter,
  typeFilter,
  onProviderChange,
  onTagChange,
  onTypeChange,
}: {
  providers: string[];
  tags: string[];
  secretTypes: string[];
  providerFilter: string;
  tagFilter: string;
  typeFilter: string;
  onProviderChange: (value: string) => void;
  onTagChange: (value: string) => void;
  onTypeChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Filter className="h-4 w-4 flex-shrink-0 text-[var(--muted-foreground)]" />
      <Select className="w-44" value={providerFilter} onChange={(e) => onProviderChange(e.target.value)}>
        <option value="all">Tüm sağlayıcılar</option>
        {providers.map((p) => (
          <option key={p} value={p}>{p}</option>
        ))}
      </Select>
      <Select className="w-40" value={tagFilter} onChange={(e) => onTagChange(e.target.value)}>
        <option value="all">Tüm etiketler</option>
        {tags.map((t) => (
          <option key={t} value={t}>{t}</option>
        ))}
      </Select>
      <Select className="w-36" value={typeFilter} onChange={(e) => onTypeChange(e.target.value)}>
        <option value="all">Tüm tipler</option>
        {secretTypes.map((t) => (
          <option key={t} value={t}>{t.toUpperCase()}</option>
        ))}
      </Select>
    </div>
  );
}

/** Liste sayfalama satiri. */
export function SecretPagination({
  offset,
  limit,
  total,
  hasMore,
  onPrevious,
  onNext,
}: {
  offset: number;
  limit: number;
  total: number;
  hasMore: boolean;
  onPrevious: () => void;
  onNext: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--muted-foreground)]">
      <span>
        {offset + 1}-{Math.min(offset + limit, total)} / {total}
      </span>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={onPrevious} disabled={offset === 0}>
          Önceki
        </Button>
        <Button variant="outline" size="sm" onClick={onNext} disabled={!hasMore}>
          Sonraki
        </Button>
      </div>
    </div>
  );
}

import { lazy, Suspense, useMemo, useState } from "react";
import { FolderClosed, FolderKey, FolderPlus, KeyRound, LayoutGrid, List, MoreHorizontal, Plus, Search, SearchX } from "lucide-react";
import type { ProjectSummary } from "@core/api/client";
import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Select } from "@core/ui/Select";

const environments = { prod: "Üretim", dev: "Geliştirme", local: "Yerel" } as const;
const LiveDashboard = lazy(() => import("@core/ui/LiveDashboard").then(module => ({ default: module.LiveDashboard })));

export function ProjectCardsGrid({ projects, onSelect, canCreateProject = false, onCreateProject, onEditProject, canEditProject, emptyMessage }: {
  projects: ProjectSummary[];
  onSelect: (id: string) => void;
  canCreateProject?: boolean;
  onCreateProject?: () => void;
  onEditProject?: (project: ProjectSummary) => void;
  canEditProject?: (project: ProjectSummary) => boolean;
  emptyMessage?: string;
}) {
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [sort, setSort] = useState("recent");
  const visible = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("tr-TR");
    return projects.filter(project => [project.name, project.description ?? "", ...project.tags].join(" ").toLocaleLowerCase("tr-TR").includes(term))
      .sort((a, b) => sort === "name" ? a.name.localeCompare(b.name, "tr") : (Date.parse(b.updatedAt ?? "") || 0) - (Date.parse(a.updatedAt ?? "") || 0) || a.name.localeCompare(b.name, "tr"));
  }, [projects, query, sort]);
  const canCreate = canCreateProject && onCreateProject;

  return (
    <div className="projects-page">
      <header className="projects-heading">
        <div><h1>Projeler</h1><p>Her işin için ayrı bir alan. Anahtarların düzenli kalsın.</p></div>
        {canCreate && <Button onClick={onCreateProject}><Plus aria-hidden="true" />Yeni proje</Button>}
      </header>
      <div className="projects-search-row">
        <label className="projects-search"><Search aria-hidden="true" /><span className="sr-only">Proje ara</span><Input type="search" placeholder="Proje adı veya açıklama ara…" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <div className="projects-view" role="group" aria-label="Proje görünümü">
          <button type="button" aria-label="Kart görünümü" aria-pressed={view === "grid"} onClick={() => setView("grid")}><LayoutGrid aria-hidden="true" /></button>
          <button type="button" aria-label="Liste görünümü" aria-pressed={view === "list"} onClick={() => setView("list")}><List aria-hidden="true" /></button>
        </div>
      </div>
      <div className="projects-list-heading"><span aria-live="polite">{visible.length} proje</span><Select aria-label="Proje sıralaması" value={sort} onChange={event => setSort(event.target.value)}><option value="recent">Son güncellenenler</option><option value="name">Ada göre</option></Select></div>
      <div className={`projects-grid projects-view-${view}`}>
        {visible.map(project => (
          <article className="project-card" key={project.id}>
            <button type="button" className="project-card-open" aria-label={`${project.name} projesi`} onClick={() => onSelect(project.id)}>
              <span className="project-icon"><FolderKey aria-hidden="true" /></span>
              <span className="project-card-name">{project.name}</span>
              <span className="project-description">{project.description || "Bu projeye ait erişim bilgileri."}</span>
              <span className="project-environments">
                {Object.entries(environments).map(([env, label]) => {
                  const count = project.environmentCounts?.[env as keyof typeof environments] ?? 0;
                  return count > 0 ? <span className={`project-env project-env-${env}`} key={env}>{label} {count}</span> : null;
                })}
                {project.tags.map(tag => <span className="project-tag" key={tag}>{tag}</span>)}
              </span>
              <span className="project-record-count"><KeyRound aria-hidden="true" />{project.keyCount} kayıt</span>
            </button>
            {onEditProject && (!canEditProject || canEditProject(project)) && <button type="button" className="project-edit" aria-label={`${project.name} projesini düzenle`} onClick={() => onEditProject(project)}><MoreHorizontal aria-hidden="true" /></button>}
          </article>
        ))}
        {visible.length > 0 && !query.trim() && canCreate && <button type="button" className="project-new-card" onClick={onCreateProject}><FolderPlus aria-hidden="true" /><strong>Yeni proje</strong><span>Bir sonraki işin için ayrı bir alan.</span></button>}
      </div>
      {visible.length === 0 && <div className="projects-empty">
        {projects.length ? <SearchX aria-hidden="true" /> : <FolderKey aria-hidden="true" />}
        <h2>{projects.length ? "Bir proje bulamadık" : canCreate ? "İlk projenle başla" : "Atanmış proje bulunmuyor"}</h2>
        <p>{projects.length ? "Başka bir ad veya daha kısa bir kelimeyle tekrar dene." : canCreate ? "Aynı işe ait anahtarları bir arada tut. Proje adını vermen yeterli." : emptyMessage}</p>
        {projects.length ? <Button variant="outline" onClick={() => setQuery("")}>Aramayı temizle</Button> : canCreate ? <Button onClick={onCreateProject}><Plus aria-hidden="true" />Proje oluştur</Button> : null}
      </div>}
      {projects.length > 0 && <div className="mt-6">
        <Suspense fallback={<div className="h-[260px] rounded-xl border border-[var(--border)] bg-[var(--card)]" role="status" aria-label="Canlı aktivite yükleniyor" />}>
          <LiveDashboard />
        </Suspense>
      </div>}
      <p className="projects-footnote"><FolderClosed aria-hidden="true" />Proje, aynı işe ait kayıtları ve ortamları bir arada tutar.</p>
    </div>
  );
}

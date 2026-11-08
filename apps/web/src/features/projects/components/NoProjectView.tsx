import type { ReactNode } from "react";
import type { ProjectSummary } from "@core/api/client";
import { Spinner } from "@core/ui/Spinner";
import { ProjectCardsGrid } from "./ProjectCardsGrid";

export function NoProjectView({ projects, loading, error, canCreateProject, onSelectProject, onCreateProject, projectCreateModal, onEditProject, canEditProject }: {
  projects: ProjectSummary[];
  loading: boolean;
  error: string;
  canCreateProject: boolean;
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
  projectCreateModal: ReactNode;
  onEditProject: (project: ProjectSummary) => void;
  canEditProject: (project: ProjectSummary) => boolean;
}) {
  if (loading) return <Spinner text="Projeler yükleniyor..." />;
  if (error) return <div className="projects-page"><div role="alert" className="projects-error">{error}</div></div>;
  return <>
    <ProjectCardsGrid projects={projects} onSelect={onSelectProject} canCreateProject={canCreateProject} onCreateProject={onCreateProject} onEditProject={onEditProject} canEditProject={canEditProject} emptyMessage="Henüz size atanmış bir proje yok. Yöneticinizden proje ataması talep edin." />
    {projectCreateModal}
  </>;
}

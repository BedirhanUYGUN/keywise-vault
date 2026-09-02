import type { ReactNode } from "react";
import { FolderOpen, Plus } from "lucide-react";

import type { ProjectSummary } from "@core/api/client";
import { Button } from "@core/ui/Button";
import { Spinner } from "@core/ui/Spinner";

import { ProjectCardsGrid } from "./ProjectCardsGrid";

/**
 * Proje secilmemis durum: yukleniyor / hata / proje yok / proje kartlari.
 * ProjectsPage'den ayrildi (Temizlik plani Adim 4); davranis ayni.
 */
export function NoProjectView({
  projects,
  loading,
  error,
  canCreateProject,
  onSelectProject,
  onCreateProject,
  projectCreateModal,
}: {
  projects: ProjectSummary[];
  loading: boolean;
  error: string;
  canCreateProject: boolean;
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
  projectCreateModal: ReactNode;
}) {
  if (loading) {
    return <Spinner text="Projeler yükleniyor..." />;
  }

  if (error) {
    return (
      <div className="p-6">
        <div className="rounded-md border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive-text)]">
          {error}
        </div>
      </div>
    );
  }

  if (projects.length === 0) {
    return (
      <>
        <div className="flex h-full items-center justify-center p-8">
          <div className="flex max-w-md flex-col items-center gap-4 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--muted)]">
              <FolderOpen className="h-8 w-8 text-[var(--muted-foreground)]" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[var(--foreground)]">
                Atanmış proje bulunmuyor
              </h3>
              <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                Henüz size atanmış bir proje yok. Yöneticinizden proje ataması talep edin.
              </p>
            </div>
            {canCreateProject && (
              <Button onClick={onCreateProject}>
                <Plus className="h-4 w-4" />
                Proje oluştur
              </Button>
            )}
          </div>
        </div>
        {projectCreateModal}
      </>
    );
  }

  return (
    <>
      <ProjectCardsGrid
        projects={projects}
        onSelect={onSelectProject}
        canCreateProject={canCreateProject}
        onCreateProject={onCreateProject}
      />
      {projectCreateModal}
    </>
  );
}

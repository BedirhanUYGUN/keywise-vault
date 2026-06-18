import { lazy, Suspense } from "react";
import { Key, Plus } from "lucide-react";
import type { ProjectSummary } from "@core/api/client";
import { Badge } from "@core/ui/Badge";
import { Button } from "@core/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@core/ui/Card";

const LiveDashboard = lazy(() =>
  import("@core/ui/LiveDashboard").then((mod) => ({ default: mod.LiveDashboard })),
);

function LiveDashboardSkeleton() {
  return (
    <div
      className="h-[260px] rounded-xl border border-[var(--border)] bg-[var(--card)]"
      aria-hidden
    />
  );
}

function handlePlasmaMove(event: React.PointerEvent<HTMLDivElement>) {
  const rect = event.currentTarget.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * 100;
  const y = ((event.clientY - rect.top) / rect.height) * 100;
  event.currentTarget.style.setProperty("--plasma-x", `${x}%`);
  event.currentTarget.style.setProperty("--plasma-y", `${y}%`);
}

export function ProjectCardsGrid({
  projects,
  onSelect,
  canCreateProject = false,
  onCreateProject,
}: {
  projects: ProjectSummary[];
  onSelect: (id: string) => void;
  canCreateProject?: boolean;
  onCreateProject?: () => void;
}) {
  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[var(--foreground)]">Projeler</h1>
          <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
            {projects.length} proje
          </p>
        </div>
        {canCreateProject && onCreateProject && (
          <Button onClick={onCreateProject}>
            <Plus className="h-4 w-4" />
            Yeni Proje
          </Button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {projects.map((project) => (
          <Card
            key={project.id}
            className="plasma-card cursor-pointer"
            onClick={() => onSelect(project.id)}
            onPointerMove={handlePlasmaMove}
          >
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{project.name}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {project.tags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {project.tags.map((tag) => (
                    <Badge key={tag} variant="secondary">{tag}</Badge>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-2 text-sm text-[var(--muted-foreground)]">
                <Key className="h-3.5 w-3.5" />
                <span>{project.keyCount} anahtar</span>
              </div>
              {project.prodAccess && (
                <Badge variant="outline" className="w-fit text-xs">PROD</Badge>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
      {/* Canli aktivite proje kartlarinin altinda kalir (2026-06 istegi). */}
      <Suspense fallback={<LiveDashboardSkeleton />}>
        <LiveDashboard />
      </Suspense>
    </div>
  );
}

import { Key } from "lucide-react";
import type { ProjectSummary } from "@core/api/client";
import { Badge } from "@core/ui/Badge";
import { Card, CardContent, CardHeader, CardTitle } from "@core/ui/Card";

export function ProjectCardsGrid({
  projects,
  onSelect,
}: {
  projects: ProjectSummary[];
  onSelect: (id: string) => void;
}) {
  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h1 className="text-xl font-semibold text-[var(--foreground)]">Projeler</h1>
        <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
          {projects.length} proje
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {projects.map((project) => (
          <Card
            key={project.id}
            className="cursor-pointer transition-colors hover:border-[var(--primary)]/50"
            onClick={() => onSelect(project.id)}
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
    </div>
  );
}

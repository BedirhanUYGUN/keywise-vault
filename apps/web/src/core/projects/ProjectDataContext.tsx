import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { fetchProjects, type ProjectSummary } from "@core/api/client";

type ProjectDataContextValue = {
  projects: ProjectSummary[];
  loading: boolean;
  error: string;
  refreshProjects: () => Promise<boolean>;
  getProjectById: (projectId: string) => ProjectSummary | undefined;
};

const ProjectDataContext = createContext<ProjectDataContextValue | null>(null);

export function ProjectDataProvider({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const refreshProjects = useCallback(async () => {
    if (!enabled) {
      setProjects([]);
      setError("");
      return false;
    }

    setLoading(true);
    setError("");
    try {
      const rows = await fetchProjects();
      setProjects(rows);
      return true;
    } catch (err) {
      setProjects([]);
      setError(err instanceof Error ? err.message : "Projeler yüklenemedi.");
      return false;
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  const getProjectById = useCallback(
    (projectId: string) => projects.find((project) => project.id === projectId),
    [projects],
  );

  const value = useMemo(
    () => ({
      projects,
      loading,
      error,
      refreshProjects,
      getProjectById,
    }),
    [projects, loading, error, refreshProjects, getProjectById],
  );

  return <ProjectDataContext.Provider value={value}>{children}</ProjectDataContext.Provider>;
}

export function useProjectData() {
  const context = useContext(ProjectDataContext);
  if (!context) {
    throw new Error("useProjectData must be used within ProjectDataProvider");
  }
  return context;
}

import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { ProjectDataProvider, useProjectData } from "@core/projects/ProjectDataContext";

const mockFetchProjects = vi.fn();

vi.mock("@core/api/client", () => ({
  fetchProjects: (...args: unknown[]) => mockFetchProjects(...args),
}));

function ProjectCount({ label }: { label: string }) {
  const { projects, loading } = useProjectData();
  return (
    <div>
      {label}: {loading ? "loading" : projects.length}
    </div>
  );
}

describe("ProjectDataContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchProjects.mockResolvedValue([
      { id: "p1", name: "Apollo", tags: [], keyCount: 2, prodAccess: true },
    ]);
  });

  it("birden fazla tuketici icin proje listesini tek kez fetch eder", async () => {
    render(
      <ProjectDataProvider enabled>
        <ProjectCount label="A" />
        <ProjectCount label="B" />
      </ProjectDataProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("A: 1")).toBeInTheDocument();
      expect(screen.getByText("B: 1")).toBeInTheDocument();
    });
    expect(mockFetchProjects).toHaveBeenCalledTimes(1);
  });
});

import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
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

  it("liste başarıyla yenilendiğinde true döndürür", async () => {
    const { result } = renderHook(() => useProjectData(), {
      wrapper: ({ children }) => <ProjectDataProvider>{children}</ProjectDataProvider>,
    });
    await waitFor(() => expect(result.current.projects).toHaveLength(1));
    mockFetchProjects.mockResolvedValue([]);

    let outcome: unknown;
    await act(async () => { outcome = await result.current.refreshProjects(); });

    expect(outcome).toBe(true);
    expect(result.current.projects).toEqual([]);
    expect(result.current.error).toBe("");
    expect(result.current.loading).toBe(false);
  });

  it("liste yenileme başarısızsa hatayı gösterir ve reject etmeden false döndürür", async () => {
    const { result } = renderHook(() => useProjectData(), {
      wrapper: ({ children }) => <ProjectDataProvider>{children}</ProjectDataProvider>,
    });
    await waitFor(() => expect(result.current.projects).toHaveLength(1));
    mockFetchProjects.mockRejectedValue(new Error("Bağlantı kurulamadı."));

    let outcome: unknown;
    await act(async () => { outcome = await result.current.refreshProjects(); });

    expect(outcome).toBe(false);
    expect(result.current.projects).toEqual([]);
    expect(result.current.error).toBe("Bağlantı kurulamadı.");
    expect(result.current.loading).toBe(false);
  });

  it("proje verisi kapalıyken fetch yapmadan false döndürür", async () => {
    const { result } = renderHook(() => useProjectData(), {
      wrapper: ({ children }) => <ProjectDataProvider enabled={false}>{children}</ProjectDataProvider>,
    });

    let outcome: unknown;
    await act(async () => { outcome = await result.current.refreshProjects(); });

    expect(outcome).toBe(false);
    expect(mockFetchProjects).not.toHaveBeenCalled();
    expect(result.current.projects).toEqual([]);
    expect(result.current.error).toBe("");
  });
});

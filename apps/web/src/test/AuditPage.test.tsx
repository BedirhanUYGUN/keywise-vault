import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuditPage } from "@features/audit/AuditPage";

const mockFetchAudit = vi.fn();
const mockFetchProjects = vi.fn();

vi.mock("@core/api/client", () => ({
  fetchAudit: (...args: unknown[]) => mockFetchAudit(...args),
  fetchProjects: (...args: unknown[]) => mockFetchProjects(...args),
}));

vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "admin@test.com", name: "Admin", role: "admin", assignments: [], preferences: {} },
  }),
}));

vi.mock("@core/projects/ProjectDataContext", () => ({
  useProjectData: () => ({
    projects: [{ id: "apollo", name: "Apollo", tags: [], keyCount: 1, prodAccess: true }],
    loading: false,
    error: "",
    refreshProjects: vi.fn(),
    getProjectById: vi.fn(),
  }),
}));

describe("AuditPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchProjects.mockResolvedValue([{ id: "apollo", name: "Apollo", tags: [], keyCount: 1, prodAccess: true }]);
    mockFetchAudit.mockResolvedValue([
      {
        id: "a1",
        action: "secret_deleted",
        actor: "admin@test.com",
        projectId: "apollo",
        secretName: "STRIPE_KEY",
        occurredAt: "2026-01-01T00:00:00Z",
      },
    ]);
  });

  it("filtreleri sadece Filtrele butonuna basilinca uygular", async () => {
    const user = userEvent.setup();
    render(<AuditPage />);

    await waitFor(() => {
      expect(screen.getByText("STRIPE_KEY")).toBeInTheDocument();
    });
    expect(mockFetchAudit).toHaveBeenCalledTimes(1);

    const actionSelect = screen.getAllByRole("combobox")[0];
    await user.selectOptions(actionSelect, "secret_deleted");

    expect(mockFetchAudit).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /filtrele/i }));

    await waitFor(() => {
      expect(mockFetchAudit).toHaveBeenLastCalledWith(
        expect.objectContaining({ action: "secret_deleted" }),
      );
    });
  });
});

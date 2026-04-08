import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SearchPage } from "@features/search/SearchPage";

const mockFetchProjects = vi.fn();
const mockSearchSecrets = vi.fn();

vi.mock("@core/api/client", () => ({
  fetchProjects: (...args: unknown[]) => mockFetchProjects(...args),
  searchSecrets: (...args: unknown[]) => mockSearchSecrets(...args),
}));

vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "admin@test.com", name: "Admin", role: "admin", assignments: [], preferences: {} },
  }),
}));

describe("SearchPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchProjects.mockResolvedValue([{ id: "apollo", name: "Apollo", tags: [], keyCount: 1, prodAccess: true }]);
    mockSearchSecrets.mockResolvedValue([
      {
        id: "s1",
        projectId: "apollo",
        name: "Stripe Key",
        provider: "Stripe",
        type: "key",
        environment: "dev",
        keyName: "STRIPE_KEY",
        version: 1,
        valueMasked: "sk_***",
        updatedAt: "2026-01-01T00:00:00Z",
        tags: ["payment"],
        notes: "",
        updatedByName: null,
        lastCopiedAt: null,
      },
    ]);
  });

  it("arama sonuclarini gosterir ve sorguyu gonderir", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <SearchPage />
      </MemoryRouter>,
    );

    // Component only triggers search when there is a non-empty query or active filter.
    // Type a query first to trigger the search.
    const input = screen.getByPlaceholderText(/Ad, sağlayıcı veya anahtar ile ara/i);
    await user.type(input, "stripe");

    await waitFor(() => {
      expect(mockSearchSecrets).toHaveBeenLastCalledWith(
        expect.objectContaining({ query: "stripe" }),
      );
    });

    await waitFor(() => {
      expect(screen.getByText("Stripe Key")).toBeInTheDocument();
    });
  });
});

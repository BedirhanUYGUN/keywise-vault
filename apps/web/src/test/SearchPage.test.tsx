import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SearchPage } from "@features/search/SearchPage";

const mockSearchSecrets = vi.fn();

vi.mock("@core/api/client", () => ({
  searchSecrets: (...args: unknown[]) => mockSearchSecrets(...args),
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
  }),
}));

const stripeSearchResult = {
  items: [
    {
      id: "s1",
      projectId: "apollo",
      name: "Stripe Key",
      provider: "Stripe",
      type: "key",
      environment: "dev",
      keyName: "STRIPE_KEY",
      version: 1,
      valueMasked: "********",
      updatedAt: "2026-01-01T00:00:00Z",
      tags: ["payment"],
      notes: "",
      updatedByName: null,
      lastCopiedAt: null,
    },
  ],
  total: 1,
  limit: 20,
  offset: 0,
  hasMore: false,
};

describe("SearchPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchSecrets.mockResolvedValue(stripeSearchResult);
  });

  it("arama butonuna basildiginda sorguyu gonderir", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <SearchPage />
      </MemoryRouter>,
    );

    const input = screen.getByLabelText(/arama sorgusu/i);
    await user.type(input, "stripe");

    expect(mockSearchSecrets).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /ara/i }));

    await waitFor(() => {
      expect(mockSearchSecrets).toHaveBeenLastCalledWith(
        expect.objectContaining({ query: "stripe", limit: 20, offset: 0 }),
      );
    });
    expect(await screen.findByText("Stripe Key")).toBeInTheDocument();
  });

  it("sayfa degisiminde offset ile arama yapar", async () => {
    const user = userEvent.setup();
    mockSearchSecrets
      .mockResolvedValueOnce({ ...stripeSearchResult, total: 25, hasMore: true })
      .mockResolvedValueOnce({ ...stripeSearchResult, offset: 20 });

    render(
      <MemoryRouter>
        <SearchPage />
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/arama sorgusu/i), "stripe");
    await user.click(screen.getByRole("button", { name: /ara/i }));

    await waitFor(() => expect(screen.getByRole("button", { name: /sonraki/i })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: /sonraki/i }));

    await waitFor(() => {
      expect(mockSearchSecrets).toHaveBeenLastCalledWith(
        expect.objectContaining({ query: "stripe", limit: 20, offset: 20 }),
      );
    });
  });

  it("temizle butonu filtreleri ve sonuclari sifirlar", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <SearchPage />
      </MemoryRouter>,
    );

    const input = screen.getByLabelText(/arama sorgusu/i);
    await user.type(input, "stripe");
    await user.click(screen.getByRole("button", { name: /ara/i }));

    expect(await screen.findByText("Stripe Key")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /temizle/i }));

    expect(input).toHaveValue("");
    expect(screen.queryByText("Stripe Key")).not.toBeInTheDocument();
    expect(screen.getByText(/arama kriteri girin/i)).toBeInTheDocument();
  });
});

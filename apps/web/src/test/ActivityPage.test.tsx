import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityPage } from "@features/activity/ActivityPage";

const mockFetchRecentActivity = vi.fn();

vi.mock("@core/api/client", () => ({
  fetchRecentActivity: (...args: unknown[]) => mockFetchRecentActivity(...args),
}));

vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: "u1",
      email: "ben@test.com",
      name: "Ben",
      role: "member",
      accountType: "personal",
      assignments: [],
      preferences: {},
    },
  }),
}));

describe("ActivityPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("kendi islemlerini Turkce cumlelerle listeler", async () => {
    mockFetchRecentActivity.mockResolvedValue([
      {
        id: "e1",
        action: "secret_updated",
        actor: "ben@test.com",
        projectId: "apollo",
        secretName: "STRIPE_KEY",
        occurredAt: "2026-06-06T10:00:00Z",
      },
      {
        id: "e2",
        action: "vault_profile_updated",
        actor: "ben@test.com",
        projectId: "unknown",
        secretName: "unknown",
        occurredAt: "2026-06-05T09:00:00Z",
      },
    ]);

    render(<ActivityPage />);

    await waitFor(() => {
      expect(screen.getByText('"STRIPE_KEY" anahtarı güncellendi')).toBeInTheDocument();
    });
    expect(screen.getByText("Vault profili güncellendi")).toBeInTheDocument();
    expect(mockFetchRecentActivity).toHaveBeenCalledWith({ limit: 50 });
  });

  it("kayit yoksa bos durum mesaji gosterir", async () => {
    mockFetchRecentActivity.mockResolvedValue([]);

    render(<ActivityPage />);

    await waitFor(() => {
      expect(screen.getByText("Henüz kayıtlı bir işlem yok.")).toBeInTheDocument();
    });
  });
});

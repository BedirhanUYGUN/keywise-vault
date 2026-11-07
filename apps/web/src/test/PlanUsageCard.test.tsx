import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFetchQuota = vi.fn();

vi.mock("@core/api/client", () => ({
  fetchQuota: () => mockFetchQuota(),
}));

import { PlanUsageCard } from "@features/settings/PlanUsageCard";

describe("PlanUsageCard", () => {
  beforeEach(() => {
    mockFetchQuota.mockReset();
  });

  it("ucretsiz planda kullanim ve siniri birlikte gosterir", async () => {
    mockFetchQuota.mockResolvedValueOnce({
      plan: "free",
      planLabel: "Ücretsiz",
      members: { used: 1, limit: 1 },
      secrets: { used: 12, limit: 25 },
    });

    render(<PlanUsageCard />);

    await waitFor(() => expect(screen.getByText("Ücretsiz")).toBeInTheDocument());
    expect(screen.getByText("1 / 1")).toBeInTheDocument();
    expect(screen.getByText("12 / 25")).toBeInTheDocument();
    // Sinir varsa kullanici ne olacagini bilmeli.
    expect(screen.getByText(/Sınıra ulaştığınızda/i)).toBeInTheDocument();
  });

  it("sinirsiz kaynagi oran cubugu olmadan gosterir", async () => {
    mockFetchQuota.mockResolvedValueOnce({
      plan: "team",
      planLabel: "Ekip",
      members: { used: 4, limit: null },
      secrets: { used: 120, limit: null },
    });

    render(<PlanUsageCard />);

    await waitFor(() => expect(screen.getByText("Ekip")).toBeInTheDocument());
    expect(screen.getByText("4 · sınırsız")).toBeInTheDocument();
    expect(screen.getByText("120 · sınırsız")).toBeInTheDocument();
    // Sinir yoksa paywall metni degil, durumu anlatan cumle gorunmeli.
    expect(screen.queryByText(/Sınıra ulaştığınızda/i)).not.toBeInTheDocument();
    expect(screen.getByText(/bir sınır uygulanmıyor/i)).toBeInTheDocument();
  });

  it("kota okunamazsa hatayi gosterir", async () => {
    mockFetchQuota.mockRejectedValueOnce(new Error("Kota bilgisi alınamadı"));

    render(<PlanUsageCard />);

    await waitFor(() =>
      expect(screen.getByText("Kota bilgisi alınamadı")).toBeInTheDocument(),
    );
  });
});

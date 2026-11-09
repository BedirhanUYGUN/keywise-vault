import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFetchRecentActivity = vi.fn();
const mockPulse = vi.fn();

vi.mock("@core/api/client", () => ({
  fetchRecentActivity: (...args: unknown[]) => mockFetchRecentActivity(...args),
}));

vi.mock("@core/ui/OrbitalScene", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    OrbitalScene: React.forwardRef((_props: unknown, ref: React.Ref<unknown>) => {
      React.useImperativeHandle(ref, () => ({
        pulse: (strength?: number) => mockPulse(strength),
      }));
      return <div data-testid="orbital-stub" />;
    }),
  };
});

import { LiveDashboard } from "@core/ui/LiveDashboard";

describe("LiveDashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  it("ilk fetch'i acilista yapip event'leri gosterir", async () => {
    mockFetchRecentActivity.mockResolvedValueOnce([
      {
        id: "evt-1",
        action: "secret_copied",
        actor: "ali@test.com",
        projectId: "apollo",
        secretName: "AWS_KEY",
        occurredAt: new Date(Date.now() - 5000).toISOString(),
      },
    ]);

    render(<LiveDashboard />);

    await waitFor(() => {
      expect(mockFetchRecentActivity).toHaveBeenCalledTimes(1);
      expect(screen.getByText("AWS_KEY")).toBeInTheDocument();
    });

    // Ilk yukleme pulse atmamali (sadece yeni gelenler pulse atar)
    expect(mockPulse).not.toHaveBeenCalled();
  });

  it("yeni event geldiginde pulse cagrilir ve feed'e eklenir", async () => {
    const initialIso = new Date(Date.now() - 60_000).toISOString();
    const newIso = new Date(Date.now() - 1000).toISOString();

    mockFetchRecentActivity.mockResolvedValueOnce([
      {
        id: "evt-1",
        action: "secret_copied",
        actor: "ali@test.com",
        projectId: "apollo",
        secretName: "AWS_KEY",
        occurredAt: initialIso,
      },
    ]);
    mockFetchRecentActivity.mockResolvedValueOnce([
      {
        id: "evt-2",
        action: "secret_revealed",
        actor: "ayse@test.com",
        projectId: "apollo",
        secretName: "STRIPE_KEY",
        occurredAt: newIso,
      },
    ]);

    render(<LiveDashboard />);

    await waitFor(() => {
      expect(screen.getByText("AWS_KEY")).toBeInTheDocument();
    });

    await vi.advanceTimersByTimeAsync(8500);

    await waitFor(() => {
      expect(mockFetchRecentActivity).toHaveBeenCalledTimes(2);
      expect(screen.getByText("STRIPE_KEY")).toBeInTheDocument();
    });

    expect(mockPulse).toHaveBeenCalledTimes(1);
    // secret_revealed -> 1.4
    expect(mockPulse).toHaveBeenLastCalledWith(1.4);
  });

  it("API hatasi olunca yenileme hatasi rozetini gosterir", async () => {
    mockFetchRecentActivity.mockRejectedValueOnce(new Error("ag hatasi"));

    render(<LiveDashboard />);

    await waitFor(() => {
      expect(screen.getByText(/yenileme hatası/i)).toBeInTheDocument();
    });
  });
});

import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "@core/ui/ErrorBoundary";

const mockReportClientError = vi.fn();

vi.mock("@core/api/client", () => ({
  reportClientError: (...args: unknown[]) => mockReportClientError(...args),
}));

function BrokenComponent() {
  throw new Error("Render exploded");
  return null;
}

describe("ErrorBoundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("renders a safe fallback and reports render failures", async () => {
    mockReportClientError.mockResolvedValue(undefined);

    render(
      <ErrorBoundary>
        <BrokenComponent />
      </ErrorBoundary>,
    );

    expect(screen.getByText("Beklenmeyen bir hata olustu.")).toBeInTheDocument();
    await waitFor(() => {
      expect(mockReportClientError).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Render exploded",
          source: "render",
        }),
      );
    });
  });
});

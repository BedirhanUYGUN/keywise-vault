import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ExportModal } from "@core/ui/ExportModal";

const mockCopyWithTimer = vi.fn();
const mockShowToast = vi.fn();
const mockBuildExport = vi.fn();

vi.mock("@core/ui/AppUiContext", () => ({
  useAppUi: () => ({
    copyWithTimer: (...args: unknown[]) => mockCopyWithTimer(...args),
    showToast: (...args: unknown[]) => mockShowToast(...args),
  }),
}));

const defaultProps = {
  open: true,
  onClose: vi.fn(),
  projectId: "p1",
  projectName: "Apollo API",
  activeEnv: "dev" as const,
  availableTags: ["api"],
  onBuildExport: mockBuildExport,
};

describe("ExportModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBuildExport.mockResolvedValue("API_KEY=sk-local");
  });

  it("builds export content via client-side callback before copying", async () => {
    const user = userEvent.setup();
    render(<ExportModal {...defaultProps} />);

    await user.type(screen.getByLabelText(/aktarma nedeni/i), "local backup");
    await user.click(screen.getByRole("button", { name: /Panoya Kopyala/i }));

    await waitFor(() => {
      expect(mockBuildExport).toHaveBeenCalledWith(
        expect.objectContaining({
          scope: "current",
          env: "dev",
          format: "env",
          tag: undefined,
          reason: "local backup",
        }),
      );
    });
    expect(mockCopyWithTimer).toHaveBeenCalledWith(
      expect.objectContaining({ value: "API_KEY=sk-local" }),
    );
  });
});

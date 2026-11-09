import { act, render, screen, waitFor } from "@testing-library/react";
import { invalidateVaultLifecycle } from "@core/crypto/vaultLifecycle";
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
  it("tüm ortamlar görünümünden açıldığında kapsamı daraltmaz", async () => {
    const user = userEvent.setup();
    render(<ExportModal {...defaultProps} initialScope="all" />);
    expect(screen.getByLabelText("Kapsam")).toHaveValue("all");
    expect(screen.getByRole("button", { name: /Panoya Kopyala/i })).toBeDisabled();
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: /Panoya Kopyala/i }));
    await waitFor(() => expect(mockBuildExport).toHaveBeenCalledWith(expect.objectContaining({ scope: "all" })));
  });
  it("does not copy an export completed after vault lock", async () => {
    let finish!: (value: string) => void;
    mockBuildExport.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve; }));
    const user = userEvent.setup();
    render(<ExportModal {...defaultProps} />);
    await user.click(screen.getByRole("button", { name: /Panoya Kopyala/i }));
    act(() => invalidateVaultLifecycle());
    await act(async () => { finish("SYNTHETIC_PRIVATE_EXPORT"); });
    expect(mockCopyWithTimer).not.toHaveBeenCalled();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mockBuildExport.mockResolvedValue("API_KEY=sk-local");
  });

  it("builds export content via client-side callback before copying", async () => {
    const user = userEvent.setup();
    render(<ExportModal {...defaultProps} />);

    await user.click(screen.getByRole("button", { name: /Panoya Kopyala/i }));

    await waitFor(() => {
      expect(mockBuildExport).toHaveBeenCalledWith(
        expect.objectContaining({
          scope: "current",
          env: "dev",
          format: "env",
          tag: undefined,
        }),
      );
    });
    expect(mockCopyWithTimer).toHaveBeenCalledWith(
      expect.objectContaining({ value: "API_KEY=sk-local" }),
    );
  });
});

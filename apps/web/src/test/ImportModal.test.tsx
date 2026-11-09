import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { invalidateVaultLifecycle } from "@core/crypto/vaultLifecycle";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImportModal } from "@core/ui/ImportModal";

const mockShowToast = vi.fn();
const mockImportPairs = vi.fn();

vi.mock("@core/ui/AppUiContext", () => ({
  useAppUi: () => ({ showToast: (...args: unknown[]) => mockShowToast(...args) }),
}));

const defaultProps = {
  open: true,
  onClose: vi.fn(),
  projectId: "proj-1",
  projectName: "Test Project",
  activeEnv: "dev" as const,
  onImported: vi.fn(),
  onImportPairs: mockImportPairs,
};

describe("ImportModal", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("ignores a file read completed after vault lock", () => {
    let finish!: () => void;
    vi.stubGlobal("FileReader", class {
      result = "API_KEY=SYNTHETIC_LATE_FILE";
      onload: (() => void) | null = null;
      readAsText() { finish = () => this.onload?.(); }
    });
    const { container } = render(<ImportModal {...defaultProps} />);
    fireEvent.change(container.querySelector('input[type="file"]')!, {
      target: { files: [new File(["synthetic"], "example.env")] },
    });
    act(() => invalidateVaultLifecycle());
    act(() => finish());
    expect(screen.getByPlaceholderText(/API_KEY/)).toHaveValue("");
  });
  it("forgets pasted import content when vault locks", async () => {
    const user = userEvent.setup();
    render(<ImportModal {...defaultProps} />);
    const input = screen.getByPlaceholderText(/API_KEY/);
    await user.click(input);
    await user.paste("API_KEY=SYNTHETIC_IMPORT_VALUE");
    act(() => invalidateVaultLifecycle());
    expect(input).toHaveValue("");
    expect(defaultProps.onClose).toHaveBeenCalled();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mockImportPairs.mockResolvedValue({
      projectId: "proj-1",
      environment: "dev",
      inserted: 2,
      updated: 0,
      skipped: 0,
      failed: 0,
      total: 2,
    });
  });

  it("acilip kapanir", () => {
    const { rerender } = render(<ImportModal {...defaultProps} />);
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    rerender(<ImportModal {...defaultProps} open={false} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("icerik yapistirildiginda onizlemeyi client tarafinda uretir", async () => {
    const user = userEvent.setup();
    render(<ImportModal {...defaultProps} />);

    const textarea = screen.getByPlaceholderText(/API_KEY/);
    await user.click(textarea);
    await user.paste("API_KEY=sk-abc\nDB_HOST=localhost");

    await waitFor(() => {
      expect(screen.getByText("2 cift")).toBeInTheDocument();
    });
    expect(mockImportPairs).not.toHaveBeenCalled();
  });

  it("commit sirasinda plaintext icerigi backend yerine parent callback'e gonderir", async () => {
    const user = userEvent.setup();
    render(<ImportModal {...defaultProps} />);

    const textarea = screen.getByPlaceholderText(/API_KEY/);
    await user.click(textarea);
    await user.paste("API_KEY=sk-abc\nDB_HOST=localhost");

    await waitFor(() => expect(screen.getByText("2 cift")).toBeInTheDocument());

    const importButtons = screen.getAllByRole("button", { name: /İçeri Aktar/i });
    const commitButton = importButtons.find((btn) => !btn.hasAttribute("disabled"));
    expect(commitButton).toBeDefined();
    await user.click(commitButton!);

    await waitFor(() => {
      expect(mockImportPairs).toHaveBeenCalledWith(
        expect.objectContaining({
          environment: "dev",
          pairs: [
            { key: "API_KEY", value: "sk-abc" },
            { key: "DB_HOST", value: "localhost" },
          ],
          provider: "Imported",
          type: "key",
          conflictStrategy: "skip",
          tags: ["imported"],
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getByText("2 eklenen")).toBeInTheDocument();
      expect(screen.getByText("0 atlanan (zaten var)")).toBeInTheDocument();
    });

    expect(defaultProps.onImported).toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith("İçeri aktarım işlemi tamamlandı", "success");
  });

  it("gercek hata (failed) varsa basariyi maskelemez, uyari gosterir", async () => {
    mockImportPairs.mockResolvedValue({
      projectId: "proj-1",
      environment: "dev",
      inserted: 1,
      updated: 0,
      skipped: 0,
      failed: 1,
      total: 2,
    });

    const user = userEvent.setup();
    render(<ImportModal {...defaultProps} />);

    const textarea = screen.getByPlaceholderText(/API_KEY/);
    await user.click(textarea);
    await user.paste("API_KEY=sk-abc\nDB_HOST=localhost");

    await waitFor(() => expect(screen.getByText("2 cift")).toBeInTheDocument());

    const importButtons = screen.getAllByRole("button", { name: /İçeri Aktar/i });
    const commitButton = importButtons.find((btn) => !btn.hasAttribute("disabled"));
    await user.click(commitButton!);

    await waitFor(() => {
      expect(screen.getByText("1 eklenemedi")).toBeInTheDocument();
    });
    // Basari toast'i DEGIL, warning gosterilmeli (sessiz veri kaybi maskelenmez).
    expect(mockShowToast).toHaveBeenCalledWith(
      "İçeri aktarım tamamlandı: 1 eklendi, 1 eklenemedi",
      "warning",
    );
  });
});

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VaultGate } from "@core/vault/VaultGate";

const mockAcknowledge = vi.fn();
const mockCompleteMigration = vi.fn();
const mockLogout = vi.fn();
const authState: { vaultPending: unknown } = { vaultPending: null };

vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "u1@test.com", name: "U", role: "member", assignments: [], preferences: {} },
    vaultPending: authState.vaultPending,
    acknowledgeRecoveryKit: mockAcknowledge,
    completeLegacyMigration: mockCompleteMigration,
    logout: mockLogout,
  }),
}));

vi.mock("qrcode", () => ({
  default: { toDataURL: () => Promise.resolve("data:image/png;base64,AAAA") },
}));

describe("VaultGate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.vaultPending = null;
  });

  it("renders nothing when no vault step is pending", () => {
    const { container } = render(<VaultGate />);
    expect(container.querySelector("dialog")).toBeNull();
  });

  it("shows the recovery key once and requires save + acknowledgement before continuing", async () => {
    authState.vaultPending = { kind: "recovery-kit", recoveryKey: "ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ23-4567" };
    const user = userEvent.setup();
    render(<VaultGate />);

    expect(screen.getByTestId("recovery-key")).toHaveTextContent("ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ23-4567");
    const done = screen.getByRole("button", { name: /Devam Et/i });
    expect(done).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /Kopyala/i }));
    expect(done).toBeDisabled();
    await user.click(screen.getByRole("checkbox"));
    expect(done).toBeEnabled();

    await user.click(done);
    expect(mockAcknowledge).toHaveBeenCalledOnce();
  });

  it("asks the old vault password for a legacy profile and forwards it", async () => {
    authState.vaultPending = {
      kind: "legacy-migration",
      legacyProfile: { publicKey: {}, encryptedPrivateKey: { scheme: "zkn-v1" }, kdf: {} },
      password: "raw",
      credentials: {},
    };
    mockCompleteMigration.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<VaultGate />);

    await user.type(screen.getByLabelText(/Eski vault şifreniz/i), "eski-vault");
    await user.click(screen.getByRole("button", { name: /Geçişi Tamamla/i }));

    await waitFor(() => {
      expect(mockCompleteMigration).toHaveBeenCalledWith({ legacyVaultPassword: "eski-vault" });
    });
  });

  it("shows a wrong-password error from the migration and lets the user reset instead", async () => {
    authState.vaultPending = {
      kind: "legacy-migration",
      legacyProfile: { publicKey: {}, encryptedPrivateKey: { scheme: "zkn-v1" }, kdf: {} },
      password: "raw",
      credentials: {},
    };
    mockCompleteMigration.mockRejectedValueOnce(new Error("Vault sifresi gecersiz."));
    mockCompleteMigration.mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    render(<VaultGate />);

    await user.type(screen.getByLabelText(/Eski vault şifreniz/i), "yanlis");
    await user.click(screen.getByRole("button", { name: /Geçişi Tamamla/i }));
    expect(await screen.findByText(/Eski vault şifresi hatalı/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /hatırlamıyorum/i }));
    expect(screen.getByText(/kalıcı olarak kaybolur/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Yeni vault oluştur/i }));

    await waitFor(() => {
      expect(mockCompleteMigration).toHaveBeenLastCalledWith({ resetIdentity: true });
    });
  });

  it("migrates without asking anything when there is no legacy vault profile", async () => {
    authState.vaultPending = { kind: "legacy-migration", legacyProfile: null, password: "raw", credentials: {} };
    mockCompleteMigration.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<VaultGate />);

    expect(screen.queryByLabelText(/Eski vault şifreniz/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Geçişi Tamamla/i }));
    await waitFor(() => {
      expect(mockCompleteMigration).toHaveBeenCalledWith({ resetIdentity: true });
    });
  });
});

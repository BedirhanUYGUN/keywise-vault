import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CommandPalette } from "@core/palette/CommandPalette";

const mockSearchSecrets = vi.fn();
const mockCreateProjectSecret = vi.fn();
const mockRevealSecretValue = vi.fn();
const mockTrackCopyEvent = vi.fn();
const mockGetProjectVaultKey = vi.fn();
const mockEncryptSecretValue = vi.fn();
const mockDecryptSecretValue = vi.fn();
const mockCopyWithTimer = vi.fn();
const mockShowToast = vi.fn();
const mockRefreshProjects = vi.fn();
const mockNavigate = vi.fn();

vi.mock("@core/api/client", () => ({
  searchSecrets: (...args: unknown[]) => mockSearchSecrets(...args),
  createProjectSecret: (...args: unknown[]) => mockCreateProjectSecret(...args),
  revealSecretValue: (...args: unknown[]) => mockRevealSecretValue(...args),
  trackCopyEvent: (...args: unknown[]) => mockTrackCopyEvent(...args),
}));

vi.mock("@core/crypto/vaultSession", () => ({
  getProjectVaultKey: (...args: unknown[]) => mockGetProjectVaultKey(...args),
}));

vi.mock("@core/crypto/vaultCrypto", () => ({
  encryptSecretValue: (...args: unknown[]) => mockEncryptSecretValue(...args),
  decryptSecretValue: (...args: unknown[]) => mockDecryptSecretValue(...args),
}));

vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1", email: "u1@test.com", name: "U", role: "admin", assignments: [], preferences: {} } }),
}));

vi.mock("@core/projects/ProjectDataContext", () => ({
  useProjectData: () => ({
    projects: [
      { id: "p1", name: "TBR", tags: [], keyCount: 3, prodAccess: true },
      { id: "p2", name: "Acmehub", tags: [], keyCount: 0, prodAccess: true },
    ],
    refreshProjects: (...args: unknown[]) => mockRefreshProjects(...args),
  }),
}));

vi.mock("@core/ui/AppUiContext", () => ({
  useAppUi: () => ({
    copyWithTimer: (...args: unknown[]) => mockCopyWithTimer(...args),
    showToast: (...args: unknown[]) => mockShowToast(...args),
  }),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => mockNavigate };
});

const stripeSecret = {
  id: "s1",
  projectId: "p1",
  name: "Stripe Key",
  provider: "Stripe",
  type: "key",
  environment: "dev",
  keyName: "STRIPE_SECRET_KEY",
  version: 1,
  valueMasked: "sk_l••••",
  encryptionMode: "client",
  updatedAt: new Date().toISOString(),
  tags: [],
  notes: "",
};

function renderPalette(onClose = vi.fn()) {
  render(
    <MemoryRouter>
      <CommandPalette open onClose={onClose} />
    </MemoryRouter>,
  );
  return onClose;
}

describe("CommandPalette", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockSearchSecrets.mockResolvedValue({ items: [stripeSecret], total: 1, limit: 8, offset: 0, hasMore: false });
    mockRevealSecretValue.mockResolvedValue({
      secretId: "s1",
      projectId: "p1",
      keyName: "STRIPE_SECRET_KEY",
      encryptionMode: "client",
      encryptedValue: { scheme: "zkn-v1", algorithm: "AES-256-GCM", nonce: "n", ciphertext: "c" },
    });
    mockGetProjectVaultKey.mockResolvedValue({ type: "secret" });
    mockDecryptSecretValue.mockResolvedValue("sk_live_decrypted");
    mockEncryptSecretValue.mockResolvedValue({ scheme: "zkn-v1", algorithm: "AES-256-GCM", nonce: "n2", ciphertext: "c2" });
    mockCopyWithTimer.mockResolvedValue(undefined);
    mockCreateProjectSecret.mockResolvedValue(stripeSecret);
    mockTrackCopyEvent.mockResolvedValue({ ok: true });
  });

  it("searches as you type and Enter copies the decrypted value", async () => {
    const user = userEvent.setup();
    const onClose = renderPalette();

    await user.type(screen.getByLabelText(/Ara veya secret yapıştır/i), "stripe");
    expect(await screen.findByText("Stripe Key")).toBeInTheDocument();
    expect(mockSearchSecrets).toHaveBeenCalledWith(expect.objectContaining({ query: "stripe", limit: 8 }));
    expect(screen.getByText("TBR")).toBeInTheDocument();

    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(mockCopyWithTimer).toHaveBeenCalledWith(
        expect.objectContaining({ value: "sk_live_decrypted", successMessage: "STRIPE_SECRET_KEY panoya kopyalandı" }),
      );
    });
    expect(mockGetProjectVaultKey).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: "p1", allowCreate: false }),
      expect.any(Function),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("Shift+Enter opens the record in Projeler instead of copying", async () => {
    const user = userEvent.setup();
    renderPalette();

    await user.type(screen.getByLabelText(/Ara veya secret yapıştır/i), "stripe");
    await screen.findByText("Stripe Key");
    await user.keyboard("{Shift>}{Enter}{/Shift}");

    expect(mockNavigate).toHaveBeenCalledWith("/projects?project=p1&env=dev&secret=s1");
    expect(mockCopyWithTimer).not.toHaveBeenCalled();
  });

  it("switches to add mode on a pasted key, pre-fills the form and saves encrypted with last-used defaults", async () => {
    localStorage.setItem("keywise:quick-add-defaults", JSON.stringify({ projectId: "p2", environment: "prod" }));
    const user = userEvent.setup();
    const onClose = renderPalette();

    const input = screen.getByLabelText(/Ara veya secret yapıştır/i);
    await user.click(input);
    await user.paste("sk_live_51Hxxxxxxxxxxxxxxxxxxxxx");

    expect(await screen.findByText(/Stripe olarak tanındı/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Ortam değişken adı/i)).toHaveValue("STRIPE_SECRET_KEY");
    expect(screen.getByLabelText(/^Ad$/i)).toHaveValue("Stripe Secret Key");
    expect(screen.getByLabelText(/^Proje$/i)).toHaveValue("p2");
    expect(screen.getByLabelText(/^Ortam$/i)).toHaveValue("prod");
    expect(mockSearchSecrets).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /^Kaydet$/i }));

    await waitFor(() => {
      expect(mockCreateProjectSecret).toHaveBeenCalledWith({
        projectId: "p2",
        payload: expect.objectContaining({
          name: "Stripe Secret Key",
          provider: "Stripe",
          type: "key",
          environment: "prod",
          keyName: "STRIPE_SECRET_KEY",
          encryptedValue: expect.objectContaining({ ciphertext: "c2" }),
          tags: [],
        }),
      });
    });
    // Deger sunucuya plaintext gitmez.
    expect(JSON.stringify(mockCreateProjectSecret.mock.calls[0])).not.toContain("sk_live_51H");
    // p2'nin hic anahtari yok -> ilk project key olusturulabilir.
    expect(mockGetProjectVaultKey).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: "p2", allowCreate: true }),
      expect.any(Function),
    );
    expect(mockEncryptSecretValue).toHaveBeenCalledWith("sk_live_51Hxxxxxxxxxxxxxxxxxxxxx", expect.anything());
    expect(mockShowToast).toHaveBeenCalledWith(expect.stringMatching(/STRIPE_SECRET_KEY kaydedildi/), "success");
    expect(mockRefreshProjects).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("uses the KEY=value name for unknown values and lets the user fix fields", async () => {
    const user = userEvent.setup();
    renderPalette();

    await user.click(screen.getByLabelText(/Ara veya secret yapıştır/i));
    await user.paste("MY_SERVICE_TOKEN=hunter2-hunter2-hunter2");

    expect(screen.getByLabelText(/Ortam değişken adı/i)).toHaveValue("MY_SERVICE_TOKEN");
    expect(screen.getByLabelText(/^Ad$/i)).toHaveValue("My Service Token");
    expect(screen.queryByText(/olarak tanındı/i)).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText(/^Ad$/i));
    await user.type(screen.getByLabelText(/^Ad$/i), "Servis Tokenı");
    await user.click(screen.getByRole("button", { name: /^Kaydet$/i }));

    await waitFor(() => {
      expect(mockCreateProjectSecret).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: "p1",
          payload: expect.objectContaining({ name: "Servis Tokenı", keyName: "MY_SERVICE_TOKEN", environment: "dev" }),
        }),
      );
    });
    expect(mockEncryptSecretValue).toHaveBeenCalledWith("hunter2-hunter2-hunter2", expect.anything());
  });

  it("asks for the login password inline when the vault is locked", async () => {
    mockGetProjectVaultKey.mockImplementationOnce(async (_params, prompt) => {
      const password = await (prompt as () => Promise<string | null>)();
      if (password !== "Sifre-1!") throw new Error("Vault kilidi acilmadi.");
      return { type: "secret" };
    });
    const user = userEvent.setup();
    renderPalette();

    await user.type(screen.getByLabelText(/Ara veya secret yapıştır/i), "stripe");
    await screen.findByText("Stripe Key");
    await user.keyboard("{Enter}");

    const unlock = await screen.findByLabelText(/Vault kilitli — giriş şifreniz/i);
    await user.type(unlock, "Sifre-1!");
    await user.click(screen.getByRole("button", { name: /^Aç$/i }));

    await waitFor(() => {
      expect(mockCopyWithTimer).toHaveBeenCalled();
    });
  });
});

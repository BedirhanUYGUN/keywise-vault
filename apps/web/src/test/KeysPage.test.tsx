import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { KeysPage } from "@features/keys/KeysPage";

const mockSearchSecrets = vi.fn();
const mockRevealSecretValue = vi.fn();
const mockTrackCopyEvent = vi.fn();
const mockGetProjectVaultKey = vi.fn();
const mockDecryptSecretValue = vi.fn();
const mockCopyWithTimer = vi.fn();

vi.mock("@core/api/client", () => ({
  searchSecrets: (...args: unknown[]) => mockSearchSecrets(...args),
  revealSecretValue: (...args: unknown[]) => mockRevealSecretValue(...args),
  trackCopyEvent: (...args: unknown[]) => mockTrackCopyEvent(...args),
}));
vi.mock("@core/crypto/vaultSession", () => ({
  getProjectVaultKey: (...args: unknown[]) => mockGetProjectVaultKey(...args),
}));
vi.mock("@core/crypto/vaultCrypto", () => ({
  decryptSecretValue: (...args: unknown[]) => mockDecryptSecretValue(...args),
}));
vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1", email: "u1@test.com", name: "U", role: "admin", assignments: [], preferences: {} } }),
}));
vi.mock("@core/projects/ProjectDataContext", () => ({
  useProjectData: () => ({
    projects: [
      { id: "tbr", name: "TBR", tags: [], keyCount: 2, prodAccess: true },
      { id: "hub", name: "Acmehub", tags: [], keyCount: 1, prodAccess: true },
    ],
  }),
}));
vi.mock("@core/ui/AppUiContext", () => ({
  useAppUi: () => ({ copyWithTimer: (...args: unknown[]) => mockCopyWithTimer(...args), showToast: vi.fn() }),
}));

const secrets = [
  { id: "s1", projectId: "tbr", name: "Stripe Key", provider: "Stripe", type: "key", environment: "dev", keyName: "STRIPE_SECRET_KEY", version: 1, valueMasked: "••", encryptionMode: "client", updatedAt: "2026-09-01T10:00:00Z", tags: [], notes: "" },
  { id: "s2", projectId: "hub", name: "Resend Key", provider: "Resend", type: "key", environment: "prod", keyName: "RESEND_API_KEY", version: 1, valueMasked: "••", encryptionMode: "client", updatedAt: "2026-08-30T10:00:00Z", tags: [], notes: "" },
];

describe("KeysPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchSecrets.mockResolvedValue({ items: secrets, total: 2, limit: 50, offset: 0, hasMore: false });
    mockRevealSecretValue.mockResolvedValue({
      secretId: "s1", projectId: "tbr", keyName: "STRIPE_SECRET_KEY", encryptionMode: "client",
      encryptedValue: { scheme: "zkn-v1", algorithm: "AES-256-GCM", nonce: "n", ciphertext: "c" },
    });
    mockGetProjectVaultKey.mockResolvedValue({ type: "secret" });
    mockDecryptSecretValue.mockResolvedValue("sk_live_plain");
    mockCopyWithTimer.mockResolvedValue(undefined);
    mockTrackCopyEvent.mockResolvedValue({ ok: true });
  });

  it("lists all keys across projects with project names, newest first from the API", async () => {
    render(<MemoryRouter><KeysPage /></MemoryRouter>);

    expect(await screen.findByText("Stripe Key")).toBeInTheDocument();
    expect(screen.getByText("Resend Key")).toBeInTheDocument();
    // Proje adi hem filtre secenegi hem tablo hucresi olarak gorunur.
    expect(screen.getAllByText("TBR").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Acmehub").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("2 kayıt")).toBeInTheDocument();
    expect(mockSearchSecrets).toHaveBeenCalledWith(
      expect.objectContaining({ query: "", project: undefined, environment: undefined, limit: 50, offset: 0 }),
    );
  });

  it("filters by project and environment through the API", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><KeysPage /></MemoryRouter>);
    await screen.findByText("Stripe Key");

    await user.selectOptions(screen.getByLabelText(/Proje filtresi/i), "hub");
    await waitFor(() => {
      expect(mockSearchSecrets).toHaveBeenLastCalledWith(expect.objectContaining({ project: "hub" }));
    });
    await user.selectOptions(screen.getByLabelText(/Ortam filtresi/i), "prod");
    await waitFor(() => {
      expect(mockSearchSecrets).toHaveBeenLastCalledWith(expect.objectContaining({ project: "hub", environment: "prod" }));
    });
  });

  it("clicking a row decrypts and copies the value", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><KeysPage /></MemoryRouter>);

    await user.click(await screen.findByText("Stripe Key"));

    await waitFor(() => {
      expect(mockCopyWithTimer).toHaveBeenCalledWith(
        expect.objectContaining({ value: "sk_live_plain", onCopied: expect.any(Function) }),
      );
    });
    // Audit izi kopyalama basarisindan sonra tetiklenir (copyWithTimer icinde).
    await mockCopyWithTimer.mock.calls[0][0].onCopied();
    expect(mockTrackCopyEvent).toHaveBeenCalledWith({ projectId: "tbr", secretId: "s1" });
  });

  it("shows the unlock prompt when the vault is locked and retries after the password", async () => {
    mockGetProjectVaultKey.mockImplementationOnce(async (_params, prompt) => {
      const password = await (prompt as () => Promise<string | null>)();
      if (!password) throw new Error("Vault kilidi acilmadi.");
      return { type: "secret" };
    });
    const user = userEvent.setup();
    render(<MemoryRouter><KeysPage /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: /STRIPE_SECRET_KEY kopyala/i }));
    await user.type(await screen.findByLabelText(/Giriş şifreniz/i), "Sifre-1!");
    await user.click(screen.getByRole("button", { name: /Kilidi Aç/i }));

    await waitFor(() => expect(mockCopyWithTimer).toHaveBeenCalled());
  });

  it("shows an empty state that points to Ctrl+K", async () => {
    mockSearchSecrets.mockResolvedValue({ items: [], total: 0, limit: 50, offset: 0, hasMore: false });
    render(<MemoryRouter><KeysPage /></MemoryRouter>);
    expect(await screen.findByText(/Henüz anahtar yok/i)).toBeInTheDocument();
  });
});

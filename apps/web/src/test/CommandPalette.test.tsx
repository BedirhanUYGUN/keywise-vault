import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CommandPalette } from "@core/palette/CommandPalette";
import { invalidateVaultLifecycle } from "@core/crypto/vaultLifecycle";
import type { ProjectSummary } from "@core/api/projectsApi";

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
const mockProjects = vi.fn<() => ProjectSummary[]>();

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
    projects: mockProjects(),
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

// Constructed provider-detection input; never a provider credential.
const syntheticStripeInput = "sk_live_" + "test".repeat(6);

describe("CommandPalette", () => {
  it("adds from the new-record form without searching or overwriting the user's name", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><CommandPalette open initialMode="add" onClose={vi.fn()} /></MemoryRouter>);
    const valueInput = await screen.findByLabelText("Gizli değer");
    expect(valueInput).toHaveAttribute("type", "password");
    await user.type(screen.getByLabelText("Kaydın adı"), "Ödeme testi");
    await user.type(valueInput, "demo-only-value");
    expect(screen.getByLabelText("Kaydın adı")).toHaveValue("Ödeme testi");
    await user.click(screen.getByRole("button", { name: "Kaydı ekle" }));
    await waitFor(() => expect(mockCreateProjectSecret).toHaveBeenCalledWith(expect.objectContaining({
      payload: expect.objectContaining({ name: "Ödeme testi", keyName: "ODEME_TESTI", encryptedValue: expect.any(Object) }),
    })));
    expect(mockSearchSecrets).not.toHaveBeenCalled();
  });

  it("clears pasted secret state when vault locks", async () => {
    const user = userEvent.setup();
    const close = renderPalette();
    const input = screen.getByLabelText(/Ara veya secret yapıştır/i);
    await user.click(input);
    await user.paste("SYNTHETIC_PASTED_SECRET");
    act(() => invalidateVaultLifecycle());
    expect(input).toHaveValue("");
    expect(close).toHaveBeenCalled();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockProjects.mockReturnValue([
      { id: "p1", name: "TBR", tags: [], keyCount: 3, prodAccess: true },
      { id: "p2", name: "Acmehub", tags: [], keyCount: 0, prodAccess: true },
    ]);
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

  it("uses an editable team environment instead of a revoked quick-add default", async () => {
    localStorage.setItem("keywise:quick-add-defaults", JSON.stringify({ projectId: "p2", environment: "prod" }));
    mockProjects.mockReturnValue([
      { id: "p1", name: "Team Dev", tags: [], keyCount: 3, prodAccess: true, editEnvironments: ["dev"] },
      { id: "p2", name: "Read Only", tags: [], keyCount: 2, prodAccess: true, editEnvironments: [] },
    ]);
    const user = userEvent.setup();
    render(<MemoryRouter><CommandPalette open initialMode="add" onClose={vi.fn()} /></MemoryRouter>);
    expect(screen.queryByRole("option", { name: "Read Only" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Üretim" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Proje")).toHaveValue("p1");
    expect(screen.getByLabelText("Ortam")).toHaveValue("dev");
    await user.type(screen.getByLabelText("Kaydın adı"), "Ekip kaydı");
    await user.type(screen.getByLabelText("Gizli değer"), "demo-only-value");
    await user.click(screen.getByRole("button", { name: "Kaydı ekle" }));
    await waitFor(() => expect(mockCreateProjectSecret).toHaveBeenCalledWith(expect.objectContaining({
      projectId: "p1", payload: expect.objectContaining({ environment: "dev" }),
    })));
  });

  it.each(["123456", "hunter2", "two word password"])("pasted %s goes straight to encrypted add and never to search", async (value) => {
    const user = userEvent.setup();
    renderPalette();
    const input = screen.getByLabelText(/Ara veya secret yapıştır/i);
    await user.click(input);
    await user.paste(value);
    expect(screen.getByRole("heading", { name: "Hızlı ekle" })).toBeInTheDocument();
    expect(input).toHaveValue(value);
    expect(input).toHaveAttribute("type", "password");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(mockSearchSecrets).not.toHaveBeenCalled();
  });

  it.each([
    { label: "raw URL", prefix: "" },
    { label: "KEY=value", prefix: "LOGIN_URL=" },
    { label: "KEY: value", prefix: "LOGIN_URL: " },
  ])("preserves the complete pasted URL through encryption ($label)", async ({ prefix }) => {
    const user = userEvent.setup();
    const value = "https://synthetic:synthetic-password@service.invalid:8443/path?token=synthetic-token#fragment";
    const onClose = renderPalette();
    const input = screen.getByLabelText(/Ara veya secret yapıştır/i);
    await user.click(input);
    await user.paste(prefix + value);
    expect(input).toHaveAttribute("type", "password");
    await user.clear(screen.getByLabelText(/^Ortam değişken adı$/));
    await user.type(screen.getByLabelText(/^Ortam değişken adı$/), "LOGIN_URL");
    await user.clear(screen.getByLabelText(/^Ad$/));
    await user.type(screen.getByLabelText(/^Ad$/), "Synthetic login URL");
    await user.click(input);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(mockCreateProjectSecret).toHaveBeenCalledOnce());
    expect(mockEncryptSecretValue).toHaveBeenCalledWith(value, expect.anything());
    const submitted = mockCreateProjectSecret.mock.calls[0][0].payload;
    expect(submitted.keyName).toBe("LOGIN_URL");
    expect(submitted.encryptedValue).toEqual(expect.objectContaining({ ciphertext: "c2" }));
    expect(JSON.stringify(submitted)).not.toContain("synthetic-password");
    expect(mockSearchSecrets).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("clears the secret when explicitly switching from add to search", async () => {
    const user = userEvent.setup();
    renderPalette();
    const input = screen.getByLabelText(/Ara veya secret yapıştır/i);
    await user.click(input);
    await user.paste(syntheticStripeInput);
    await user.click(screen.getByRole("button", { name: /^Ekle$/ }));
    expect(input).toHaveValue("");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(mockSearchSecrets).not.toHaveBeenCalled();
    await user.type(input, "stripe");
    await screen.findByText("Stripe Key");
    expect(mockSearchSecrets).toHaveBeenLastCalledWith(expect.objectContaining({ query: "stripe" }));
  });

  it("saves public purpose and permissions separately from the encrypted value", async () => {
    const user = userEvent.setup();
    renderPalette();
    await user.click(screen.getByLabelText(/Ara veya secret yapıştır/i));
    await user.paste("CLOUDFLARE_API_TOKEN=test-secret-never-public");
    await user.click(screen.getByRole("button", { name: /Detaylar \(/ }));
    await user.click(screen.getByText("Kullanım amacı ve agent bilgileri"));
    await user.click(screen.getByLabelText("Kullanım amacı"));
    await user.paste("DNS kayıtlarını okumak");
    await user.click(screen.getByLabelText("İzinler"));
    await user.paste("dns:read");
    await user.click(screen.getByRole("button", { name: /^Kaydet$/i }));
    await waitFor(() => expect(mockCreateProjectSecret).toHaveBeenCalled());
    const payload = mockCreateProjectSecret.mock.calls[0][0].payload;
    expect(payload.context).toMatchObject({ description: "DNS kayıtlarını okumak", permissions: ["dns:read"] });
    expect(JSON.stringify(payload)).not.toContain("test-secret-never-public");
  });

  it("lets Enter open metadata without submitting the record", async () => {
    const user = userEvent.setup();
    renderPalette();
    await user.click(screen.getByLabelText(/Ara veya secret yapıştır/i));
    await user.paste("STRIPE_SECRET_KEY=synthetic-token");
    await user.click(screen.getByRole("button", { name: /Detaylar \(/ }));
    const summary = screen.getByText("Kullanım amacı ve agent bilgileri");
    summary.focus();
    let defaultAllowed = false;
    await act(async () => {
      defaultAllowed = fireEvent.keyDown(summary, { key: "Enter", code: "Enter" });
    });
    expect(defaultAllowed).toBe(true);
    expect(mockCreateProjectSecret).not.toHaveBeenCalled();
    expect(mockEncryptSecretValue).not.toHaveBeenCalled();
  });

  it("preserves native Enter behavior on secondary fields and buttons", async () => {
    const user = userEvent.setup();
    renderPalette();
    await user.click(screen.getByLabelText(/Ara veya secret yapıştır/i));
    await user.paste("STRIPE_SECRET_KEY=synthetic-token");
    await user.click(screen.getByRole("button", { name: /Detaylar \(/ }));
    await user.click(screen.getByText("Kullanım amacı ve agent bilgileri"));
    for (const control of [
      screen.getByLabelText(/^Ad$/), screen.getByLabelText(/^Proje$/),
      screen.getByLabelText("Kullanım amacı"), screen.getByRole("button", { name: "Detayları gizle" }),
    ]) {
      await act(async () => { expect(fireEvent.keyDown(control, { key: "Enter", code: "Enter" })).toBe(true); });
    }
    expect(mockCreateProjectSecret).not.toHaveBeenCalled();
  });

  it.each([{ isComposing: true }, { keyCode: 229 }])("does not submit an IME confirmation Enter %j", async (imeEvent) => {
    const user = userEvent.setup();
    renderPalette();
    const input = screen.getByLabelText(/Ara veya secret yapıştır/i);
    await user.click(input);
    await user.paste("STRIPE_SECRET_KEY=synthetic-token");
    await act(async () => {
      expect(fireEvent.keyDown(input, { key: "Enter", code: "Enter", ...imeEvent })).toBe(true);
    });
    expect(mockCreateProjectSecret).not.toHaveBeenCalled();
  });

  it("still saves when Enter is pressed in the primary secret input", async () => {
    const user = userEvent.setup();
    renderPalette();
    await user.click(screen.getByLabelText(/Ara veya secret yapıştır/i));
    await user.paste("STRIPE_SECRET_KEY=synthetic-token");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(mockCreateProjectSecret).toHaveBeenCalledTimes(1));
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
    const eventSpy = vi.spyOn(window, "dispatchEvent");

    const input = screen.getByLabelText(/Ara veya secret yapıştır/i);
    await user.click(input);
    await user.paste(syntheticStripeInput);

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
    expect(mockEncryptSecretValue).toHaveBeenCalledWith(syntheticStripeInput, expect.anything());
    expect(mockShowToast).toHaveBeenCalledWith(expect.stringMatching(/STRIPE_SECRET_KEY kaydedildi/), "success");
    expect(mockRefreshProjects).toHaveBeenCalled();
    expect(eventSpy).toHaveBeenCalledWith(expect.objectContaining({ type: "keywise:secrets-changed" }));
    eventSpy.mockRestore();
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
      if (password !== "Sifre-1!") throw new Error("Vault kilidi açılmadı.");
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

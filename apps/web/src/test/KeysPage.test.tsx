import { act, render, screen, waitFor } from "@testing-library/react";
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
const mockUpdateProjectSecret = vi.fn();
const mockShowToast = vi.fn();

// vi.mock hoist edildigi icin sinif da hoisted blokta tanimlanmali.
const { MockApiError } = vi.hoisted(() => {
  class MockApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return { MockApiError };
});

vi.mock("@core/api/client", () => ({
  ApiError: MockApiError,
  searchSecrets: (...args: unknown[]) => mockSearchSecrets(...args),
  revealSecretValue: (...args: unknown[]) => mockRevealSecretValue(...args),
  trackCopyEvent: (...args: unknown[]) => mockTrackCopyEvent(...args),
  updateProjectSecret: (...args: unknown[]) => mockUpdateProjectSecret(...args),
}));
vi.mock("@core/crypto/vaultSession", () => ({
  getProjectVaultKey: (...args: unknown[]) => mockGetProjectVaultKey(...args),
}));
vi.mock("@core/crypto/vaultCrypto", () => ({
  decryptSecretValue: (...args: unknown[]) => mockDecryptSecretValue(...args),
}));
// Sabit kimlik: her render'da yeni nesne donmek arama effect'ini yeniden
// tetikler ve hata mesajini siler (gercek AuthContext degeri memoize eder).
const authValue = {
  user: { id: "u1", email: "u1@test.com", name: "U", role: "admin", assignments: [], preferences: {} },
};
vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => authValue,
}));
const projectDataValue = {
  projects: [
    { id: "tbr", name: "TBR", tags: [], keyCount: 2, prodAccess: true },
    { id: "hub", name: "Acmehub", tags: [], keyCount: 1, prodAccess: true },
  ],
};
vi.mock("@core/projects/ProjectDataContext", () => ({
  useProjectData: () => projectDataValue,
}));
vi.mock("@core/ui/AppUiContext", () => ({
  useAppUi: () => ({
    copyWithTimer: (...args: unknown[]) => mockCopyWithTimer(...args),
    showToast: (...args: unknown[]) => mockShowToast(...args),
  }),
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
    mockUpdateProjectSecret.mockResolvedValue({});
  });

  it("aynı sağlayıcının anahtarlarını kullanım amacı ve izinleriyle ayırt ettirir", async () => {
    mockSearchSecrets.mockResolvedValue({ items: [{ ...secrets[0], provider: "Cloudflare", context: {
      description: "DNS kayıtlarını yalnız okur", permissions: ["dns:read"], resource: "example.com",
    } }], total: 1, limit: 50, offset: 0, hasMore: false });
    render(<MemoryRouter><KeysPage /></MemoryRouter>);
    expect(await screen.findByText("DNS kayıtlarını yalnız okur")).toBeInTheDocument();
    expect(screen.getByText("dns:read")).toBeInTheDocument();
    expect(screen.getByText("example.com")).toBeInTheDocument();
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

  it("reloads the home list when quick add announces a saved key", async () => {
    render(<MemoryRouter><KeysPage /></MemoryRouter>);
    await screen.findByText("Stripe Key");
    mockSearchSecrets.mockResolvedValue({ items: [...secrets, { ...secrets[0], id: "s3", name: "Yeni Cloudflare", keyName: "CF_NEW" }], total: 3, limit: 50, offset: 0, hasMore: false });
    act(() => { window.dispatchEvent(new Event("keywise:secrets-changed")); });
    expect(await screen.findByText("Yeni Cloudflare")).toBeInTheDocument();
    expect(screen.getByText("3 kayıt")).toBeInTheDocument();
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

  it("the copy button decrypts and copies the value", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><KeysPage /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: "STRIPE_SECRET_KEY kopyala" }));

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
      if (!password) throw new Error("Vault kilidi açılmadı.");
      return { type: "secret" };
    });
    const user = userEvent.setup();
    render(<MemoryRouter><KeysPage /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: /STRIPE_SECRET_KEY kopyala/i }));
    await user.type(await screen.findByLabelText(/Giriş şifreniz/i), "Sifre-1!");
    await user.click(screen.getByRole("button", { name: /Kilidi Aç/i }));

    await waitFor(() => expect(mockCopyWithTimer).toHaveBeenCalled());
  });

  it("shows an empty state with a visible way to add the first key", async () => {
    mockSearchSecrets.mockResolvedValue({ items: [], total: 0, limit: 50, offset: 0, hasMore: false });
    render(<MemoryRouter><KeysPage /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "İlk anahtarını ekle" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Yeni kayıt" })).toHaveLength(2);
  });

  it("opens record details through a link without revealing or copying the value", async () => {
    render(<MemoryRouter><KeysPage /></MemoryRouter>);
    const link = await screen.findByRole("link", { name: "Stripe Key kaydını aç" });
    expect(link).toHaveAttribute("href", "/projects?project=tbr&env=dev&secret=s1");
    expect(mockRevealSecretValue).not.toHaveBeenCalled();
    expect(mockCopyWithTimer).not.toHaveBeenCalled();
  });

  it("opens new record directly in masked add mode", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><KeysPage /></MemoryRouter>);
    await screen.findByText("Stripe Key");
    await user.click(screen.getByRole("button", { name: "Yeni kayıt" }));
    expect(await screen.findByLabelText("Gizli değer")).toHaveAttribute("type", "password");
    expect(screen.getByLabelText("Kaydın adı")).toBeInTheDocument();
  });

  it("clears a search with no results and reloads the unfiltered list", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><KeysPage /></MemoryRouter>);
    await screen.findByText("Stripe Key");
    mockSearchSecrets.mockResolvedValueOnce({ items: [], total: 0, limit: 50, offset: 0, hasMore: false });
    await user.type(screen.getByRole("searchbox", { name: "Anahtar ara" }), "bulunamayan");
    await user.click(await screen.findByRole("button", { name: "Aramayı ve filtreleri temizle" }));
    await waitFor(() => expect(mockSearchSecrets).toHaveBeenLastCalledWith(expect.objectContaining({
      query: "", project: undefined, environment: undefined,
    })));
    expect(screen.getByRole("searchbox", { name: "Anahtar ara" })).toHaveValue("");
  });

  it("directs multi-field records to their fields instead of copying an encoded payload", async () => {
    mockSearchSecrets.mockResolvedValue({ items: [{ ...secrets[0], type: "database", keyName: "DATABASE_URL" }], total: 1, limit: 50, offset: 0, hasMore: false });
    render(<MemoryRouter><KeysPage /></MemoryRouter>);
    expect(await screen.findByRole("link", { name: "DATABASE_URL alanlarını gör" }))
      .toHaveAttribute("href", "/projects?project=tbr&env=dev&secret=s1");
    expect(screen.queryByRole("button", { name: "DATABASE_URL kopyala" })).not.toBeInTheDocument();
    expect(mockRevealSecretValue).not.toHaveBeenCalled();
  });
  describe("ad ve sağlayıcı normalizasyonu", () => {
    const messySecrets = [
      { id: "m1", projectId: "tbr", name: "", provider: "openai", type: "key", environment: "dev", keyName: "personel ac token", version: 1, valueMasked: "••", encryptionMode: "client", updatedAt: "2026-09-01T10:00:00Z", tags: [], notes: "" },
      { id: "m2", projectId: "hub", name: "Resend Key", provider: "Resend", type: "key", environment: "prod", keyName: "RESEND_API_KEY", version: 1, valueMasked: "••", encryptionMode: "client", updatedAt: "2026-08-30T10:00:00Z", tags: [], notes: "" },
    ];

    beforeEach(() => {
      mockSearchSecrets.mockResolvedValue({ items: messySecrets, total: 2, limit: 50, offset: 0, hasMore: false });
    });

    it("standart dışı kaydı rozetle işaretler, uyanı işaretlemez", async () => {
      render(<MemoryRouter><KeysPage /></MemoryRouter>);

      expect(await screen.findAllByText(/ad standart dışı/i)).toHaveLength(1);
      expect(screen.getByRole("button", { name: /personel ac token adını düzelt/i })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /RESEND_API_KEY adını düzelt/i })).not.toBeInTheDocument();
    });

    it("Düzelt yalnızca metadata'yı standarda çeker", async () => {
      const user = userEvent.setup();
      render(<MemoryRouter><KeysPage /></MemoryRouter>);

      await user.click(await screen.findByRole("button", { name: /personel ac token adını düzelt/i }));

      await waitFor(() =>
        expect(mockUpdateProjectSecret).toHaveBeenCalledWith({
          secretId: "m1",
          payload: { name: "Personel Ac Token", provider: "OpenAI", keyName: "PERSONEL_AC_TOKEN" },
        }),
      );
      expect(mockShowToast).toHaveBeenCalledWith("PERSONEL_AC_TOKEN olarak düzeltildi", "success");
    });

    it("aynı ad zaten varsa 409'u kullanıcı diline çevirir", async () => {
      mockUpdateProjectSecret.mockRejectedValueOnce(new MockApiError("conflict", 409));
      const user = userEvent.setup();
      render(<MemoryRouter><KeysPage /></MemoryRouter>);

      await user.click(await screen.findByRole("button", { name: /personel ac token adını düzelt/i }));

      expect(await screen.findByText(/aynı adla bir anahtar zaten var/i)).toBeInTheDocument();
    });

    it("Hepsini düzelt düğmesi standart dışı kayıt sayısını gösterir ve toplu düzeltir", async () => {
      const user = userEvent.setup();
      render(<MemoryRouter><KeysPage /></MemoryRouter>);

      await user.click(await screen.findByRole("button", { name: /1 kaydın adını düzelt/i }));

      await waitFor(() => expect(mockUpdateProjectSecret).toHaveBeenCalledTimes(1));
      expect(mockShowToast).toHaveBeenCalledWith("1 kayıt standarda çekildi", "success");
    });
  });
});

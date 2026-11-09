import { act, render, screen, waitFor } from "@testing-library/react";
import { invalidateVaultLifecycle } from "@core/crypto/vaultLifecycle";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { getSecretReadErrorMessage, ProjectsPage } from "@features/projects/ProjectsPage";
import type { Secret } from "@core/types";
import type { ProjectSummary } from "@core/api/client";

// --- Mock data ---
const mockProjectList: ProjectSummary[] = [
  { id: "p1", name: "Apollo API", tags: ["api"], keyCount: 3, prodAccess: true },
];

const mockSecrets: Secret[] = [
  {
    id: "s1",
    projectId: "p1",
    name: "Stripe Key",
    provider: "Stripe",
    type: "key",
    environment: "dev",
    keyName: "STRIPE_KEY",
    version: 1,
    valueMasked: "********",
    encryptionMode: "client",
    updatedAt: "2025-06-01T12:00:00Z",
    tags: ["payment"],
    notes: "Test key",
    updatedByName: "Admin",
    lastCopiedAt: null,
  },
  {
    id: "s2",
    projectId: "p1",
    name: "DB URL",
    provider: "AWS",
    type: "endpoint",
    environment: "dev",
    keyName: "DATABASE_URL",
    version: 2,
    valueMasked: "********",
    encryptionMode: "client",
    updatedAt: "2025-06-02T12:00:00Z",
    tags: ["infra"],
    notes: "",
    updatedByName: null,
    lastCopiedAt: "2025-06-03T10:00:00Z",
  },
];

// --- Mock'lar ---
const mockFetchProjects = vi.fn();
const mockFetchProjectSecrets = vi.fn();
const mockCreateProject = vi.fn();
const mockUpdateProject = vi.fn();
const mockSearchSecrets = vi.fn();
const mockCreateProjectSecret = vi.fn();
const mockDeleteProjectSecret = vi.fn();
const mockFetchSecretVersions = vi.fn();
const mockUpdateProjectSecret = vi.fn();
const mockRevealSecretValue = vi.fn();
const mockRestoreSecretVersion = vi.fn();
const mockTrackCopyEvent = vi.fn();
const mockShowToast = vi.fn();
const mockCopyWithTimer = vi.fn();
const mockRefreshProjects = vi.fn();
const mockRefreshUser = vi.fn();
let mockAssignments = [{ projectId: "p1", prodAccess: true, role: "admin" }];
const mockGetProjectVaultKey = vi.fn();
const mockDecryptSecretValue = vi.fn();
const mockEncryptSecretValue = vi.fn();
let mockProjectData = {
  projects: mockProjectList,
  loading: false,
  error: "",
  refreshProjects: mockRefreshProjects,
};

vi.mock("@core/api/client", () => ({
  fetchProjects: (...args: unknown[]) => mockFetchProjects(...args),
  createProject: (...args: unknown[]) => mockCreateProject(...args),
  updateProject: (...args: unknown[]) => mockUpdateProject(...args),
  searchSecrets: (...args: unknown[]) => mockSearchSecrets(...args),
  fetchProjectSecrets: (...args: unknown[]) => mockFetchProjectSecrets(...args),
  createProjectSecret: (...args: unknown[]) => mockCreateProjectSecret(...args),
  deleteProjectSecret: (...args: unknown[]) => mockDeleteProjectSecret(...args),
  fetchSecretVersions: (...args: unknown[]) => mockFetchSecretVersions(...args),
  updateProjectSecret: (...args: unknown[]) => mockUpdateProjectSecret(...args),
  revealSecretValue: (...args: unknown[]) => mockRevealSecretValue(...args),
  restoreSecretVersion: (...args: unknown[]) => mockRestoreSecretVersion(...args),
  trackCopyEvent: (...args: unknown[]) => mockTrackCopyEvent(...args),
}));

vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: "u1",
      email: "admin@test.com",
      name: "Admin",
      isOwner: true,
      assignments: mockAssignments,
      preferences: {},
    },
    loading: false,
    refreshUser: mockRefreshUser,
  }),
}));

vi.mock("@core/projects/ProjectDataContext", () => ({
  useProjectData: () => mockProjectData,
}));

vi.mock("@core/crypto/vaultSession", () => ({
  getProjectVaultKey: (...args: unknown[]) => mockGetProjectVaultKey(...args),
}));

vi.mock("@core/crypto/vaultCrypto", () => ({
  decryptSecretValue: (...args: unknown[]) => mockDecryptSecretValue(...args),
  encryptSecretValue: (...args: unknown[]) => mockEncryptSecretValue(...args),
}));

vi.mock("@core/ui/AppUiContext", () => ({
  useAppUi: () => ({
    showToast: mockShowToast,
    copyWithTimer: mockCopyWithTimer,
    confirm: () => Promise.resolve(true),
    dismissConfirm: () => {},
    confirmDialog: null,
  }),
}));

vi.mock("@core/ui/ExportModal", () => ({
  ExportModal: () => null,
}));

vi.mock("@core/ui/LiveDashboard", () => ({
  LiveDashboard: () => null,
}));

function renderPage(initialEntries: string[] = ["/projects?project=p1"]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <ProjectsPage />
    </MemoryRouter>,
  );
}

it("clears and closes an unfinished secret form when vault locks", async () => {
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole("button", { name: "Yeni kayıt" }));
  await user.type(screen.getByPlaceholderText("Gizli anahtar değeri"), "SYNTHETIC_UNSAVED_SECRET");
  act(() => invalidateVaultLifecycle());
  expect(screen.queryByPlaceholderText("Gizli anahtar değeri")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Yeni kayıt" }));
  expect(screen.getByPlaceholderText("Gizli anahtar değeri")).toHaveValue("");
});

beforeEach(() => {
  vi.clearAllMocks();
  mockAssignments = [{ projectId: "p1", prodAccess: true, role: "admin" }];
  mockRefreshUser.mockResolvedValue(undefined);
  mockProjectData = { projects: mockProjectList, loading: false, error: "", refreshProjects: mockRefreshProjects };
  mockFetchProjects.mockResolvedValue(mockProjectList);
  mockRefreshProjects.mockResolvedValue(undefined);
  mockUpdateProject.mockResolvedValue({ id: "p1", slug: "p1" });
  mockSearchSecrets.mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0, hasMore: false });
  mockCreateProject.mockResolvedValue({
    id: "uuid-p2",
    slug: "personal-api",
    name: "Personal API",
    description: "",
    tags: [],
    members: [],
  });
  mockFetchProjectSecrets.mockResolvedValue({
    items: mockSecrets,
    total: 2,
    limit: 20,
    offset: 0,
    hasMore: false,
  });
  mockFetchSecretVersions.mockResolvedValue([]);
  mockGetProjectVaultKey.mockResolvedValue(null);
  mockDecryptSecretValue.mockResolvedValue("sk_live_plain");
  mockEncryptSecretValue.mockResolvedValue({
    scheme: "zkn-v1",
    algorithm: "AES-256-GCM",
    nonce: "nonce",
    ciphertext: "ciphertext",
  });
  mockRevealSecretValue.mockResolvedValue({
    secretId: "s1",
    projectId: "p1",
    keyName: "STRIPE_SECRET_KEY",
    encryptionMode: "client",
    encryptedValue: {
      scheme: "zkn-v1",
      algorithm: "AES-256-GCM",
      nonce: "nonce",
      ciphertext: "ciphertext",
    },
  });
  mockCopyWithTimer.mockResolvedValue(undefined);
  mockTrackCopyEvent.mockResolvedValue({ ok: true });
  localStorage.clear();
});

describe("ProjectsPage", () => {
  it("proje bilgilerini kartı açmadan düzenler ve listeyi yeniler", async () => {
    const user = userEvent.setup();
    mockProjectData.projects = [{ ...mockProjectList[0], managementId: "uuid-p1" }];
    renderPage(["/projects"]);
    await user.click(screen.getByRole("button", { name: "Apollo API projesini düzenle" }));
    await user.clear(screen.getByLabelText("Proje adı"));
    await user.type(screen.getByLabelText("Proje adı"), "Apollo yeni");
    await user.click(screen.getByRole("button", { name: "Değişiklikleri kaydet" }));
    await waitFor(() => expect(mockUpdateProject).toHaveBeenCalledWith(expect.objectContaining({ projectId: "uuid-p1", name: "Apollo yeni" })));
    expect(mockRefreshProjects).toHaveBeenCalled();
    expect(mockFetchProjectSecrets).not.toHaveBeenCalled();
  });

  it("kayıt adına tek tıklama detay açar, değer kendiliğinden okunmaz", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Stripe Key kaydını aç" }));
    expect(await screen.findByText("Anahtar Detayları")).toBeInTheDocument();
    expect(mockRevealSecretValue).not.toHaveBeenCalled();
  });

  it("proje düzenleme reddedilirse formu ve hata mesajını korur", async () => {
    const user = userEvent.setup();
    mockProjectData.projects = [{ ...mockProjectList[0], managementId: "uuid-p1" }];
    mockUpdateProject.mockRejectedValueOnce(new Error("Proje güncellenemedi."));
    renderPage(["/projects"]);
    await user.click(screen.getByRole("button", { name: "Apollo API projesini düzenle" }));
    await user.click(screen.getByRole("button", { name: "Değişiklikleri kaydet" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Proje güncellenemedi.");
    expect(screen.getByLabelText("Proje adı")).toHaveValue("Apollo API");
    expect(mockRefreshProjects).not.toHaveBeenCalled();
  });
  it("derin bağlantı seçilen kaydın detayını maskeli açar", async () => {
    renderPage(["/projects?project=p1&env=dev&secret=s1"]);
    expect(await screen.findByText("Anahtar Detayları")).toBeInTheDocument();
    expect(mockFetchSecretVersions).toHaveBeenCalledWith("s1");
    expect(mockRevealSecretValue).not.toHaveBeenCalled();
    expect(mockCopyWithTimer).not.toHaveBeenCalled();
  });

  it("proje adı ve ortam tab'lari gorunur", async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByText("Apollo API")).toBeInTheDocument();
    });
    // Environment tabs render as role="tab" (TabsTrigger component)
    expect(screen.getByRole("button", { name: /^Yerel/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Geliştirme/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Üretim/ })).toBeInTheDocument();
  });

  it("secret listesi gosterilir", async () => {
    renderPage();

    await waitFor(() => {
      // Stripe Key appears in the list
      expect(screen.getAllByText("Stripe Key").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("DB URL")).toBeInTheDocument();
    });
  });

  it("sayfa degisiminde limit ve offset ile secret listesini yeniler", async () => {
    const user = userEvent.setup();
    mockFetchProjectSecrets.mockResolvedValueOnce({
      items: mockSecrets,
      total: 25,
      limit: 20,
      offset: 0,
      hasMore: true,
    });

    renderPage();

    await waitFor(() => {
      expect(mockFetchProjectSecrets).toHaveBeenLastCalledWith(
        expect.objectContaining({ projectId: "p1", limit: 20, offset: 0 }),
      );
    });

    await user.click(screen.getByRole("button", { name: /sonraki/i }));

    await waitFor(() => {
      expect(mockFetchProjectSecrets).toHaveBeenLastCalledWith(
        expect.objectContaining({ projectId: "p1", limit: 20, offset: 20 }),
      );
    });
  });

  it("secret satırına Enter tusuyla detay modalı açılır", async () => {
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getAllByText("Stripe Key").length).toBeGreaterThanOrEqual(1));

    // Secret rows have role="button" and respond to keyboard Enter key to open modal
    const secretRows = screen.getAllByRole("button");
    const stripeRow = secretRows.find(
      (el) => el.getAttribute("aria-label") === "Stripe Key kaydını aç",
    );
    expect(stripeRow).toBeTruthy();
    (stripeRow as HTMLElement).focus();
    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(screen.getByText("Anahtar Detayları")).toBeInTheDocument();
    });

    // Varsayilan gorunum sade: etiket/not "Detaylar" altinda katli baslar.
    expect(screen.queryByText("Test key")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Detaylar$/ }));

    await waitFor(() => {
      expect(screen.getAllByText("payment").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("Test key")).toBeInTheDocument();
      expect(screen.getByText("Kopyalama Formatı")).toBeInTheDocument();
      expect(screen.getByText("Sürüm Geçmişi")).toBeInTheDocument();
    });
  });

  it("detay modalında değer kartından son seçilen formatla kopyalanır", async () => {
    localStorage.setItem("keywise:copy-format", "json");
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getAllByText("Stripe Key").length).toBeGreaterThanOrEqual(1));
    const stripeRow = screen
      .getAllByRole("button")
      .find((el) => el.getAttribute("aria-label") === "Stripe Key kaydını aç");
    (stripeRow as HTMLElement).focus();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(screen.getByText("Anahtar Detayları")).toBeInTheDocument());
    // "Detaylar" acilmadan kopyalanabilir.
    await user.click(screen.getByRole("button", { name: /^Kopyala$/ }));

    await waitFor(() =>
      expect(mockCopyWithTimer).toHaveBeenCalledWith(
        expect.objectContaining({
          value: JSON.stringify({ STRIPE_KEY: "sk_live_plain" }, null, 2),
        }),
      ),
    );
  });

  it("yeni anahtar olusturma formu acilir", async () => {
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText("Apollo API")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Yeni kayıt" }));

    expect(screen.getByPlaceholderText("Örn: Stripe API Key")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Örn: AWS, Stripe")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Örn: STRIPE_SECRET_KEY")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Gizli anahtar değeri")).toBeInTheDocument();
  });

  it("filtreleme secenekleri mevcut", async () => {
    renderPage();

    await waitFor(() => expect(screen.getAllByText("Stripe Key").length).toBeGreaterThanOrEqual(1));

    expect(screen.getByText("Tüm sağlayıcılar")).toBeInTheDocument();
    expect(screen.getByText("Tüm etiketler")).toBeInTheDocument();
    expect(screen.getByText("Tüm tipler")).toBeInTheDocument();
  });

  it("listeden kalem aksiyonu ile düzenleme modalı açılır", async () => {
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getAllByText("Stripe Key").length).toBeGreaterThanOrEqual(1));

    // Edit button has aria-label="${secret.name} düzenle"
    await user.click(screen.getByRole("button", { name: /stripe key düzenle/i }));

    await waitFor(() => {
      expect(screen.getByText("Anahtarı Düzenle")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Kaydet" })).toBeInTheDocument();
    });
  });

  it("atanmış proje yoksa uyari gosterir", async () => {
    mockProjectData = { projects: [], loading: false, error: "", refreshProjects: mockRefreshProjects };
    renderPage(["/projects"]);

    await waitFor(() => {
      expect(screen.getByText("İlk projenle başla")).toBeInTheDocument();
    });
  });

  it("proje seçilmemişse kart grid gösterir", async () => {
    renderPage(["/projects"]);

    await waitFor(() => {
      expect(screen.getByText("Projeler")).toBeInTheDocument();
      expect(screen.getByText("Apollo API")).toBeInTheDocument();
      expect(screen.getByText("3 kayıt")).toBeInTheDocument();
    });
  });

  it("kart grid'de tag badge'leri ve PROD badge'i gösterir", async () => {
    const multiProjects: ProjectSummary[] = [
      { id: "p1", name: "Apollo API", tags: ["api", "backend"], keyCount: 3, prodAccess: true, environmentCounts: { prod: 3 } },
      { id: "p2", name: "Web App", tags: [], keyCount: 0, prodAccess: false },
    ];
    mockProjectData = { projects: multiProjects, loading: false, error: "", refreshProjects: mockRefreshProjects };
    renderPage(["/projects"]);

    await waitFor(() => {
      expect(screen.getByText("2 proje")).toBeInTheDocument();
      expect(screen.getByText("Apollo API")).toBeInTheDocument();
      expect(screen.getByText("Web App")).toBeInTheDocument();
    });

    // Tag badges
    expect(screen.getByText("api")).toBeInTheDocument();
    expect(screen.getByText("backend")).toBeInTheDocument();

    // PROD badge only on Apollo API (prodAccess: true)
    expect(screen.getByText("Üretim 3")).toBeInTheDocument();

    // Key counts
    expect(screen.getByText("3 kayıt")).toBeInTheDocument();
    expect(screen.getByText("0 kayıt")).toBeInTheDocument();
  });

  it("karta tıklayınca key listesine geçer", async () => {
    const user = userEvent.setup();
    renderPage(["/projects"]);

    await waitFor(() => {
      expect(screen.getByText("Apollo API")).toBeInTheDocument();
    });

    // Click the project card
    await user.click(screen.getByText("Apollo API"));

    // Should now show key list view with env tabs
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^Geliştirme/ })).toBeInTheDocument();
    });
  });

  it("geri butonu kart grid'e döndürür", async () => {
    const user = userEvent.setup();
    renderPage();

    // Wait for key list to load
    await waitFor(() => {
      expect(screen.getByText("Apollo API")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Geliştirme/ })).toBeInTheDocument();
    });

    // Click back button
    await user.click(screen.getByRole("button", { name: "Projelere dön" }));

    // Should now show card grid
    await waitFor(() => {
      expect(screen.getByText("Projeler")).toBeInTheDocument();
      expect(screen.getByText("3 kayıt")).toBeInTheDocument();
    });

    // Env tabs should no longer be visible
    expect(screen.queryByRole("button", { name: /^Geliştirme/ })).not.toBeInTheDocument();
  });

  it("atanmis proje yoksa proje olusturma aksiyonu sunar", async () => {
    mockProjectData = { projects: [], loading: false, error: "", refreshProjects: mockRefreshProjects };
    renderPage(["/projects"]);

    expect(await screen.findByRole("button", { name: /proje olustur|proje oluştur/i })).toBeInTheDocument();
  });

  it("proje gridinden yeni proje olusturur", async () => {
    const user = userEvent.setup();
    renderPage(["/projects"]);

    await waitFor(() => expect(screen.getByText("Apollo API")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Yeni proje" }));
    await user.type(screen.getByLabelText(/proje adi|proje adı/i), "Personal API");
    await user.click(screen.getByRole("button", { name: /^olustur$|^oluştur$/i }));

    await waitFor(() => {
      expect(mockCreateProject).toHaveBeenCalledWith({
        name: "Personal API",
        slug: "personal-api",
        description: "",
        tags: [],
      });
      expect(mockRefreshProjects).toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith("Proje oluşturuldu", "success");
    });
  });

  it("yeni projede sayfayı yenilemeden sunucudan gelen admin yetkisiyle ilk kayda izin verir", async () => {
    const user = userEvent.setup();
    mockRefreshUser.mockImplementation(async () => {
      mockAssignments = [...mockAssignments, { projectId: "personal-api", prodAccess: true, role: "admin" }];
    });
    mockRefreshProjects.mockImplementation(async () => {
      mockProjectData = { ...mockProjectData, projects: [...mockProjectList, {
        id: "personal-api", name: "Personal API", tags: [], keyCount: 0, prodAccess: true, vaultKeyReady: false,
      }] };
    });
    mockFetchProjectSecrets.mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0, hasMore: false });
    renderPage(["/projects"]);
    await user.click(screen.getByRole("button", { name: "Yeni proje" }));
    await user.type(screen.getByLabelText(/proje adı/i), "Personal API");
    await user.click(screen.getByRole("button", { name: /^oluştur$/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Yeni kayıt" })).toBeEnabled());
    expect(mockRefreshUser).toHaveBeenCalledOnce();
    expect(screen.queryByText(/henüz açamıyorsunuz/i)).not.toBeInTheDocument();
    expect(screen.getByText("İlk anahtarı eklemeye hazırsınız")).toBeInTheDocument();
  });

  it.each(["viewer", "member", "unassigned", "admin-without-prod"])(
    "%s rolünde boş görünen projeye ilk kasa kurulumu sözü vermez",
    async (role) => {
      mockAssignments = role === "unassigned" ? [] : [{ projectId: "p1", prodAccess: role !== "admin-without-prod", role: role === "admin-without-prod" ? "admin" : role }];
      mockProjectData.projects = [{ ...mockProjectList[0], keyCount: 0, vaultKeyReady: false, prodAccess: role !== "admin-without-prod" }];
      mockFetchProjectSecrets.mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0, hasMore: false });
      renderPage();
      await waitFor(() => expect(screen.getByText(/henüz açamıyorsunuz/i)).toBeInTheDocument());
      expect(screen.queryByText("İlk anahtarı eklemeye hazırsınız")).not.toBeInTheDocument();
      expect(screen.queryByText(/Ekip & Erişim/)).not.toBeInTheDocument();
      if (role === "viewer" || role === "unassigned") {
        expect(screen.getByRole("button", { name: "Yeni kayıt" })).toBeDisabled();
      }
    },
  );

  it("ilk kayıt kaydedilince kasa durumunu ve proje sayacını yeniler", async () => {
    const user = userEvent.setup();
    mockProjectData.projects = [{ ...mockProjectList[0], keyCount: 0, vaultKeyReady: false }];
    mockFetchProjectSecrets.mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0, hasMore: false });
    mockRefreshProjects.mockImplementation(async () => {
      mockProjectData.projects = [{ ...mockProjectList[0], keyCount: 1, vaultKeyReady: true }];
    });
    renderPage();
    await user.click(screen.getByRole("button", { name: "Yeni kayıt" }));
    await user.type(screen.getByLabelText(/^anahtar adı$/i), "First token");
    await user.type(screen.getByLabelText(/ortam değişken adı/i), "FIRST_TOKEN");
    await user.selectOptions(screen.getByLabelText(/^tip$/i), "token");
    await user.type(screen.getByPlaceholderText("Gizli anahtar değeri"), "synthetic-first-token");
    await user.selectOptions(screen.getByLabelText(/^ortam$/i), "local");
    await user.click(screen.getByRole("button", { name: /^oluştur$/i }));
    await waitFor(() => expect(mockCreateProjectSecret).toHaveBeenCalledOnce());
    expect(mockCreateProjectSecret).toHaveBeenCalledWith(expect.objectContaining({ payload: expect.objectContaining({ environment: "local" }) }));
    await waitFor(() => expect(mockRefreshProjects).toHaveBeenCalledOnce());
    expect(screen.queryByText("İlk anahtarı eklemeye hazırsınız")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /projelere dön/i }));
    expect(screen.getByText("1 kayıt")).toBeInTheDocument();
  });

  it("vault kilitliyken giris sifresini ister ve nedenini aciklar", async () => {
    const user = userEvent.setup();
    mockRevealSecretValue.mockResolvedValue({
      projectId: "p1",
      encryptionMode: "client",
      encryptedValue: {
        scheme: "zkn-v1",
        algorithm: "AES-256-GCM",
        nonce: "nonce",
        ciphertext: "ciphertext",
      },
    });
    mockGetProjectVaultKey.mockImplementationOnce((_, promptVaultPassword) =>
      promptVaultPassword(),
    );

    renderPage();

    await waitFor(() => expect(screen.getAllByText("Stripe Key").length).toBeGreaterThanOrEqual(1));
    const stripeRow = screen.getAllByRole("button").find(
      (el) => el.getAttribute("aria-label") === "Stripe Key kaydını aç",
    );
    expect(stripeRow).toBeTruthy();
    (stripeRow as HTMLElement).focus();
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("button", { name: "Göster" }));

    expect(await screen.findByText(/giriş şifreniz sunucuya gönderilmez/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Giriş şifreniz/i)).toBeInTheDocument();
    expect(screen.queryByText(/vault şifresi/i)).not.toBeInTheDocument();
  });

  it("legacy secret reveal hatasini kullanicinin yapabilecegi aksiyona cevirir", async () => {
    const message = getSecretReadErrorMessage(
      new Error("Legacy secret migration required before reveal Hata kodu: req_legacy"),
    );

    expect(message).toMatch(/eski .*format/i);
    expect(message).toMatch(/D.zenle/i);
    expect(message).not.toMatch(/Legacy secret migration required/i);
  });
});

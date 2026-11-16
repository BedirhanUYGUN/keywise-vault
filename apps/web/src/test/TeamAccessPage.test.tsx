import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { TeamAccessPage } from "@features/team-access/TeamAccessPage";
import type { ManagedUser, ProjectDetail } from "@core/types";

// --- Mock data ---
const mockProjects: ProjectDetail[] = [
  {
    id: "p1",
    slug: "apollo-api",
    name: "Apollo API",
    description: "Test API",
    tags: ["api"],
    members: [
      { userId: "u1", email: "admin@test.com", displayName: "Admin", role: "admin" },
      {
        userId: "u2", email: "member@test.com", displayName: "Ada Koç", role: "viewer",
        environmentAccess: [
          { environment: "dev", canRead: true, canExport: false },
          { environment: "prod", canRead: true, canExport: true },
        ],
      },
    ],
  },
];

const mockAllUsers: ManagedUser[] = [
  { id: "u1", email: "admin@test.com", displayName: "Admin", isActive: true, createdAt: "2025-01-01" },
  { id: "u2", email: "member@test.com", displayName: "Uye", isActive: true, createdAt: "2025-01-02" },
];

// --- Mock'lar ---
const mockFetchProjectDetails = vi.fn();
const mockFetchUsers = vi.fn();
const mockFetchOrganizationInvites = vi.fn();
const mockFetchProjectVaultMembers = vi.fn();
const mockCreateOrganizationInvite = vi.fn();
const mockSendOrganizationInviteEmail = vi.fn();
const mockRotateOrganizationInvite = vi.fn();
const mockRevokeOrganizationInvite = vi.fn();
const mockCreateProject = vi.fn();
const mockUpdateProject = vi.fn();
const mockDeleteProject = vi.fn();
const mockAddProjectMember = vi.fn();
const mockFetchServiceTokens = vi.fn();
const mockCreateServiceToken = vi.fn();
const mockUpdateProjectMemberRole = vi.fn();
const mockRemoveProjectMember = vi.fn();
const mockRevokeServiceToken = vi.fn();
const mockUpdateEnvironmentAccess = vi.fn();
const mockShowToast = vi.fn();
const mockRefreshProjects = vi.fn();
const mockAuthUser = {
  id: "u1", email: "admin@test.com", name: "Admin", accountType: "company", companyRole: "admin", isOwner: true,
  assignments: [{ projectId: "apollo-api", role: "admin", prodAccess: true }], preferences: {},
};

vi.mock("@core/api/client", () => ({
  fetchProjectDetails: (...args: unknown[]) => mockFetchProjectDetails(...args),
  fetchUsers: (...args: unknown[]) => mockFetchUsers(...args),
  fetchOrganizationInvites: (...args: unknown[]) => mockFetchOrganizationInvites(...args),
  fetchProjectVaultMembers: (...args: unknown[]) => mockFetchProjectVaultMembers(...args),
  createOrganizationInvite: (...args: unknown[]) => mockCreateOrganizationInvite(...args),
  sendOrganizationInviteEmail: (...args: unknown[]) => mockSendOrganizationInviteEmail(...args),
  rotateOrganizationInvite: (...args: unknown[]) => mockRotateOrganizationInvite(...args),
  revokeOrganizationInvite: (...args: unknown[]) => mockRevokeOrganizationInvite(...args),
  createProject: (...args: unknown[]) => mockCreateProject(...args),
  updateProject: (...args: unknown[]) => mockUpdateProject(...args),
  deleteProject: (...args: unknown[]) => mockDeleteProject(...args),
  addProjectMember: (...args: unknown[]) => mockAddProjectMember(...args),
  fetchServiceTokens: (...args: unknown[]) => mockFetchServiceTokens(...args),
  createServiceToken: (...args: unknown[]) => mockCreateServiceToken(...args),
  updateProjectMemberRole: (...args: unknown[]) => mockUpdateProjectMemberRole(...args),
  removeProjectMember: (...args: unknown[]) => mockRemoveProjectMember(...args),
  revokeServiceToken: (...args: unknown[]) => mockRevokeServiceToken(...args),
  updateEnvironmentAccess: (...args: unknown[]) => mockUpdateEnvironmentAccess(...args),
}));

vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => ({
    user: mockAuthUser,
    loading: false,
  }),
}));

vi.mock("@core/projects/ProjectDataContext", () => ({
  useProjectData: () => ({ refreshProjects: mockRefreshProjects }),
}));

vi.mock("@core/ui/AppUiContext", () => ({
  useAppUi: () => ({ showToast: mockShowToast, confirm: () => Promise.resolve(true), dismissConfirm: () => {}, confirmDialog: null }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockRefreshProjects.mockResolvedValue(undefined);
  mockFetchProjectDetails.mockResolvedValue(mockProjects);
  mockFetchUsers.mockResolvedValue(mockAllUsers);
  mockFetchServiceTokens.mockResolvedValue([]);
  mockFetchOrganizationInvites.mockResolvedValue([]);
  mockFetchProjectVaultMembers.mockResolvedValue([]);
  mockCreateOrganizationInvite.mockResolvedValue({
    id: "inv-1",
    projectId: "p1",
    isActive: true,
    maxUses: 0,
    usedCount: 0,
    expiresAt: null,
    lastUsedAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    codePreview: "hidden",
    code: "Aa1!Bb2@Cc3#",
  });
});

describe("TeamAccessPage", () => {
  it("kayıtlı üretim izinlerini açar ve sadece seçilen üyenin dışa aktarma iznini kaldırır", async () => {
    mockUpdateEnvironmentAccess.mockResolvedValueOnce({ ok: true });
    const user = userEvent.setup();
    render(<TeamAccessPage />);

    await user.click(await screen.findByRole("tab", { name: /Üyeler/i }));
    await user.click(screen.getByRole("button", { name: /Ada Koç/i }));
    await user.click(screen.getByRole("button", { name: "Üretim iznini düzenle" }));
    expect(screen.getByRole("checkbox", { name: "Kayıtları oku" })).toBeChecked();
    const exportPermission = screen.getByRole("checkbox", { name: "Dışa aktar" });
    expect(exportPermission).toBeChecked();
    await user.click(exportPermission);
    await user.click(screen.getByRole("button", { name: "İzni kaydet" }));

    await waitFor(() => expect(mockUpdateEnvironmentAccess).toHaveBeenCalledWith({
      projectId: "p1", userId: "u2", environment: "prod", canRead: true, canExport: false,
    }));
    const productionRow = await screen.findByRole("row", { name: /Üretim Açık Kapalı/ });
    expect(within(productionRow).getByRole("cell", { name: "Kapalı" })).toBeInTheDocument();
  });

  it("proje listesini gosterir", async () => {
    render(<TeamAccessPage />);

    await waitFor(() => {
      expect(screen.getAllByText("Apollo API").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("yeni proje olusturma formu acilir", async () => {
    const user = userEvent.setup();
    render(<TeamAccessPage />);

    await waitFor(() => expect(screen.getAllByText("Apollo API").length).toBeGreaterThanOrEqual(1));
    await user.click(screen.getByRole("button", { name: "Yeni proje" }));

    expect(screen.getByPlaceholderText("Proje Adı")).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/slug/i)).toBeInTheDocument();
  });

  it("yeni proje olusturulur", async () => {
    mockCreateProject.mockResolvedValueOnce({
      id: "p2",
      slug: "yeni",
      name: "Yeni Proje",
      description: "",
      tags: [],
      members: [],
    });
    const user = userEvent.setup();
    render(<TeamAccessPage />);

    await waitFor(() => expect(screen.getAllByText("Apollo API").length).toBeGreaterThanOrEqual(1));
    await user.click(screen.getByRole("button", { name: "Yeni proje" }));

    await user.type(screen.getByPlaceholderText("Proje Adı"), "Yeni Proje");
    await user.type(screen.getByPlaceholderText(/slug/i), "yeni-proje");
    await user.click(screen.getByText("Oluştur"));

    await waitFor(() => {
      expect(mockCreateProject).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Yeni Proje", slug: "yeni-proje" }),
      );
      expect(mockShowToast).toHaveBeenCalledWith("Proje oluşturuldu", "success");
    });
  });

  it("proje secildiginde detay goruntulenir", async () => {
    const user = userEvent.setup();
    render(<TeamAccessPage />);

    await waitFor(() => expect(screen.getAllByText("Apollo API").length).toBeGreaterThanOrEqual(1));
    expect(screen.getByRole("combobox", { name: "Proje" })).toHaveValue("p1");
    await user.click(screen.getByRole("button", { name: /^Admin.*Düzenleyebilir/ }));
    expect(screen.getByText("admin@test.com")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Proje ayarları" }));
    expect(screen.getByText(/apollo-api/)).toBeInTheDocument();
  });

  it("proje Çöp Kutusu’na taşınır", async () => {
    mockDeleteProject.mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    render(<TeamAccessPage />);

    await waitFor(() => expect(screen.getAllByText("Apollo API").length).toBeGreaterThanOrEqual(1));

    await user.click(screen.getByRole("tab", { name: "Proje ayarları" }));
    await user.click(screen.getByRole("button", { name: /^Sil$/i }));

    await waitFor(() => {
      expect(mockDeleteProject).toHaveBeenCalledWith("p1");
      expect(mockShowToast).toHaveBeenCalledWith("Proje Çöp Kutusu’na taşındı.", "success");
    });
  });

  it("davetler sekmesinde yeni davet anahtari uretir", async () => {
    const user = userEvent.setup();
    render(<TeamAccessPage />);

    await waitFor(() => expect(screen.getAllByText("Apollo API").length).toBeGreaterThanOrEqual(1));
    await user.click(screen.getByRole("tab", { name: /Davetler/i }));
    await user.click(screen.getByText("Davet anahtarı ayarları", { selector: "summary" }));
    await user.click(screen.getByRole("button", { name: /Anahtar Üret/i }));

    await waitFor(() => {
      expect(mockCreateOrganizationInvite).toHaveBeenCalledWith(
        expect.objectContaining({ projectId: "apollo-api" }),
      );
      expect(screen.getByText("Aa1!Bb2@Cc3#")).toBeInTheDocument();
    });
  });

  it("e-posta davetini seçili projeye ve seçilen süreyle gönderir", async () => {
    mockSendOrganizationInviteEmail.mockResolvedValueOnce({ email: "invite@example.com" });
    const user = userEvent.setup();
    render(<TeamAccessPage />);

    await user.click(await screen.findByRole("button", { name: "Davet et" }));
    await user.type(screen.getByRole("textbox", { name: "E-posta adresi" }), "invite@example.com");
    await user.selectOptions(screen.getByRole("combobox", { name: "Geçerlilik" }), "24");
    await user.click(screen.getByRole("button", { name: "Daveti gönder" }));

    await waitFor(() => expect(mockSendOrganizationInviteEmail).toHaveBeenCalledWith({
      projectId: "apollo-api", email: "invite@example.com", expiresInHours: 24,
    }));
  });
});

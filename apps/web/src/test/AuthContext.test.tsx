import { render, screen, waitFor, act } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { AuthProvider, useAuth } from "@core/auth/AuthContext";

// --- Mock'lar ---
const mockFetchMe = vi.fn();
const mockBootstrapSession = vi.fn();
const mockLoginWithCredentials = vi.fn();
const mockLogoutSession = vi.fn();
const mockClearTokens = vi.fn();
const mockResetVaultSession = vi.fn();
const mockEstablishVaultSession = vi.fn();

vi.mock("@core/api/client", () => ({
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, opts: { status: number }) {
      super(message);
      this.status = opts.status;
    }
  },
  changeCredentials: vi.fn(),
  AUTH_UNAUTHORIZED_EVENT: "keywise:auth:unauthorized",
  bootstrapSession: (...args: unknown[]) => mockBootstrapSession(...args),
  fetchMe: (...args: unknown[]) => mockFetchMe(...args),
  loginWithCredentials: (...args: unknown[]) => mockLoginWithCredentials(...args),
  logoutSession: (...args: unknown[]) => mockLogoutSession(...args),
  clearTokens: (...args: unknown[]) => mockClearTokens(...args),
}));

vi.mock("@core/crypto/vaultSession", () => ({
  resetVaultSession: () => mockResetVaultSession(),
  lockVault: () => mockResetVaultSession(),
  configureVaultIdentity: vi.fn(),
  establishVaultSession: (...args: unknown[]) => mockEstablishVaultSession(...args),
  restoreVaultSession: vi.fn().mockResolvedValue(false),
  subscribeVaultStatus: () => () => undefined,
  getVaultStatus: () => "locked",
  createVaultIdentityForSession: vi.fn(),
  completeVaultUnlock: vi.fn(),
  migrateLegacyVaultProfile: vi.fn(),
  unlockVaultWithPassword: vi.fn(),
}));

vi.mock("@core/crypto/vaultIdentity", () => ({
  deriveCredentialKeys: () =>
    Promise.resolve({ authKey: "kw2.derived-auth-key", vaultKey: {}, kdf: { name: "PBKDF2-SHA-256", iterations: 600000, salt: "s" } }),
}));

function PendingProbe() {
  const { vaultPending } = useAuth();
  return <span data-testid="pending">{vaultPending?.kind ?? "none"}</span>;
}

// Test için AuthContext kullanan yardimci component
function TestConsumer() {
  const { isAuthenticated, user, loading, initializing, login, logout } = useAuth();
  return (
    <div>
      <span data-testid="auth">{isAuthenticated ? "giriş-yapildi" : "giriş-yapilmadı"}</span>
      <span data-testid="user">{user?.name ?? "yok"}</span>
      <span data-testid="loading">{loading ? "yükleniyor" : "hazir"}</span>
      <span data-testid="initializing">{initializing ? "kontrol-ediliyor" : "kontrol-bitti"}</span>
      <button onClick={() => void login("a@b.com", "pass")}>login</button>
      <button onClick={logout}>logout</button>
    </div>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockBootstrapSession.mockResolvedValue({ authenticated: false, user: null, tokens: null });
  mockEstablishVaultSession.mockResolvedValue({ kind: "unlocked" });
  localStorage.clear();
});

describe("AuthContext", () => {
  it("public icerigi bootstrap beklemeden render eder", () => {
    mockBootstrapSession.mockReturnValueOnce(new Promise(() => undefined));

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    expect(screen.getByTestId("initializing")).toHaveTextContent("kontrol-ediliyor");
    expect(screen.getByTestId("auth")).toHaveTextContent("giriş-yapilmadı");
  });

  // Web modunda oturum sunucu bootstrap'i ile cozulur.
  it("token yoksa giriş yapilmamis durumda baslar", async () => {
    mockBootstrapSession.mockResolvedValueOnce({ authenticated: false, user: null, tokens: null });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("hazir");
    });
    expect(screen.getByTestId("auth")).toHaveTextContent("giriş-yapilmadı");
    expect(screen.getByTestId("user")).toHaveTextContent("yok");
  });

  it("token varsa otomatik olarak kullanıcı bilgisini yukler", async () => {
    mockBootstrapSession.mockResolvedValueOnce({
      authenticated: true,
      tokens: null,
      user: {
        id: "1",
        email: "admin@test.com",
        name: "Admin",
        role: "admin",
        assignments: [],
        preferences: {},
      },
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("hazir");
    });
    expect(screen.getByTestId("auth")).toHaveTextContent("giriş-yapildi");
    expect(screen.getByTestId("user")).toHaveTextContent("Admin");
  });

  it("login basarili oldugunda kullanıcı set edilir", async () => {
    mockBootstrapSession.mockResolvedValueOnce({ authenticated: false, user: null, tokens: null });
    mockLoginWithCredentials.mockResolvedValueOnce(undefined);
    // Login sonrasi /me cagisi basarili
    mockFetchMe.mockResolvedValueOnce({
      id: "2",
      email: "user@test.com",
      name: "Test User",
      role: "member",
      assignments: [],
      preferences: {},
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("hazir");
    });

    await act(async () => {
      screen.getByText("login").click();
    });

    await waitFor(() => {
      expect(screen.getByTestId("auth")).toHaveTextContent("giriş-yapildi");
      expect(screen.getByTestId("user")).toHaveTextContent("Test User");
    });
    // ADR-009: sunucuya ham sifre degil turetilmis authKey gider.
    expect(mockLoginWithCredentials).toHaveBeenCalledWith("a@b.com", "kw2.derived-auth-key");
    expect(mockLoginWithCredentials).not.toHaveBeenCalledWith("a@b.com", "pass");
    expect(mockEstablishVaultSession).toHaveBeenCalledOnce();
  });

  it("legacy hesapta authKey 401 alirsa ham sifreyle dener ve migrasyon adimini bekletir", async () => {
    const { ApiError } = await import("@core/api/client");
    mockBootstrapSession.mockResolvedValueOnce({ authenticated: false, user: null, tokens: null });
    mockLoginWithCredentials
      .mockRejectedValueOnce(new ApiError("Invalid credentials", { status: 401 }))
      .mockResolvedValueOnce(undefined);
    mockFetchMe.mockResolvedValueOnce({
      id: "2",
      email: "user@test.com",
      name: "Legacy User",
      role: "member",
      assignments: [],
      preferences: {},
    });
    mockEstablishVaultSession.mockResolvedValueOnce({ kind: "unconfigured" });

    render(
      <AuthProvider>
        <TestConsumer />
        <PendingProbe />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("loading")).toHaveTextContent("hazir"));

    await act(async () => {
      screen.getByText("login").click();
    });

    await waitFor(() => expect(screen.getByTestId("auth")).toHaveTextContent("giriş-yapildi"));
    expect(mockLoginWithCredentials).toHaveBeenNthCalledWith(1, "a@b.com", "kw2.derived-auth-key");
    expect(mockLoginWithCredentials).toHaveBeenNthCalledWith(2, "a@b.com", "pass");
    expect(screen.getByTestId("pending")).toHaveTextContent("legacy-migration");
  });

  it("logout yapildiginda kullanıcı temizlenir", async () => {
    mockBootstrapSession.mockResolvedValueOnce({
      authenticated: true,
      tokens: null,
      user: {
        id: "1",
        email: "admin@test.com",
        name: "Admin",
        role: "admin",
        assignments: [],
        preferences: {},
      },
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("auth")).toHaveTextContent("giriş-yapildi");
    });

    await act(async () => {
      screen.getByText("logout").click();
    });

    expect(screen.getByTestId("auth")).toHaveTextContent("giriş-yapilmadı");
    expect(screen.getByTestId("user")).toHaveTextContent("yok");
  });

  it("token gecersiz oldugunda kullanıcı set edilmez", async () => {
    mockBootstrapSession.mockResolvedValueOnce({ authenticated: false, user: null, tokens: null });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("hazir");
    });
    expect(screen.getByTestId("auth")).toHaveTextContent("giriş-yapilmadı");
    // Web modunda clearTokens cagirilmaz — cookie sunucu tarafindan yonetilir
  });
});

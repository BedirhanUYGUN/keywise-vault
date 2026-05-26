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

vi.mock("@core/api/client", () => ({
  AUTH_UNAUTHORIZED_EVENT: "keywise:auth:unauthorized",
  bootstrapSession: (...args: unknown[]) => mockBootstrapSession(...args),
  fetchMe: (...args: unknown[]) => mockFetchMe(...args),
  loginWithCredentials: (...args: unknown[]) => mockLoginWithCredentials(...args),
  logoutSession: (...args: unknown[]) => mockLogoutSession(...args),
  clearTokens: (...args: unknown[]) => mockClearTokens(...args),
}));

vi.mock("@core/crypto/vaultSession", () => ({
  resetVaultSession: () => mockResetVaultSession(),
}));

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
    expect(mockLoginWithCredentials).toHaveBeenCalledWith("a@b.com", "pass");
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

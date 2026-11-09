import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LoginPage } from "@features/auth/LoginPage";

const mockLogin = vi.fn();
const mockNavigate = vi.fn();
const mockRequestPasswordReset = vi.fn();
const mockResendEmailVerification = vi.fn();
const authState = { isAuthenticated: false, loading: false };

vi.mock("@core/api/client", () => {
  class ApiError extends Error {
    status: number;
    code?: string;
    detail?: unknown;
    constructor(
      message: string,
      opts: { status: number; code?: string; detail?: unknown },
    ) {
      super(message);
      this.name = "ApiError";
      this.status = opts.status;
      this.code = opts.code;
      this.detail = opts.detail;
    }
  }
  return {
    ApiError,
    requestPasswordReset: (...args: unknown[]) => mockRequestPasswordReset(...args),
    resendEmailVerification: (...args: unknown[]) =>
      mockResendEmailVerification(...args),
  };
});

vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => ({
    login: mockLogin,
    loading: authState.loading,
    isAuthenticated: authState.isAuthenticated,
  }),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => mockNavigate };
});

function renderPage() {
  return render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  );
}

describe("LoginPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.isAuthenticated = false;
    authState.loading = false;
  });

  it("baslik ve form elemanlari gorunur", () => {
    renderPage();

    expect(screen.getAllByText(/Giriş Yap/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByPlaceholderText(/ornek@sirket/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Şifrenizi girin/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Giriş Yap/i })).toBeInTheDocument();
  });

  it("bos form gonderildiginde hata gosterir", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole("button", { name: /Giriş Yap/i }));
    expect(screen.getByText(/zorunludur/i)).toBeInTheDocument();
    expect(mockLogin).not.toHaveBeenCalled();
  });

  it("basarili giris sonrasi yonlendirme yapar", async () => {
    mockLogin.mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByPlaceholderText(/ornek@sirket/i), "admin@test.com");
    await user.type(screen.getByPlaceholderText(/Şifrenizi girin/i), "sifre123");
    await user.click(screen.getByRole("button", { name: /Giriş Yap/i }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith("admin@test.com", "sifre123");
      expect(mockNavigate).toHaveBeenCalledWith("/", { replace: true });
    });
  });

  it("eski hesap girisi acik tercih ve uyaridan sonra yapilir", async () => {
    mockLogin.mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByPlaceholderText(/ornek@sirket/i), "legacy@test.com");
    await user.type(screen.getByPlaceholderText(/Şifrenizi girin/i), "synthetic-password");
    await user.click(screen.getByRole("checkbox", { name: /Eski hesabımı taşıyorum/i }));
    expect(screen.getByText(/şifreniz sunucuya gönderilir/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Giriş Yap/i }));
    expect(mockLogin).toHaveBeenCalledWith("legacy@test.com", "synthetic-password", { legacyMigration: true });
  });

  it("mevcut oturum dogrulaninca ana sayfaya yonlendirir", async () => {
    const { rerender } = renderPage();

    authState.isAuthenticated = true;
    rerender(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/", { replace: true });
    });
  });

  it("yanlis kimlik bilgisi hata mesaji gosterir", async () => {
    mockLogin.mockRejectedValueOnce(new Error("401 Unauthorized"));
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByPlaceholderText(/ornek@sirket/i), "admin@test.com");
    await user.type(screen.getByPlaceholderText(/Şifrenizi girin/i), "yanlis");
    await user.click(screen.getByRole("button", { name: /Giriş Yap/i }));

    await waitFor(() => {
      expect(screen.getByText(/hatalı/i)).toBeInTheDocument();
    });
  });

  it("gerçek API 401 yanıtını doğru Türkçe karakterlerle gösterir", async () => {
    const { ApiError } = await import("@core/api/client");
    mockLogin.mockRejectedValueOnce(new ApiError("Invalid credentials", { status: 401 }));
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText("E-posta", { exact: true }), "admin@test.com");
    await user.type(screen.getByLabelText("Şifre", { exact: true }), "Yanlis-Test-2026!");
    await user.click(screen.getByRole("button", { name: "Giriş Yap" }));
    expect(await screen.findByText("E-posta veya şifre hatalı.", { exact: true })).toBeInTheDocument();
  });

  it("ag hatasi mesaji gosterir", async () => {
    mockLogin.mockRejectedValueOnce(new Error("Failed to fetch"));
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByPlaceholderText(/ornek@sirket/i), "admin@test.com");
    await user.type(screen.getByPlaceholderText(/Şifrenizi girin/i), "sifre123");
    await user.click(screen.getByRole("button", { name: /Giriş Yap/i }));

    await waitFor(() => {
      expect(screen.getByText(/bağlanılamıyor/i)).toBeInTheDocument();
    });
  });

  it("dogrulanmamis email icin tekrar gonder butonu gosterir", async () => {
    const { ApiError } = await import("@core/api/client");
    mockLogin.mockRejectedValueOnce(
      new ApiError("E-posta adresinizi doğrulayın.", {
        status: 403,
        code: "email_not_verified",
        detail: { code: "email_not_verified", email: "admin@test.com" },
      }),
    );
    mockResendEmailVerification.mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByPlaceholderText(/ornek@sirket/i), "admin@test.com");
    await user.type(screen.getByPlaceholderText(/Şifrenizi girin/i), "Strong1!a");
    await user.click(screen.getByRole("button", { name: /Giriş Yap/i }));

    const resendButton = await screen.findByRole("button", {
      name: /Doğrulama Bağlantısını Tekrar Gönder/i,
    });
    await user.click(resendButton);

    await waitFor(() => {
      expect(mockResendEmailVerification).toHaveBeenCalledWith({
        email: "admin@test.com",
      });
    });
  });

  it("sifre sifirlama formunu ayri submit eder", async () => {
    mockRequestPasswordReset.mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole("button", { name: /Şifremi unuttum/i }));
    await user.type(screen.getByLabelText(/Şifre sıfırlama e-postası/i), "admin@test.com");
    await user.click(screen.getByRole("button", { name: /Sıfırlama Bağlantısı Gönder/i }));

    await waitFor(() => {
      expect(mockRequestPasswordReset).toHaveBeenCalledWith(
        expect.objectContaining({ email: "admin@test.com" }),
      );
    });
    expect(mockLogin).not.toHaveBeenCalled();
  });
});

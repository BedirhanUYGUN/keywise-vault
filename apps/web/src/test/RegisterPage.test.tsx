import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RegisterPage } from "@features/auth/RegisterPage";

const mockNavigate = vi.fn();
const mockRegisterWithProfile = vi.fn();
const mockResendEmailVerification = vi.fn();

vi.mock("@core/api/client", () => ({
  registerWithProfile: (...args: unknown[]) => mockRegisterWithProfile(...args),
  resendEmailVerification: (...args: unknown[]) =>
    mockResendEmailVerification(...args),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => mockNavigate };
});

function renderPage() {
  return render(
    <MemoryRouter>
      <RegisterPage />
    </MemoryRouter>,
  );
}

describe("RegisterPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("personel kayıt sonrası doğrulama maili bildirimini gösterir", async () => {
    mockRegisterWithProfile.mockResolvedValueOnce({ inviteCode: null });

    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/^İsim$/i), "Ali");
    await user.type(screen.getByLabelText(/^Soyisim$/i), "Yilmaz");
    await user.type(screen.getByLabelText(/E-posta/i), "ali@test.com");
    await user.type(screen.getByLabelText(/Şifre/i), "StrongPass1!");
    await user.click(screen.getByRole("button", { name: /Kayıt Ol/i }));

    await waitFor(() => {
      expect(mockRegisterWithProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          firstName: "Ali",
          lastName: "Yilmaz",
          email: "ali@test.com",
          purpose: "personal",
        }),
      );
      expect(screen.getByText(/Doğrulama e-postası gönderildi/i)).toBeInTheDocument();
    });
    expect(mockNavigate).not.toHaveBeenCalledWith("/", { replace: true });
  });

  it("organizasyon olusturma kaydında invite key gosterir", async () => {
    mockRegisterWithProfile.mockResolvedValueOnce({ inviteCode: "Ab1!Cd2@Ef3#" });
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/^İsim$/i), "Ayse");
    await user.type(screen.getByLabelText(/^Soyisim$/i), "Kaya");
    await user.type(screen.getByLabelText(/E-posta/i), "ayse@test.com");
    await user.type(screen.getByLabelText(/Şifre/i), "StrongPass1!");
    // The purpose Label has no htmlFor — find the select by its "Personel" option
    const purposeSelect = screen.getByRole("combobox", { name: "" });
    await user.selectOptions(purposeSelect, "organization");
    // After selecting "organization", "Organizasyon adı" label appears for "create" mode
    await user.type(screen.getByLabelText(/Organizasyon adı/i), "Nova Labs");
    await user.click(screen.getByRole("button", { name: /Kayıt Ol/i }));

    await waitFor(() => {
      expect(screen.getByText(/Organizasyon davet key oluşturuldu/i)).toBeInTheDocument();
      expect(screen.getByText("Ab1!Cd2@Ef3#")).toBeInTheDocument();
    });
  });
});

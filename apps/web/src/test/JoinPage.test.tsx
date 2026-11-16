import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockAccept = vi.fn();
const mockRefreshUser = vi.fn().mockResolvedValue(undefined);
const authState = { isAuthenticated: true, initializing: false };

vi.mock("@core/api/client", () => ({
  acceptOrganizationInvite: (code: string) => mockAccept(code),
}));

vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => ({
    isAuthenticated: authState.isAuthenticated,
    initializing: authState.initializing,
    refreshUser: mockRefreshUser,
  }),
}));

import { JoinPage } from "@features/auth/JoinPage";

function goster(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/join" element={<JoinPage />} />
        <Route path="/login" element={<div>Giris ekrani</div>} />
        <Route path="/register" element={<div>Kayit ekrani</div>} />
        <Route path="/projects" element={<div>Projeler</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("JoinPage", () => {
  beforeEach(() => {
    mockAccept.mockReset();
    mockRefreshUser.mockClear();
    authState.isAuthenticated = true;
    authState.initializing = false;
  });

  it("oturum acikken daveti kabul eder ve projeyi soyler", async () => {
    mockAccept.mockResolvedValueOnce({
      projectId: "nova",
      projectName: "Nova Ekibi",
      role: "viewer",
    });

    goster("/join?code=ABC123456789");

    await waitFor(() =>
      expect(screen.getByText(/projesine katıldınız/i)).toBeInTheDocument(),
    );
    expect(mockAccept).toHaveBeenCalledWith("ABC123456789");
    expect(screen.getByText("Nova Ekibi")).toBeInTheDocument();
    // Yeni uyelik nav ve yetkilere yansisin diye oturum tazelenmeli.
    expect(mockRefreshUser).toHaveBeenCalled();
  });

  it("katildiktan sonra kasa erisiminin beklendigini anlatir", async () => {
    mockAccept.mockResolvedValueOnce({
      projectId: "nova",
      projectName: "Nova",
      role: "viewer",
    });

    goster("/join?code=ABC123456789");

    await waitFor(() =>
      expect(screen.getByText(/kasa erişimini sizin için/i)).toBeInTheDocument(),
    );
  });

  it("shows the team name after accepting a direct team invitation", async () => {
    mockAccept.mockResolvedValueOnce({ teamName: "Platform", role: "member" });
    goster("/join?code=ABC123456789");
    expect(await screen.findByText(/ekibine katıldınız/i)).toBeInTheDocument();
    expect(screen.getByText("Platform")).toBeInTheDocument();
  });

  it("oturum yoksa daveti kullanmaz, giris secenekleri sunar", async () => {
    authState.isAuthenticated = false;

    goster("/join?code=ABC123456789");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Giriş yap/i })).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: /Hesap oluştur/i })).toBeInTheDocument();
    expect(mockAccept).not.toHaveBeenCalled();
  });

  it("kod yoksa hata gosterir ve istek atmaz", async () => {
    goster("/join");

    await waitFor(() =>
      expect(screen.getByText(/eksik veya bozuk/i)).toBeInTheDocument(),
    );
    expect(mockAccept).not.toHaveBeenCalled();
  });

  it("sunucu reddederse sebebi gosterir", async () => {
    mockAccept.mockRejectedValueOnce(
      new Error("Bu davet başka bir organizasyona ait."),
    );

    goster("/join?code=ABC123456789");

    await waitFor(() =>
      expect(
        screen.getByText("Bu davet başka bir organizasyona ait."),
      ).toBeInTheDocument(),
    );
  });
});

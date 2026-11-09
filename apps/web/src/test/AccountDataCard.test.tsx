import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invalidateVaultLifecycle } from "@core/crypto/vaultLifecycle";

const mockExport = vi.fn();
const mockDelete = vi.fn();
const mockLogout = vi.fn().mockResolvedValue(undefined);
const mockShowToast = vi.fn();

vi.mock("@core/api/client", () => ({
  exportMyData: () => mockExport(),
  deleteMyAccount: (password: string) => mockDelete(password),
}));

vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => ({ logout: mockLogout, user: { email: "synthetic@keywise.test" } }),
}));

vi.mock("@core/ui/AppUiContext", () => ({
  useAppUi: () => ({ showToast: mockShowToast }),
}));

vi.mock("@core/crypto/vaultIdentity", () => ({
  deriveCredentialKeys: vi.fn(async () => ({ authKey: "kw2.synthetic-delete-key" })),
}));

import { AccountDataCard } from "@features/settings/AccountDataCard";

describe("AccountDataCard", () => {
  beforeEach(() => {
    mockExport.mockReset();
    mockDelete.mockReset();
    mockLogout.mockClear();
    mockShowToast.mockClear();
    // jsdom'da blob indirme yok; sadece cagrildigini dogruluyoruz.
    URL.createObjectURL = vi.fn(() => "blob:test");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("verileri indirir", async () => {
    mockExport.mockResolvedValueOnce({ user: { email: "a@b.com" } });
    const user = userEvent.setup();
    render(<AccountDataCard />);

    await user.click(screen.getByRole("button", { name: /Verilerimi indir/i }));

    await waitFor(() => {
      expect(mockExport).toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith("Verileriniz indirildi", "success");
    });
  });

  it("silme icin once onay formu acilir, sifresiz silinmez", async () => {
    const user = userEvent.setup();
    render(<AccountDataCard />);

    // Tek tikla silinmemeli.
    expect(
      screen.queryByRole("button", { name: /kalıcı olarak sil/i }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Hesabımı silmek istiyorum/i }));

    const silBtn = screen.getByRole("button", { name: /kalıcı olarak sil/i });
    expect(silBtn).toBeDisabled();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("kasa kilitlenince silme onayindaki parola temizlenir", async () => {
    const user = userEvent.setup();
    render(<AccountDataCard />);
    await user.click(screen.getByRole("button", { name: /Hesabımı silmek istiyorum/i }));
    const password = screen.getByLabelText(/şifrenizi girin/i);
    await user.type(password, "synthetic-password");
    invalidateVaultLifecycle();
    await waitFor(() => expect(password).toHaveValue(""));
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("sifre girilince siler ve oturumu kapatir", async () => {
    mockDelete.mockResolvedValueOnce({ deleted: true, projects: 1, secrets: 3 });
    const user = userEvent.setup();
    render(<AccountDataCard />);

    await user.click(screen.getByRole("button", { name: /Hesabımı silmek istiyorum/i }));
    await user.type(screen.getByLabelText(/şifrenizi girin/i), "gizli123");
    await user.click(screen.getByRole("button", { name: /kalıcı olarak sil/i }));

    await waitFor(() => {
      expect(mockDelete).toHaveBeenCalledWith("kw2.synthetic-delete-key");
      expect(mockDelete).not.toHaveBeenCalledWith("gizli123");
      expect(mockLogout).toHaveBeenCalled();
    });
  });

  it("sunucu reddederse sebebi gosterir ve oturum acik kalir", async () => {
    mockDelete.mockRejectedValueOnce(
      new Error("Organizasyonda başka kullanıcılar olduğu için silemezsiniz."),
    );
    const user = userEvent.setup();
    render(<AccountDataCard />);

    await user.click(screen.getByRole("button", { name: /Hesabımı silmek istiyorum/i }));
    await user.type(screen.getByLabelText(/şifrenizi girin/i), "gizli123");
    await user.click(screen.getByRole("button", { name: /kalıcı olarak sil/i }));

    await waitFor(() =>
      expect(
        screen.getByText(/başka kullanıcılar olduğu için/i),
      ).toBeInTheDocument(),
    );
    expect(mockLogout).not.toHaveBeenCalled();
  });
});

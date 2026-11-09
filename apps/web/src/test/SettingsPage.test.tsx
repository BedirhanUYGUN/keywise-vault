import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPage } from "@features/settings/SettingsPage";
import type { SessionInfo } from "@core/types";
import { invalidateVaultLifecycle } from "@core/crypto/vaultLifecycle";

const mocks = vi.hoisted(() => ({
  preferences: vi.fn(), profile: vi.fn(), sessions: vi.fn(), revoke: vi.fn(), revokeOthers: vi.fn(),
  credentials: vi.fn(), vault: vi.fn(), upgrade: vi.fn(), setMode: vi.fn(), prepare: vi.fn(),
  rotate: vi.fn(), lock: vi.fn(), unlock: vi.fn(), refresh: vi.fn(), setClipboard: vi.fn(),
  toast: vi.fn(), confirm: vi.fn(),
  account: { type: "personal" as "personal" | "company", vaultStatus: "unlocked" as "locked" | "unlocked" },
}));
vi.mock("@core/api/client", () => ({
  updatePreferences: mocks.preferences, updateProfile: mocks.profile, fetchSessions: mocks.sessions,
  revokeSession: mocks.revoke, revokeAllSessions: mocks.revokeOthers, changeCredentials: mocks.credentials,
  fetchVaultProfile: mocks.vault, upgradeAccountToCompany: mocks.upgrade,
  exportMyData: vi.fn(), deleteMyAccount: vi.fn(),
  fetchQuota: () => Promise.resolve({ plan: "free", planLabel: "Ücretsiz", members: { used: 1, limit: null }, secrets: { used: 3, limit: null } }),
}));
vi.mock("@core/crypto/vaultSession", () => ({
  getVaultLockMode: () => "persist", setVaultLockMode: mocks.setMode,
  prepareCredentialChange: mocks.prepare, rotateRecoveryKey: mocks.rotate,
}));
vi.mock("qrcode", () => ({ default: { toDataURL: () => Promise.resolve("data:image/png;base64,AAAA") } }));
vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "demo@example.com", name: "Deniz", accountType: mocks.account.type, preferences: { maskValues: true }, assignments: [] },
    refreshUser: mocks.refresh, vaultStatus: mocks.account.vaultStatus, lockVaultNow: mocks.lock, unlockVault: mocks.unlock,
  }),
}));
vi.mock("@core/ui/AppUiContext", () => ({
  useAppUi: () => ({ clipboardSeconds: 30, setClipboardSeconds: mocks.setClipboard, showToast: mocks.toast, confirm: mocks.confirm }),
}));
const current: SessionInfo = { id: "current", sessionLabel: "Chrome on Windows", userAgent: "Chrome Windows", ipAddress: "192.0.2.10", createdAt: "2026-11-08T09:00:00Z", lastUsedAt: "2026-11-08T10:00:00Z", expiresAt: "2026-12-08T10:00:00Z", isCurrent: true };
const other: SessionInfo = { ...current, id: "other", sessionLabel: "Safari on macOS", isCurrent: false };
const vault = { configured: true, publicKey: { kty: "EC" }, encryptedPrivateKey: { scheme: "zkn-v2", nonce: "demo", ciphertext: "demo" }, kdf: { name: "PBKDF2-SHA-256", iterations: 600000, salt: "demo" }, recoveryEnvelope: { nonce: "demo", ciphertext: "demo" }, updatedAt: null };
const renderPage = () => render(<MemoryRouter><SettingsPage /></MemoryRouter>);
const openPassword = async (user: ReturnType<typeof userEvent.setup>) => user.click(await screen.findByRole("button", { name: "Şifreyi değiştir" }));
const fillPassword = async (user: ReturnType<typeof userEvent.setup>, next = "Yeni-Sifre-2027!") => {
  await user.type(screen.getByLabelText("Mevcut şifre", { exact: true }), "Mevcut-Sifre-1!");
  await user.type(screen.getByLabelText("Yeni şifre", { exact: true }), next);
  await user.type(screen.getByLabelText("Yeni şifre tekrar", { exact: true }), next);
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.account.type = "personal"; mocks.account.vaultStatus = "unlocked";
  mocks.preferences.mockResolvedValue({}); mocks.profile.mockResolvedValue({});
  mocks.sessions.mockResolvedValue([current, other]); mocks.vault.mockResolvedValue(vault);
  mocks.prepare.mockResolvedValue({ currentAuthKey: "kw2.current", newAuthKey: "kw2.next", profile: vault });
  mocks.credentials.mockResolvedValue({ ok: true }); mocks.rotate.mockResolvedValue("DEMO-DEMO-DEMO-DEMO-DEMO-DEMO-DEMO-DEMO");
  mocks.confirm.mockResolvedValue(true); mocks.revoke.mockResolvedValue({ ok: true });
  mocks.revokeOthers.mockResolvedValue({ revokedCount: 1 }); mocks.refresh.mockResolvedValue(undefined);
  mocks.unlock.mockResolvedValue(undefined); mocks.upgrade.mockResolvedValue({ accountType: "company" });
});

describe("SettingsPage", () => {
  it("güvenliği önde açar, gerçek oturum sayısını ve kurtarma durumunu gösterir", async () => {
    renderPage();
    expect(screen.getByRole("button", { name: "Güvenlik" })).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByText("Etkin")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Oturumlar 2" })).toBeInTheDocument();
    expect(screen.queryByTestId("recovery-key")).not.toBeInTheDocument();
  });

  it("pano süresini sunucuya kaydeder ve uygulamadaki süreyi günceller", async () => {
    const user = userEvent.setup(); renderPage();
    await user.selectOptions(screen.getByLabelText("Kopyalanan değeri panodan temizle"), "60");
    await waitFor(() => expect(mocks.preferences).toHaveBeenCalledWith({ clipboardSeconds: 60 }));
    expect(mocks.setClipboard).toHaveBeenCalledWith(60);
  });

  it("kaydetme başarısızsa eski pano tercihini korur", async () => {
    mocks.preferences.mockRejectedValueOnce(new Error("Ayar kaydedilemedi."));
    const user = userEvent.setup(); renderPage();
    await user.selectOptions(screen.getByLabelText("Kopyalanan değeri panodan temizle"), "60");
    expect(await screen.findByRole("alert")).toHaveTextContent("Ayar kaydedilemedi.");
    expect(screen.getByLabelText("Kopyalanan değeri panodan temizle")).toHaveValue("30");
    expect(mocks.setClipboard).not.toHaveBeenCalled();
  });

  it("şifre değişiminde yeniden sarılmış profil ve türetilmiş authKey tek istekte gider", async () => {
    const user = userEvent.setup(); renderPage(); await openPassword(user); await fillPassword(user);
    await user.click(screen.getByRole("button", { name: "Şifreyi güncelle" }));
    await waitFor(() => expect(mocks.credentials).toHaveBeenCalledWith({ currentPassword: "kw2.current", newPassword: "kw2.next", vaultProfile: vault }));
    expect(mocks.prepare).toHaveBeenCalledWith({ currentPassword: "Mevcut-Sifre-1!", newPassword: "Yeni-Sifre-2027!" });
    await waitFor(() => expect(screen.queryByLabelText("Mevcut şifre", { exact: true })).not.toBeInTheDocument());
  });

  it("zayıf şifreyi sunucuya gitmeden reddeder", async () => {
    const user = userEvent.setup(); renderPage(); await openPassword(user); await fillPassword(user, "zayifsifre");
    await user.click(screen.getByRole("button", { name: "Şifreyi güncelle" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/büyük harf/i);
    expect(mocks.prepare).not.toHaveBeenCalled(); expect(mocks.credentials).not.toHaveBeenCalled();
  });

  it("yanlış mevcut şifreyle kasa profilini değiştirmez", async () => {
    mocks.prepare.mockRejectedValueOnce(new Error("Vault anahtarı geçersiz."));
    const user = userEvent.setup(); renderPage(); await openPassword(user); await fillPassword(user);
    await user.click(screen.getByRole("button", { name: "Şifreyi güncelle" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Mevcut şifre hatalı.");
    expect(mocks.credentials).not.toHaveBeenCalled();
  });

  it("kurtarma anahtarını şifreyle yeniler, saklama onayı olmadan kapatmaz", async () => {
    const user = userEvent.setup(); renderPage();
    await user.click(await screen.findByRole("button", { name: "Yeni anahtar oluştur" }));
    await user.type(screen.getByLabelText("Giriş şifren", { exact: true }), "Mevcut-Sifre-1!");
    await user.click(screen.getByRole("button", { name: "Yeni anahtarı üret" }));
    expect(await screen.findByTestId("recovery-key")).toHaveTextContent("DEMO-DEMO");
    expect(mocks.rotate).toHaveBeenCalledWith("Mevcut-Sifre-1!");
    const finish = screen.getByRole("button", { name: /Devam/i });
    expect(finish).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Kopyala" }));
    await user.click(screen.getByRole("checkbox", { name: /Kurtarma anahtarımı/i }));
    expect(finish).toBeEnabled();
    await user.click(finish);
    expect(screen.queryByTestId("recovery-key")).not.toBeInTheDocument();
  });

  it("kasa kilidi açık şifre formunu kapatır ve yeniden açıldığında parolaları temizler", async () => {
    const user = userEvent.setup(); renderPage(); await openPassword(user); await fillPassword(user);
    await act(async () => { invalidateVaultLifecycle(); });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await openPassword(user);
    expect(screen.getByLabelText("Mevcut şifre", { exact: true })).toHaveValue("");
    expect(screen.getByLabelText("Yeni şifre", { exact: true })).toHaveValue("");
    expect(screen.getByLabelText("Yeni şifre tekrar", { exact: true })).toHaveValue("");
  });

  it("kasa kilidi gösterilmiş kurtarma anahtarını kaldırır", async () => {
    const user = userEvent.setup(); renderPage();
    await user.click(await screen.findByRole("button", { name: "Yeni anahtar oluştur" }));
    await user.type(screen.getByLabelText("Giriş şifren", { exact: true }), "Mevcut-Sifre-1!");
    await user.click(screen.getByRole("button", { name: "Yeni anahtarı üret" }));
    expect(await screen.findByTestId("recovery-key")).toHaveTextContent("DEMO-DEMO");
    await act(async () => { invalidateVaultLifecycle(); });
    expect(screen.queryByTestId("recovery-key")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("kilitten sonra tamamlanan kurtarma üretimi anahtarı yeniden göstermez", async () => {
    let complete!: (value: string) => void;
    mocks.rotate.mockReturnValueOnce(new Promise<string>((resolve) => { complete = resolve; }));
    const user = userEvent.setup(); renderPage();
    await user.click(await screen.findByRole("button", { name: "Yeni anahtar oluştur" }));
    await user.type(screen.getByLabelText("Giriş şifren", { exact: true }), "Mevcut-Sifre-1!");
    await user.click(screen.getByRole("button", { name: "Yeni anahtarı üret" }));
    await act(async () => { invalidateVaultLifecycle(); complete("LATE-SYNTHETIC-RECOVERY-KEY"); });
    expect(screen.queryByTestId("recovery-key")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("kilitten sonra hazırlanan şifre değişimi sunucuya gönderilmez", async () => {
    let complete!: (value: { currentAuthKey: string; newAuthKey: string; profile: typeof vault }) => void;
    mocks.prepare.mockReturnValueOnce(new Promise((resolve) => { complete = resolve; }));
    const user = userEvent.setup(); renderPage(); await openPassword(user); await fillPassword(user);
    await user.click(screen.getByRole("button", { name: "Şifreyi güncelle" }));
    await act(async () => {
      invalidateVaultLifecycle();
      complete({ currentAuthKey: "kw2.current", newAuthKey: "kw2.next", profile: vault });
    });
    expect(mocks.credentials).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("kilit sırasında tamamlanan şifre isteği eski başarı durumunu yayımlamaz", async () => {
    let complete!: () => void;
    mocks.credentials.mockReturnValueOnce(new Promise<void>((resolve) => { complete = resolve; }));
    const user = userEvent.setup(); renderPage(); await openPassword(user); await fillPassword(user);
    await user.click(screen.getByRole("button", { name: "Şifreyi güncelle" }));
    await waitFor(() => expect(mocks.credentials).toHaveBeenCalledOnce());
    await act(async () => { invalidateVaultLifecycle(); complete(); });
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("kasa durumu okunamadığında eksik anahtar varmış gibi davranmaz", async () => {
    mocks.vault.mockRejectedValueOnce(new Error("Kasa durumu alınamadı."));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Kasa durumu alınamadı.");
    expect(screen.getByRole("button", { name: /anahtar oluştur/i })).toBeDisabled();
  });

  it("kilit tercihini bu cihaza yazar ve kasa manuel kilitlenir", async () => {
    const user = userEvent.setup(); renderPage();
    await user.selectOptions(screen.getByLabelText("Bu cihazda kasa kilidi"), "memory");
    expect(mocks.setMode).toHaveBeenCalledWith("memory");
    await user.click(screen.getByRole("button", { name: "Şimdi kilitle" }));
    expect(mocks.lock).toHaveBeenCalledOnce();
  });

  it("kilitli kasayı giriş şifresiyle açar", async () => {
    mocks.account.vaultStatus = "locked";
    const user = userEvent.setup(); renderPage();
    await user.click(screen.getByRole("button", { name: "Kilidi aç" }));
    await user.type(screen.getByLabelText("Giriş şifren", { exact: true }), "Mevcut-Sifre-1!");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Kilidi aç" }));
    await waitFor(() => expect(mocks.unlock).toHaveBeenCalledWith("Mevcut-Sifre-1!"));
    expect(mocks.credentials).not.toHaveBeenCalled();
  });

  it("bu oturumu işaretler, tekil sonlandırma iptal edilirse istek göndermez", async () => {
    mocks.confirm.mockResolvedValueOnce(false);
    const user = userEvent.setup(); renderPage();
    await user.click(await screen.findByRole("button", { name: "Oturumlar 2" }));
    const item = screen.getByText("Chrome on Windows").closest("li")!;
    expect(within(item).getByText("Bu oturum")).toBeInTheDocument();
    expect(within(item).queryByRole("button", { name: "Sonlandır" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sonlandır" }));
    expect(mocks.confirm).toHaveBeenCalled();
    expect(mocks.revoke).not.toHaveBeenCalled();
  });

  it("diğer oturumları kapatır ve sunucudan gelen sayıyı yeniler", async () => {
    mocks.revokeOthers.mockImplementation(async () => { mocks.sessions.mockResolvedValue([current]); return { revokedCount: 1 }; });
    const user = userEvent.setup(); renderPage();
    await user.click(await screen.findByRole("button", { name: "Oturumlar 2" }));
    await user.click(screen.getByRole("button", { name: "Diğer oturumları kapat" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Oturumlar 1" })).toBeInTheDocument());
    expect(mocks.revokeOthers).toHaveBeenCalledOnce();
    expect(screen.getByText("Yalnızca bu oturum açık.")).toBeInTheDocument();
  });

  it("mevcut oturum belirlenemiyorsa diğerlerini kapatma sözü vermez", async () => {
    mocks.sessions.mockResolvedValue([{ ...other }]);
    const user = userEvent.setup(); renderPage();
    await user.click(await screen.findByRole("button", { name: "Oturumlar 1" }));
    expect(screen.queryByRole("button", { name: "Diğer oturumları kapat" })).not.toBeInTheDocument();
  });

  it("oturum listesi hatasını boş listeyle karıştırmaz ve yeniden yükler", async () => {
    mocks.sessions.mockRejectedValueOnce(new Error("Oturumlar alınamadı."));
    const user = userEvent.setup(); renderPage();
    await user.click(within(screen.getByRole("group", { name: "Ayarlar bölümleri" })).getByRole("button", { name: /Oturumlar/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Oturumlar alınamadı.");
    expect(screen.queryByText("Aktif oturum bulunmuyor.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Yenile" }));
    expect(await screen.findByText("Chrome on Windows")).toBeInTheDocument();
  });

  it("profilde maskeleme tercihini ve görünen adı kaydeder", async () => {
    const user = userEvent.setup(); renderPage();
    await user.click(screen.getByRole("button", { name: "Profil" }));
    await user.clear(screen.getByLabelText("Ad soyad")); await user.type(screen.getByLabelText("Ad soyad"), "Deniz Yeni");
    await user.click(screen.getByRole("button", { name: "Değişiklikleri kaydet" }));
    await waitFor(() => expect(mocks.profile).toHaveBeenCalledWith({ displayName: "Deniz Yeni" }));
    await user.click(screen.getByRole("checkbox", { name: /Değerleri gizli göster/ }));
    await waitFor(() => expect(mocks.preferences).toHaveBeenCalledWith({ maskValues: false }));
  });

  it("ekip hesabına geçiş özelliğini profilde korur", async () => {
    const user = userEvent.setup(); renderPage(); await user.click(screen.getByRole("button", { name: "Profil" }));
    await user.click(screen.getByText("Ekiple çalışmaya başla"));
    await user.click(screen.getByRole("button", { name: "Ekip hesabına geç" }));
    await waitFor(() => expect(mocks.upgrade).toHaveBeenCalledOnce());
  });

  it("ekip hesabında yükseltme sunmaz", async () => {
    mocks.account.type = "company"; const user = userEvent.setup(); renderPage();
    await user.click(screen.getByRole("button", { name: "Profil" }));
    expect(screen.queryByText("Ekiple çalışmaya başla")).not.toBeInTheDocument();
  });
});

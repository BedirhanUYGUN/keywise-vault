import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPage } from "@features/settings/SettingsPage";

const mockUpdatePreferences = vi.fn();
const mockUpdateProfile = vi.fn();
const mockFetchSessions = vi.fn();
const mockRevokeSession = vi.fn();
const mockRevokeAllSessions = vi.fn();
const mockChangeCredentials = vi.fn();
const mockFetchVaultProfile = vi.fn();
const mockPrepareCredentialChange = vi.fn();
const mockRotateRecoveryKey = vi.fn();
const mockLockVaultNow = vi.fn();
const mockSetVaultLockMode = vi.fn();
const mockRefreshUser = vi.fn();
const mockSetClipboardSeconds = vi.fn();
const mockUpgradeAccount = vi.fn();
const hesapDurumu: { accountType?: string } = {};
const mockShowToast = vi.fn();
const mockConfirm = vi.fn();

vi.mock("@core/api/client", () => ({
  updatePreferences: (...args: unknown[]) => mockUpdatePreferences(...args),
  updateProfile: (...args: unknown[]) => mockUpdateProfile(...args),
  fetchSessions: (...args: unknown[]) => mockFetchSessions(...args),
  revokeSession: (...args: unknown[]) => mockRevokeSession(...args),
  revokeAllSessions: (...args: unknown[]) => mockRevokeAllSessions(...args),
  changeCredentials: (...args: unknown[]) => mockChangeCredentials(...args),
  fetchVaultProfile: (...args: unknown[]) => mockFetchVaultProfile(...args),
  upgradeAccountToCompany: (...args: unknown[]) => mockUpgradeAccount(...args),
  exportMyData: () => Promise.resolve({}),
  deleteMyAccount: () => Promise.resolve({ deleted: true, projects: 0, secrets: 0 }),
  fetchQuota: () =>
    Promise.resolve({
      plan: "free",
      planLabel: "Ücretsiz",
      members: { used: 1, limit: 1 },
      secrets: { used: 0, limit: 25 },
    }),
}));

vi.mock("@core/crypto/vaultSession", () => ({
  getVaultLockMode: () => "persist",
  setVaultLockMode: (...args: unknown[]) => mockSetVaultLockMode(...args),
  prepareCredentialChange: (...args: unknown[]) => mockPrepareCredentialChange(...args),
  rotateRecoveryKey: (...args: unknown[]) => mockRotateRecoveryKey(...args),
}));

vi.mock("qrcode", () => ({
  default: { toDataURL: () => Promise.resolve("data:image/png;base64,AAAA") },
}));

vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: "u1",
      email: "admin@test.com",
      name: "Admin",
      accountType: hesapDurumu.accountType,
      assignments: [],
      preferences: { maskValues: true },
    },
    refreshUser: (...args: unknown[]) => mockRefreshUser(...args),
    vaultStatus: "unlocked",
    lockVaultNow: (...args: unknown[]) => mockLockVaultNow(...args),
  }),
}));

vi.mock("@core/ui/AppUiContext", () => ({
  useAppUi: () => ({
    clipboardSeconds: 30,
    setClipboardSeconds: (...args: unknown[]) => mockSetClipboardSeconds(...args),
    showToast: (...args: unknown[]) => mockShowToast(...args),
    confirm: (...args: unknown[]) => mockConfirm(...args),
  }),
}));

describe("SettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdatePreferences.mockResolvedValue({});
    mockUpdateProfile.mockResolvedValue({});
    mockFetchSessions.mockResolvedValue([]);
    mockFetchVaultProfile.mockResolvedValue({
      configured: true,
      publicKey: { kty: "EC", crv: "P-256", x: "x", y: "y" },
      encryptedPrivateKey: {
        scheme: "zkn-v2",
        algorithm: "AES-256-GCM",
        nonce: "nonce",
        ciphertext: "ciphertext",
      },
      kdf: { name: "PBKDF2-SHA-256", iterations: 600000, salt: "salt" },
      recoveryEnvelope: {
        scheme: "zkn-v2",
        algorithm: "AES-256-GCM",
        nonce: "r-nonce",
        ciphertext: "r-ciphertext",
      },
      updatedAt: null,
    });
    mockPrepareCredentialChange.mockResolvedValue({
      currentAuthKey: "kw2.current",
      newAuthKey: "kw2.next",
      profile: {
        publicKey: { kty: "EC", crv: "P-256", x: "x", y: "y" },
        encryptedPrivateKey: { scheme: "zkn-v2", algorithm: "AES-256-GCM", nonce: "n2", ciphertext: "c2" },
        kdf: { name: "PBKDF2-SHA-256", iterations: 600000, salt: "salt" },
        recoveryEnvelope: { scheme: "zkn-v2", algorithm: "AES-256-GCM", nonce: "r-nonce", ciphertext: "r-ciphertext" },
      },
    });
    mockChangeCredentials.mockResolvedValue({ ok: true });
    mockRotateRecoveryKey.mockResolvedValue("ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ23-4567");
    mockConfirm.mockResolvedValue(true);
    mockRefreshUser.mockResolvedValue(undefined);
  });

  it("ayarlar kaydedilir", async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);

    // The preferences spinbutton is on the "Tercihler" tab — navigate there first
    await user.click(screen.getByRole("tab", { name: /Tercihler/i }));

    const numberInput = screen.getByRole("spinbutton");
    await user.clear(numberInput);
    await user.type(numberInput, "45");
    await user.click(screen.getByRole("button", { name: /Tercihleri Kaydet/i }));

    await waitFor(() => {
      expect(mockUpdatePreferences).toHaveBeenCalledWith({
        maskValues: true,
        clipboardSeconds: 45,
      });
      expect(mockSetClipboardSeconds).toHaveBeenCalledWith(45);
      expect(mockRefreshUser).toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith("Ayarlar kaydedildi", "success");
    });
  });

  it("sifre degisikliginde vault yeniden sarilir ve tek istekte gider", async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);

    await user.click(screen.getByRole("tab", { name: /Güvenlik/i }));
    await user.type(screen.getByLabelText(/^Mevcut Şifre$/i), "Mevcut-Sifre-1!");
    await user.type(screen.getByLabelText(/^Yeni Şifre$/i), "Yeni-Sifre-2027!");
    await user.type(screen.getByLabelText(/Yeni Şifre \(Tekrar\)/i), "Yeni-Sifre-2027!");
    await user.click(screen.getByRole("button", { name: /^Şifreyi Değiştir$/i }));

    await waitFor(() => {
      expect(mockPrepareCredentialChange).toHaveBeenCalledWith({
        currentPassword: "Mevcut-Sifre-1!",
        newPassword: "Yeni-Sifre-2027!",
      });
      expect(mockChangeCredentials).toHaveBeenCalledWith({
        currentPassword: "kw2.current",
        newPassword: "kw2.next",
        vaultProfile: expect.objectContaining({
          encryptedPrivateKey: expect.objectContaining({ scheme: "zkn-v2" }),
        }),
      });
      expect(mockShowToast).toHaveBeenCalledWith("Şifre değiştirildi. Vault erişiminiz korundu.", "success");
    });
  });

  it("zayif yeni sifreyi sunucuya gitmeden reddeder", async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);

    await user.click(screen.getByRole("tab", { name: /Güvenlik/i }));
    await user.type(screen.getByLabelText(/^Mevcut Şifre$/i), "Mevcut-Sifre-1!");
    await user.type(screen.getByLabelText(/^Yeni Şifre$/i), "zayifsifre");
    await user.type(screen.getByLabelText(/Yeni Şifre \(Tekrar\)/i), "zayifsifre");
    await user.click(screen.getByRole("button", { name: /^Şifreyi Değiştir$/i }));

    expect(await screen.findByText(/büyük harf/i)).toBeInTheDocument();
    expect(mockPrepareCredentialChange).not.toHaveBeenCalled();
    expect(mockChangeCredentials).not.toHaveBeenCalled();
  });

  it("yanlis mevcut sifreyi vault dogrulamasindan anlar", async () => {
    mockPrepareCredentialChange.mockRejectedValueOnce(new Error("Vault anahtarı geçersiz."));
    const user = userEvent.setup();
    render(<SettingsPage />);

    await user.click(screen.getByRole("tab", { name: /Güvenlik/i }));
    await user.type(screen.getByLabelText(/^Mevcut Şifre$/i), "Yanlis-Sifre-1!");
    await user.type(screen.getByLabelText(/^Yeni Şifre$/i), "Yeni-Sifre-2027!");
    await user.type(screen.getByLabelText(/Yeni Şifre \(Tekrar\)/i), "Yeni-Sifre-2027!");
    await user.click(screen.getByRole("button", { name: /^Şifreyi Değiştir$/i }));

    expect(await screen.findByText(/Mevcut şifre hatalı/i)).toBeInTheDocument();
    expect(mockChangeCredentials).not.toHaveBeenCalled();
  });

  it("kurtarma anahtarini sifreyle dogrulayip yeniler ve bir kez gosterir", async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);

    await user.click(screen.getByRole("tab", { name: /Güvenlik/i }));
    expect(await screen.findByText(/Kurtarma anahtarı var/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Kurtarma Anahtarını Yenile/i }));
    await user.type(screen.getByLabelText(/^Şifreniz$/i), "Mevcut-Sifre-1!");
    await user.click(screen.getByRole("button", { name: /Yeni Anahtar Üret/i }));

    await waitFor(() => {
      expect(mockRotateRecoveryKey).toHaveBeenCalledWith("Mevcut-Sifre-1!");
    });
    expect(await screen.findByTestId("recovery-key")).toHaveTextContent("ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ23-4567");
  });

  it("kilit modu degisimi vaultSession'a yazilir ve vault manuel kilitlenebilir", async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);

    await user.click(screen.getByRole("tab", { name: /Güvenlik/i }));
    await user.selectOptions(screen.getByLabelText(/kilit davranışı/i), "memory");
    expect(mockSetVaultLockMode).toHaveBeenCalledWith("memory");

    await user.click(screen.getByRole("button", { name: /Şimdi Kilitle/i }));
    expect(mockLockVaultNow).toHaveBeenCalledOnce();
  });
});

describe("SettingsPage — ekip hesabına geçiş", () => {
  beforeEach(() => {
    mockUpgradeAccount.mockReset();
    mockRefreshUser.mockReset();
    hesapDurumu.accountType = undefined;
  });

  it("bireysel hesaba geçiş kartı gösterilir", () => {
    render(<SettingsPage />);
    expect(screen.getByText("Ekiple çalışmaya başla")).toBeInTheDocument();
  });

  it("ekip hesabında kart gösterilmez", () => {
    hesapDurumu.accountType = "company";
    render(<SettingsPage />);
    expect(screen.queryByText("Ekiple çalışmaya başla")).not.toBeInTheDocument();
  });

  it("geçiş yapılınca oturum tazelenir", async () => {
    mockUpgradeAccount.mockResolvedValueOnce({ accountType: "company" });
    const user = userEvent.setup();
    render(<SettingsPage />);

    await user.click(screen.getByRole("button", { name: /Ekip hesabına geç/i }));

    await waitFor(() => {
      expect(mockUpgradeAccount).toHaveBeenCalled();
      // Nav'in ekip menusunu acabilmesi icin oturum bilgisi yenilenmeli.
      expect(mockRefreshUser).toHaveBeenCalled();
    });
  });
});

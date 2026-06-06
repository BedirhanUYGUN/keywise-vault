import { beforeEach, describe, expect, it, vi } from "vitest";
import { getProjectVaultKey, resetVaultSession } from "@core/crypto/vaultSession";

const mockFetchVaultProfile = vi.fn();
const mockSaveVaultProfile = vi.fn();
const mockFetchMyProjectVaultKey = vi.fn();
const mockSaveProjectVaultKey = vi.fn();
const mockFetchProjectVaultMembers = vi.fn();

vi.mock("@core/api/client", () => ({
  fetchVaultProfile: (...args: unknown[]) => mockFetchVaultProfile(...args),
  saveVaultProfile: (...args: unknown[]) => mockSaveVaultProfile(...args),
  fetchMyProjectVaultKey: (...args: unknown[]) => mockFetchMyProjectVaultKey(...args),
  saveProjectVaultKey: (...args: unknown[]) => mockSaveProjectVaultKey(...args),
  fetchProjectVaultMembers: (...args: unknown[]) => mockFetchProjectVaultMembers(...args),
}));

describe("vaultSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetVaultSession();
  });

  it("creates a vault profile and wraps a project key locally when the first project secret is created", async () => {
    mockFetchVaultProfile.mockResolvedValue({ configured: false });
    mockSaveVaultProfile.mockImplementation((payload) => Promise.resolve({ configured: true, ...payload }));
    mockFetchMyProjectVaultKey.mockRejectedValue({ status: 404 });
    mockSaveProjectVaultKey.mockImplementation((payload) =>
      Promise.resolve({
        projectId: payload.projectId,
        userId: payload.userId,
        encryptedProjectKey: payload.encryptedProjectKey,
        updatedAt: new Date().toISOString(),
      }),
    );

    const key = await getProjectVaultKey(
      { projectId: "p1", userId: "u1", allowCreate: true },
      () => "uzun ve gizli vault sifresi",
    );

    expect(key.type).toBe("secret");
    expect(mockSaveVaultProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        publicKey: expect.objectContaining({ kty: "EC", crv: "P-256" }),
        encryptedPrivateKey: expect.objectContaining({ algorithm: "AES-256-GCM" }),
      }),
    );
    expect(mockSaveProjectVaultKey).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: "p1",
        userId: "u1",
        encryptedProjectKey: expect.objectContaining({ algorithm: "ECDH-ES+A256GCM" }),
      }),
    );
  });

  it("does not create a new project key when another member already holds a wrapped key", async () => {
    mockFetchVaultProfile.mockResolvedValue({ configured: false });
    mockSaveVaultProfile.mockImplementation((payload) => Promise.resolve({ configured: true, ...payload }));
    mockFetchMyProjectVaultKey.mockRejectedValue({ status: 404 });
    mockFetchProjectVaultMembers.mockResolvedValue([
      { userId: "u1", hasProjectKey: false },
      { userId: "u2", hasProjectKey: true },
    ]);

    await expect(
      getProjectVaultKey(
        { projectId: "p1", userId: "u1", allowCreate: false },
        () => "uzun ve gizli vault sifresi",
      ),
    ).rejects.toThrow("Project vault key bulunamadi");

    expect(mockSaveProjectVaultKey).not.toHaveBeenCalled();
  });

  it("does not create a new project key when the user cannot list vault members", async () => {
    mockFetchVaultProfile.mockResolvedValue({ configured: false });
    mockSaveVaultProfile.mockImplementation((payload) => Promise.resolve({ configured: true, ...payload }));
    mockFetchMyProjectVaultKey.mockRejectedValue({ status: 404 });
    mockFetchProjectVaultMembers.mockRejectedValue({ status: 403 });

    await expect(
      getProjectVaultKey(
        { projectId: "p1", userId: "u1", allowCreate: false },
        () => "uzun ve gizli vault sifresi",
      ),
    ).rejects.toThrow("Project vault key bulunamadi");

    expect(mockSaveProjectVaultKey).not.toHaveBeenCalled();
  });

  it("bootstraps the first project key for a manager when no member holds a wrapped key (legacy project)", async () => {
    mockFetchVaultProfile.mockResolvedValue({ configured: false });
    mockSaveVaultProfile.mockImplementation((payload) => Promise.resolve({ configured: true, ...payload }));
    mockFetchMyProjectVaultKey.mockRejectedValue({ status: 404 });
    mockFetchProjectVaultMembers.mockResolvedValue([
      { userId: "u1", hasProjectKey: false },
    ]);
    mockSaveProjectVaultKey.mockImplementation((payload) =>
      Promise.resolve({
        projectId: payload.projectId,
        userId: payload.userId,
        encryptedProjectKey: payload.encryptedProjectKey,
        updatedAt: new Date().toISOString(),
      }),
    );

    const key = await getProjectVaultKey(
      { projectId: "p1", userId: "u1", allowCreate: false },
      () => "uzun ve gizli vault sifresi",
    );

    expect(key.type).toBe("secret");
    expect(mockFetchProjectVaultMembers).toHaveBeenCalledWith("p1");
    expect(mockSaveProjectVaultKey).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: "p1", userId: "u1" }),
    );
  });

  it("does not fall back to window.prompt when no UI prompt provider is supplied", async () => {
    const promptSpy = vi.spyOn(window, "prompt").mockReturnValue("should-not-run");

    await expect(
      getProjectVaultKey({ projectId: "p1", userId: "u1", allowCreate: false }),
    ).rejects.toThrow("Vault password prompt UI is not configured");

    expect(promptSpy).not.toHaveBeenCalled();
    promptSpy.mockRestore();
  });
});

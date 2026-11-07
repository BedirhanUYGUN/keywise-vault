import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Secret } from "@core/types";
import { emptyForm } from "@features/projects/components/SecretFormFields";
import { useSecretMutations } from "@features/projects/hooks/useSecretMutations";
import { useSecretDetailState } from "@features/projects/hooks/useSecretDetailState";

const { create, update, encrypt, projectKey } = vi.hoisted(() => ({
  create: vi.fn(), update: vi.fn(), encrypt: vi.fn(), projectKey: vi.fn(),
}));
vi.mock("@core/api/client", () => ({
  createProjectSecret: create, updateProjectSecret: update,
  deleteProjectSecret: vi.fn(), restoreSecretVersion: vi.fn(), fetchSecretVersions: vi.fn().mockResolvedValue([]),
}));
vi.mock("@core/crypto/vaultCrypto", () => ({ encryptSecretValue: encrypt }));
vi.mock("@core/crypto/vaultSession", () => ({ getProjectVaultKey: projectKey }));

const context = { description: "DNS kayıtlarını yalnız okur", permissions: ["dns:read"], resource: "example.com" };
const secret: Secret = {
  id: "s1", projectId: "p1", name: "Cloudflare DNS", keyName: "CLOUDFLARE_API_TOKEN", provider: "Cloudflare",
  type: "key", environment: "dev", tags: [], notes: "", valueMasked: "••", encryptionMode: "client",
  version: 1, updatedAt: "2026-10-24T10:00:00Z", updatedByName: null, lastCopiedAt: null, context,
};
const options = {
  userId: "u1", activeProject: { id: "p1", name: "Apollo", tags: [], keyCount: 1, prodAccess: true },
  activeEnv: "dev" as const, existingSecretCount: 1, requestVaultPassword: vi.fn(),
  showToast: vi.fn(), confirm: vi.fn().mockResolvedValue(true), onError: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  encrypt.mockResolvedValue({ scheme: "zkn-v1", algorithm: "AES-256-GCM", nonce: "n", ciphertext: "c" });
  projectKey.mockResolvedValue({});
});

describe("public context mutations", () => {
  it("izinleri ve sunucu proje satırlarını kaydetmeden temizler", async () => {
    const { result } = renderHook(() => useSecretMutations(options));
    await act(async () => { await result.current.editSecret(secret, {
      ...emptyForm, name: secret.name, keyName: secret.keyName, provider: secret.provider, type: "key",
      context: { permissions: [" dns:read", "", "dns:read", " deploy "], hostedProjects: [{ name: "  " }] },
    }); });
    expect(update.mock.calls[0][0].payload.context).toEqual({ permissions: ["dns:read", "deploy"], hostedProjects: [] });
  });

  it("sunucu proje yolu verilince proje adını da ister", async () => {
    const { result } = renderHook(() => useSecretMutations(options));
    await act(async () => { await result.current.editSecret(secret, {
      ...emptyForm, name: secret.name, keyName: secret.keyName, provider: secret.provider, type: "key",
      context: { hostedProjects: [{ name: "", path: "/srv/apollo" }] },
    }); });
    expect(update).not.toHaveBeenCalled();
    expect(options.onError).toHaveBeenLastCalledWith("Sunucudaki her proje için proje adı girin.");
  });

  it("kullanım amacını değeri yeniden şifrelemeden günceller", async () => {
    const { result } = renderHook(() => useSecretMutations(options));
    await act(async () => { await result.current.editSecret(secret, {
      ...emptyForm, name: secret.name, keyName: secret.keyName, provider: secret.provider, type: "key", context,
    }); });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ payload: expect.objectContaining({ context }) }));
    expect(update.mock.calls[0][0].payload.encryptedValue).toBeUndefined();
    expect(encrypt).not.toHaveBeenCalled();
    expect(projectKey).not.toHaveBeenCalled();
  });

  it("SSH kaydında yalnız sunucu adresini ve adını agent aramasına açar", async () => {
    const { result } = renderHook(() => useSecretMutations(options));
    await act(async () => { await result.current.createSecret({
      ...emptyForm, name: "A sunucusu", keyName: "SERVER_A", provider: "Hetzner", type: "ssh",
      fields: { host: "192.0.2.10", user: "root", password: "never-public", privateKey: "private-never-public" },
      context: { description: "Üretim", hostedProjects: [{ name: "Apollo", path: "/srv/apollo" }] },
    }); });
    expect(create).toHaveBeenCalled();
    const payload = create.mock.calls[0][0].payload;
    expect(payload.context).toEqual({
      description: "Üretim", hostedProjects: [{ name: "Apollo", path: "/srv/apollo" }],
      host: "192.0.2.10", serverName: "A sunucusu",
    });
    expect(JSON.stringify(payload.context)).not.toContain("never-public");
  });

  it("düzenlemeyi kaydın mevcut kullanım amacı ve sunucu bilgileriyle başlatır", async () => {
    const { result } = renderHook(() => useSecretDetailState({
      userId: "u1", selectedSecret: secret, open: false, requestVaultPassword: options.requestVaultPassword,
      showToast: options.showToast, onError: options.onError, onReload: vi.fn(),
    }));
    await waitFor(() => expect(result.current.editForm.context).toEqual(context));
    expect(result.current.editForm.value).toBe("");
    expect(result.current.editForm.fields).toEqual({});
  });
});

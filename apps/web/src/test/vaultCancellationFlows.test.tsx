import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { invalidateVaultLifecycle } from "@core/crypto/vaultLifecycle";
import { useSecretClipboard } from "@core/palette/useSecretClipboard";
import { useProjectTransfer } from "@features/projects/hooks/useProjectTransfer";
import { useSecretMutations } from "@features/projects/hooks/useSecretMutations";
import { upgradeLegacySecret } from "@core/secrets/upgradeLegacySecret";
import { readFileAsSecretValue } from "@core/secrets/fileSecret";
import { emptyForm } from "@features/projects/components/SecretFormFields";

const mocks = vi.hoisted(() => ({ reveal: vi.fn(), decrypt: vi.fn(), encrypt: vi.fn(), key: vi.fn(), copy: vi.fn(), list: vi.fn(), create: vi.fn(), legacy: vi.fn(), update: vi.fn() }));
vi.mock("@core/api/client", () => ({
  ApiError: class extends Error { status = 0; }, revealSecretValue: mocks.reveal, trackCopyEvent: vi.fn(),
  fetchProjectSecrets: mocks.list, createProjectSecret: mocks.create, updateProjectSecret: mocks.update,
  fetchLegacyUpgradeValue: mocks.legacy, deleteProjectSecret: vi.fn(), restoreSecretVersion: vi.fn(),
}));
vi.mock("@core/crypto/vaultSession", () => ({ getProjectVaultKey: mocks.key }));
vi.mock("@core/crypto/vaultCrypto", () => ({ decryptSecretValue: mocks.decrypt, encryptSecretValue: mocks.encrypt }));
vi.mock("@core/auth/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" } }) }));
vi.mock("@core/ui/AppUiContext", () => ({ useAppUi: () => ({ copyWithTimer: mocks.copy }) }));

const project = { id: "p", name: "Synthetic", tags: [], keyCount: 1, prodAccess: true };
const record = { id: "s", projectId: "p", keyName: "KEY", environment: "dev" as const, tags: [] };
const options = { userId: "u", activeProject: project, existingSecretCount: 1, requestVaultPassword: vi.fn(), showToast: vi.fn(), readSecretValue: vi.fn().mockResolvedValue("synthetic") };
function pending<T>() { let finish!: (value: T) => void; const promise = new Promise<T>((resolve) => { finish = resolve; }); return { promise, finish }; }

beforeEach(() => {
  vi.clearAllMocks();
  invalidateVaultLifecycle();
  mocks.key.mockResolvedValue({}); mocks.decrypt.mockResolvedValue("synthetic"); mocks.encrypt.mockResolvedValue({ ciphertext: "synthetic" });
  mocks.reveal.mockResolvedValue({ projectId: "p", encryptionMode: "client", encryptedValue: {} });
  mocks.legacy.mockResolvedValue({ value: "synthetic" }); mocks.create.mockResolvedValue({});
  mocks.list.mockResolvedValue({ items: [record], limit: 100, hasMore: false });
});

describe("all decrypted-data consumers stop at a lock", () => {
  it("cancels a palette clipboard copy after decrypt", async () => {
    const late = pending<string>(); mocks.decrypt.mockReturnValueOnce(late.promise);
    const { result } = renderHook(() => useSecretClipboard(vi.fn()));
    const copied = result.current.copyValue(record); void copied.catch(() => undefined);
    await waitFor(() => expect(mocks.decrypt).toHaveBeenCalled());
    invalidateVaultLifecycle(); late.finish("synthetic");
    await expect(copied).rejects.toThrow(/kilitl/);
    expect(mocks.copy).not.toHaveBeenCalled();
  });
  it("never returns a partial plaintext export after a lock", async () => {
    const late = pending<unknown>(); mocks.list.mockReturnValueOnce(late.promise);
    const { result } = renderHook(() => useProjectTransfer(options));
    const exported = result.current.buildClientSideExport({ scope: "current", env: "dev", format: "env" }); void exported.catch(() => undefined);
    invalidateVaultLifecycle(); late.finish({ items: [record], limit: 100, hasMore: false });
    await expect(exported).rejects.toThrow(/kilitl/);
    expect(options.readSecretValue).not.toHaveBeenCalled();
  });
  it("stops import after an in-flight committed write and reports the remaining count", async () => {
    const late = pending<unknown>(); mocks.create.mockReturnValueOnce(late.promise);
    const { result } = renderHook(() => useProjectTransfer(options));
    const imported = result.current.importEncryptedPairs({ environment: "dev", pairs: [{ key: "A", value: "synthetic" }, { key: "B", value: "synthetic" }], provider: "", type: "key", conflictStrategy: "skip", tags: [] });
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    invalidateVaultLifecycle(); late.finish({});
    await expect(imported).resolves.toMatchObject({ inserted: 1, failed: 1, total: 2 });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });
  it("does not send a mutation whose encryption completed after lock", async () => {
    const late = pending<unknown>(); mocks.encrypt.mockReturnValueOnce(late.promise);
    const { result } = renderHook(() => useSecretMutations({ ...options, activeEnv: "dev", confirm: vi.fn(), onError: vi.fn() }));
    let created!: Promise<boolean>;
    act(() => { created = result.current.createSecret({ ...emptyForm, name: "Synthetic", keyName: "SYNTHETIC", type: "key", value: "synthetic" }); });
    await waitFor(() => expect(mocks.encrypt).toHaveBeenCalled());
    invalidateVaultLifecycle();
    await act(async () => { late.finish({ ciphertext: "synthetic" }); await created; });
    expect(await created).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("does not upgrade a legacy plaintext returned after locking", async () => {
    const late = pending<{ value: string }>(); mocks.legacy.mockReturnValueOnce(late.promise);
    const upgraded = upgradeLegacySecret(record, "u"); void upgraded.catch(() => undefined);
    await waitFor(() => expect(mocks.legacy).toHaveBeenCalled());
    invalidateVaultLifecycle(); late.finish({ value: "synthetic" });
    await expect(upgraded).rejects.toThrow(/kilitl/);
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("does not repopulate a form from a file read completed after locking", async () => {
    const late = pending<ArrayBuffer>();
    const file = { name: "synthetic.txt", type: "text/plain", size: 1, arrayBuffer: () => late.promise } as File;
    const read = readFileAsSecretValue(file); void read.catch(() => undefined);
    invalidateVaultLifecycle(); late.finish(new Uint8Array([65]).buffer);
    await expect(read).rejects.toThrow(/kilitl/);
  });
});

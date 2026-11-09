import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { lockVault } from "@core/crypto/vaultSession";
import { useSecretReveal } from "@features/projects/hooks/useSecretReveal";
import { useSecretDetailState } from "@features/projects/hooks/useSecretDetailState";
import type { Secret } from "@core/types";

const mocks = vi.hoisted(() => ({ reveal: vi.fn(), decrypt: vi.fn(), projectKey: vi.fn(), copy: vi.fn(), error: vi.fn() }));
vi.mock("@core/api/client", () => ({ revealSecretValue: mocks.reveal, trackCopyEvent: vi.fn(), fetchSecretVersions: vi.fn().mockResolvedValue([]) }));
vi.mock("@core/crypto/vaultCrypto", () => ({ decryptSecretValue: mocks.decrypt, generateProjectVaultKey: vi.fn() }));
vi.mock("@core/crypto/vaultSession", async (importOriginal) => ({ ...await importOriginal<typeof import("@core/crypto/vaultSession")>(), getProjectVaultKey: mocks.projectKey }));

const secret: Secret = { id: "s", projectId: "p", name: "Synthetic", keyName: "SYNTHETIC", provider: "", type: "key", environment: "dev", tags: [], notes: "", valueMasked: "••", encryptionMode: "client", version: 1, updatedAt: "2026-11-09", updatedByName: null, lastCopiedAt: null };
const options = { userId: "u", selectedSecret: secret, modalOpen: true, maskValues: true, onError: mocks.error, copyWithTimer: mocks.copy };
beforeEach(() => {
  vi.clearAllMocks();
  lockVault();
  mocks.reveal.mockResolvedValue({ projectId: "p", encryptionMode: "client", encryptedValue: {} });
  mocks.projectKey.mockResolvedValue({});
  mocks.decrypt.mockResolvedValue("SYNTHETIC_PLAINTEXT");
});

describe("vault lock invalidates consuming UI state", () => {
  it("clears an already revealed detail value", async () => {
    const { result } = renderHook(() => useSecretReveal(options));
    await act(async () => { await result.current.toggleReveal(); });
    expect(result.current.revealedValue).toBe("SYNTHETIC_PLAINTEXT");
    act(() => lockVault());
    expect(result.current.revealedValue).toBeNull();
    expect(result.current.showPlainValue).toBe(false);
  });
  it("discards an asynchronous decrypt after locking", async () => {
    let finish!: (value: string) => void;
    mocks.decrypt.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => useSecretReveal(options));
    let pending!: Promise<void>;
    act(() => { pending = result.current.toggleReveal(); });
    await waitFor(() => expect(mocks.decrypt).toHaveBeenCalled());
    act(() => lockVault());
    await act(async () => { finish("SYNTHETIC_PLAINTEXT"); await pending; });
    expect(result.current.revealedValue).toBeNull();
    expect(result.current.showPlainValue).toBe(false);
  });
  it("does not copy a decrypt that completed after locking", async () => {
    let finish!: (value: string) => void;
    mocks.decrypt.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => useSecretReveal(options));
    let pending!: Promise<void>;
    act(() => { pending = result.current.copySecret(secret, "value"); });
    await waitFor(() => expect(mocks.decrypt).toHaveBeenCalled());
    act(() => lockVault());
    await act(async () => { finish("SYNTHETIC_PLAINTEXT"); await pending; });
    expect(mocks.copy).not.toHaveBeenCalled();
  });
  it("does not automatically reopen an unmasked detail after lock", async () => {
    const { result } = renderHook(() => useSecretReveal({ ...options, maskValues: false }));
    await waitFor(() => expect(result.current.showPlainValue).toBe(true));
    act(() => lockVault());
    await act(async () => { await Promise.resolve(); });
    expect(result.current.revealedValue).toBeNull();
    expect(mocks.reveal).toHaveBeenCalledTimes(1);
    expect(result.current.unlockPrompt).toBeNull();
  });
  it("clears editable plaintext including structured fields", () => {
    const { result } = renderHook(() => useSecretDetailState({ userId: "u", selectedSecret: secret, open: false,
      requestVaultPassword: vi.fn(), showToast: vi.fn(), onError: mocks.error, onReload: vi.fn() }));
    act(() => result.current.changeEditForm({ value: "SYNTHETIC_PLAINTEXT", fields: { password: "SYNTHETIC_PLAINTEXT" } }));
    act(() => lockVault());
    expect(result.current.editForm.value).toBe("");
    expect(result.current.editForm.fields).toEqual({});
  });
});

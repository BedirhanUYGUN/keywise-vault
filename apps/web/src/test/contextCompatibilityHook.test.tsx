import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Secret } from "@core/types";
import { emptyForm } from "@features/projects/components/SecretFormFields";
import { useSecretMutations } from "@features/projects/hooks/useSecretMutations";

const mocks = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }));
vi.mock("@core/api/client", () => ({ createProjectSecret: mocks.create, updateProjectSecret: mocks.update, deleteProjectSecret: vi.fn(), restoreSecretVersion: vi.fn() }));
vi.mock("@core/crypto/vaultCrypto", () => ({ encryptSecretValue: vi.fn().mockResolvedValue({ ciphertext: "synthetic" }) }));
vi.mock("@core/crypto/vaultSession", () => ({ getProjectVaultKey: vi.fn().mockResolvedValue({}) }));

const options = {
  userId: "u1", activeProject: { id: "infra", name: "Infra", tags: [], keyCount: 1, prodAccess: true },
  activeEnv: "dev" as const, existingSecretCount: 1, requestVaultPassword: vi.fn(), showToast: vi.fn(),
  confirm: vi.fn(), onError: vi.fn(),
};
const sshForm = { ...emptyForm, name: "Server A", keyName: "SERVER_A", provider: "VPS", type: "ssh", fields: { host: "203.0.113.7", user: "deploy", privateKey: "synthetic-private-key" } };
const oldSecret = { id: "synthetic-id", projectId: "infra", type: "ssh", keyName: "SERVER_A", name: "Server A" } as Secret;

describe("automatic context origin", () => {
  beforeEach(() => vi.clearAllMocks());
  it("marks only generated SSH create metadata as automatic", async () => {
    const { result } = renderHook(() => useSecretMutations(options));
    await act(async () => { await result.current.createSecret(sshForm); });
    expect(mocks.create.mock.calls[0][0].contextIsAutomatic).toBe(true);
  });
  it("does not mark explicitly supplied create metadata as automatic", async () => {
    const { result } = renderHook(() => useSecretMutations(options));
    await act(async () => { await result.current.createSecret({ ...sshForm, context: { description: "Production" } }); });
    expect(mocks.create.mock.calls[0][0].contextIsAutomatic).toBe(false);
  });
  it("allows automatic context omission when editing a legacy SSH record without touching context", async () => {
    const { result } = renderHook(() => useSecretMutations(options));
    await act(async () => { await result.current.editSecret(oldSecret, sshForm); });
    expect(mocks.update.mock.calls[0][0].contextIsAutomatic).toBe(true);
  });
  it("preserves an explicit empty context clear on update", async () => {
    const { result } = renderHook(() => useSecretMutations(options));
    await act(async () => { await result.current.editSecret(oldSecret, { ...sshForm, fields: {}, context: {} }); });
    expect(mocks.update.mock.calls[0][0].contextIsAutomatic).toBe(false);
    expect(mocks.update.mock.calls[0][0].payload.context).toEqual({});
  });
  it("preserves an explicit context clear when replacing SSH credentials", async () => {
    const { result } = renderHook(() => useSecretMutations(options));
    await act(async () => { await result.current.editSecret(oldSecret, { ...sshForm, context: {} }); });
    expect(mocks.update.mock.calls[0][0].contextIsAutomatic).toBe(false);
    expect(mocks.update.mock.calls[0][0].payload.context).toEqual({});
    expect(mocks.update.mock.calls[0][0].payload.encryptedValue).toBeTruthy();
  });
  it("does not repopulate public fields explicitly emptied in the UI during SSH replacement", async () => {
    const context = { host: "", serverName: "", description: "", permissions: [] };
    const { result } = renderHook(() => useSecretMutations(options));
    await act(async () => { await result.current.editSecret(oldSecret, { ...sshForm, context }); });
    expect(mocks.update.mock.calls[0][0].contextIsAutomatic).toBe(false);
    expect(mocks.update.mock.calls[0][0].payload.context).toEqual(context);
    expect(mocks.update.mock.calls[0][0].payload.encryptedValue).toBeTruthy();
  });
});

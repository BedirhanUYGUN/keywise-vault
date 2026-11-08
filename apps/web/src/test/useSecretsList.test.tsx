import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SECRETS_CHANGED_EVENT } from "@core/secrets/secretEvents";
import type { Secret } from "@core/types";
import { useSecretsList } from "@features/projects/hooks/useSecretsList";

const { fetchSecrets, searchSecrets } = vi.hoisted(() => ({ fetchSecrets: vi.fn(), searchSecrets: vi.fn() }));
vi.mock("@core/api/client", () => ({ fetchProjectSecrets: fetchSecrets, searchSecrets }));

const record: Secret = {
  id: "s1", projectId: "project-one", name: "Test token", keyName: "TEST_TOKEN", provider: "Cloudflare",
  type: "token", environment: "dev", version: 1, valueMasked: "********", encryptionMode: "client",
  updatedAt: "2026-10-24T12:00:00Z", tags: [], notes: "", updatedByName: null, lastCopiedAt: null,
};
const page = (items: Secret[], total = items.length, offset = 0) => ({ items, total, offset, limit: 20, hasMore: total > offset + items.length });
const params = { userId: "user-one", projectId: "project-one", env: "dev" as const, providerFilter: "all", tagFilter: "all", typeFilter: "all" };
const changed = () => act(() => { window.dispatchEvent(new Event(SECRETS_CHANGED_EVENT)); });

beforeEach(() => { vi.clearAllMocks(); fetchSecrets.mockResolvedValue(page([])); });

describe("project secrets mutation refresh", () => {
  it("tüm ortamlarda aramayı sunucuya proje ve filtreleriyle gönderir", async () => {
    searchSecrets.mockResolvedValue(page([record], 30));
    const { result } = renderHook(() => useSecretsList({ ...params, env: "all", query: "token", providerFilter: "Cloudflare" }));
    await waitFor(() => expect(searchSecrets).toHaveBeenCalledWith(expect.objectContaining({
      query: "token", project: "project-one", environment: undefined, provider: "Cloudflare", offset: 0, limit: 20,
    })));
    await waitFor(() => expect(result.current.secretPage.total).toBe(30));
    expect(fetchSecrets).not.toHaveBeenCalled();
  });

  it("tüm ortamlar seçildiğinde ortam filtresi göndermez", async () => {
    renderHook(() => useSecretsList({ ...params, env: "all" }));
    await waitFor(() => expect(fetchSecrets).toHaveBeenCalledWith(expect.objectContaining({ env: undefined })));
  });
  it("shows a newly saved palette record without changing the selected project", async () => {
    const { result } = renderHook(() => useSecretsList(params));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.secretPage.total).toBe(0);
    fetchSecrets.mockResolvedValue(page([record]));
    changed();
    await waitFor(() => expect(result.current.visibleSecrets).toEqual([record]));
    expect(result.current.secretPage.total).toBe(1);
  });

  it("refreshes the current page and preserves active filters", async () => {
    fetchSecrets.mockImplementation(async (query) => page([record], 41, query.offset));
    const scoped = { ...params, providerFilter: "Cloudflare", tagFilter: "infra", typeFilter: "token" };
    const { result } = renderHook(() => useSecretsList(scoped));
    await waitFor(() => expect(result.current.secretPage.total).toBe(41));
    act(() => result.current.setPageOffset(20));
    await waitFor(() => expect(result.current.secretPage.offset).toBe(20));
    fetchSecrets.mockClear();
    changed();
    await waitFor(() => expect(fetchSecrets).toHaveBeenCalledOnce());
    expect(fetchSecrets).toHaveBeenCalledWith(expect.objectContaining({
      projectId: "project-one", env: "dev", provider: "Cloudflare", tag: "infra", type: "token", offset: 20,
    }));
    expect(result.current.pageOffset).toBe(20);
  });

  it("uses the latest project after navigation and removes its listener on unmount", async () => {
    const { result, rerender, unmount } = renderHook((value) => useSecretsList(value), { initialProps: params });
    await waitFor(() => expect(result.current.loading).toBe(false));
    rerender({ ...params, projectId: "project-two" });
    await waitFor(() => expect(fetchSecrets).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: "project-two" })));
    fetchSecrets.mockClear();
    changed();
    await waitFor(() => expect(fetchSecrets).toHaveBeenCalledOnce());
    expect(fetchSecrets).toHaveBeenCalledWith(expect.objectContaining({ projectId: "project-two" }));
    unmount();
    fetchSecrets.mockClear();
    changed();
    expect(fetchSecrets).not.toHaveBeenCalled();
  });

  it("does not let an earlier response erase a just-saved record", async () => {
    let finishEarlier!: (value: ReturnType<typeof page>) => void;
    fetchSecrets.mockImplementationOnce(() => new Promise((resolve) => { finishEarlier = resolve; }));
    const { result } = renderHook(() => useSecretsList(params));
    await waitFor(() => expect(result.current.loading).toBe(true));
    fetchSecrets.mockResolvedValue(page([record]));
    changed();
    await waitFor(() => expect(result.current.visibleSecrets).toEqual([record]));
    await act(async () => { finishEarlier(page([])); });
    expect(result.current.visibleSecrets).toEqual([record]);
    expect(result.current.secretPage.total).toBe(1);
  });

  it("does not fetch when there is no authenticated user or selected project", () => {
    const { unmount } = renderHook(() => useSecretsList({ ...params, userId: undefined }));
    changed();
    unmount();
    renderHook(() => useSecretsList({ ...params, projectId: undefined }));
    changed();
    expect(fetchSecrets).not.toHaveBeenCalled();
  });
});

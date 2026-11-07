import { EventEmitter } from "node:events";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { encryptSecretValue } from "@keywise/crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  reveal: vi.fn(), trackCopy: vi.fn(), getProjectKey: vi.fn(), write: vi.fn(), spawn: vi.fn(),
}));
vi.mock("node:child_process", () => ({ spawn: mocks.spawn }));
vi.mock("clipboardy", () => ({ default: { write: mocks.write } }));
vi.mock("../src/api.js", () => ({ api: { reveal: mocks.reveal, trackCopy: mocks.trackCopy } }));
vi.mock("../src/vault.js", () => ({ getProjectKey: mocks.getProjectKey }));

import { copySecretToClipboard } from "../src/secrets.js";

const value = "public-synthetic-clipboard-unit-value";
const record = {
  id: "clipboard-record", projectId: "clipboard-project", keyName: "CLIPBOARD_TEST",
  name: "Clipboard test", provider: "", type: "token", environment: "dev" as const,
  encryptionMode: "client" as const, updatedAt: "2026-10-25", tags: [],
};

function worker() {
  const child = new EventEmitter() as EventEmitter & { unref: ReturnType<typeof vi.fn> };
  child.unref = vi.fn();
  // Observe process failures without an unhandled EventEmitter error in the test host.
  child.on("error", () => {});
  return child;
}

/** Execute the production worker body, substituting only its clipboard adapter.
 * A controlled clock reproduces cold module loading without accessing an OS clipboard.
 */
async function executeWorker(script: string, importDelayMs: number) {
  let now = Date.now();
  const calls: { at: number; value: string }[] = [];
  const timers: { at: number; callback: () => unknown }[] = [];
  const loadClipboard = async () => {
    now += importDelayMs;
    return { default: { write: async (next: string) => { calls.push({ at: now, value: next }); } } };
  };
  const setTimer = (callback: () => unknown, delay: number) => {
    timers.push({ at: now + delay, callback });
    return 0;
  };
  const source = script.replace('import("clipboardy")', "loadClipboard()");
  if (source === script || /\bimport\s*\(/.test(source)) {
    throw new Error("Worker adapter changed; refusing to execute any real clipboard import in this unit test.");
  }
  const run = new Function("loadClipboard", "setTimeout", "Date", "process",
    `return (async () => { ${source} })();`);
  await run(loadClipboard, setTimer, { now: () => now }, { exitCode: 0 });
  while (timers.length) {
    const timer = timers.shift()!;
    now = timer.at;
    await timer.callback();
  }
  return calls;
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-25T00:00:00Z"));
  const projectKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  mocks.getProjectKey.mockResolvedValue(projectKey);
  mocks.reveal.mockResolvedValue({ encryptionMode: "client", encryptedValue: await encryptSecretValue(value, projectKey) });
  mocks.write.mockResolvedValue(undefined);
  mocks.trackCopy.mockResolvedValue(undefined);
  mocks.spawn.mockImplementation(() => {
    const child = worker();
    queueMicrotask(() => child.emit("spawn"));
    return child;
  });
});

afterEach(() => { vi.useRealTimers(); });

describe("detached clipboard expiry", () => {
  it.each([0, 8000, 40000])("counts %i ms adapter import time toward the existing expiry", async (importDelayMs) => {
    const copiedAt = Date.now();
    await copySecretToClipboard(record, 30);
    expect(mocks.write).toHaveBeenCalledWith(value);
    const args = mocks.spawn.mock.calls[0][1] as string[];
    const script = args[args.indexOf("-e") + 1];
    const writes = await executeWorker(script, importDelayMs);
    expect(writes).toEqual([{ at: copiedAt + Math.max(30_000, importDelayMs), value: "" }]);
  });

  it("does not pass the copied secret to the detached process and uses a filesystem cwd", async () => {
    await copySecretToClipboard(record, 30);
    const [command, args, options] = mocks.spawn.mock.calls[0];
    expect(command).toBe(process.execPath);
    expect(JSON.stringify([args, options])).not.toContain(value);
    expect(options).toEqual({ detached: true, stdio: "ignore", cwd: path.dirname(fileURLToPath(new URL("../src/secrets.ts", import.meta.url))) });
  });

  it("does not launch a clearing process when expiry is disabled", async () => {
    await copySecretToClipboard(record, 0);
    expect(mocks.write).toHaveBeenCalledWith(value);
    expect(mocks.spawn).not.toHaveBeenCalled();
  });

  it("reports a fixed error if a clearing process cannot be launched", async () => {
    mocks.spawn.mockImplementation(() => { throw new Error("raw process detail with synthetic private data"); });
    await expect(copySecretToClipboard(record, 30)).rejects.toThrow("Pano temizleme işlemi başlatılamadı.");
    expect(mocks.write.mock.calls).toEqual([[value], [""]]);
  });

  it("handles asynchronous clearing-process launch errors without exposing their details", async () => {
    mocks.spawn.mockImplementation(() => {
      const child = worker();
      queueMicrotask(() => child.emit("error", new Error("raw asynchronous process detail")));
      return child;
    });
    await expect(copySecretToClipboard(record, 30)).rejects.toThrow("Pano temizleme işlemi başlatılamadı.");
    expect(mocks.write.mock.calls).toEqual([[value], [""]]);
  });
});

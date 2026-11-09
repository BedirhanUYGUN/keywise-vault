import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { encodeStructuredSecret, encryptSecretValue } from "@keywise/crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ reveal: vi.fn(), getProjectKey: vi.fn(), spawn: vi.fn() }));
vi.mock("../src/api.js", () => ({ api: { reveal: mocks.reveal, trackCopy: vi.fn().mockResolvedValue(undefined) } }));
vi.mock("../src/vault.js", () => ({ getProjectKey: mocks.getProjectKey }));
vi.mock("../src/config.js", () => ({ readConfig: () => ({}) }));
vi.mock("node:child_process", () => ({ spawn: mocks.spawn }));

import { openSshSession, writeSecretFile } from "../src/secrets.js";

const record = { id: "synthetic", projectId: "test", name: "Synthetic", provider: "", type: "ssh", environment: "dev" as const,
  keyName: "SYNTHETIC", encryptionMode: "client" as const, updatedAt: "2026-11-09", tags: [] };
let directory: string;
let sandbox: string;
let key: CryptoKey;

async function value(plaintext: string) {
  mocks.reveal.mockResolvedValue({ projectId: "test", encryptionMode: "client", encryptedValue: await encryptSecretValue(plaintext, key) });
}

beforeEach(async () => {
  vi.clearAllMocks();
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "kw-output-boundary-"));
  directory = path.join(sandbox, "output");
  fs.mkdirSync(directory);
  key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  mocks.getProjectKey.mockResolvedValue(key);
  mocks.spawn.mockImplementation(() => {
    const child = new EventEmitter();
    queueMicrotask(() => child.emit("close", 0));
    return child;
  });
});

afterEach(() => {
  if (path.dirname(sandbox) === path.resolve(os.tmpdir()) && path.basename(sandbox).startsWith("kw-output-boundary-")) {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

describe("untrusted SSH record consumption", () => {
  it.each([
    { user: "-oProxyCommand=synthetic", host: "example.test", port: "22" },
    { user: "deploy", host: "-oProxyCommand=synthetic", port: "22" },
    { user: "deploy", host: "example.test\nOther", port: "22" },
    { user: "deploy", host: "example.test", port: "22 -oX" },
    { user: "deploy", host: "example.test", port: "0" },
    { user: "deploy", host: "example.test", port: "65536" },
  ])("rejects invalid destination fields before spawning: %j", async (fields) => {
    await value(encodeStructuredSecret("ssh", { ...fields, privateKey: "SYNTHETIC-KEY" }));
    await expect(openSshSession(record, { remoteCommand: ["hostname"], discardOutput: true })).rejects.toThrow(/SSH|geçersiz/i);
    expect(mocks.spawn).not.toHaveBeenCalled();
  });

  it.each(["server.example.test", "prod_server", "192.0.2.10", "2001:db8::10", "[2001:db8::10]"])("preserves legitimate host %s and separates options", async (host) => {
    await value(encodeStructuredSecret("ssh", { host, user: "deploy-user", port: "2222", privateKey: "SYNTHETIC-KEY" }));
    await expect(openSshSession(record, { remoteCommand: ["hostname"], discardOutput: true })).resolves.toMatchObject({ exitCode: 0 });
    const args = mocks.spawn.mock.calls[0][1] as string[];
    expect(args).toContain("--");
    expect(args.slice(args.indexOf("--") + 1)).toEqual([host.replace(/^\[|\]$/g, ""), "hostname"]);
    expect(args.slice(0, 4)).toEqual(["-p", "2222", "-l", "deploy-user"]);
    expect(mocks.spawn.mock.calls[0][2]).toEqual({ stdio: "ignore" });
  });
});

describe("file secret output boundary", () => {
  const file = (name: string) => JSON.stringify({ kw: "kw.file/v1", name, mime: "text/plain", size: 9, data: Buffer.from("synthetic").toString("base64") });
  it.each(["../escape.txt", "..\\escape.txt", "C:\\escape.txt", "//server/share/file", "file:stream", ".", "..", "file\u0000.txt"])("rejects unsafe stored filename %s", async (name) => {
    await value(file(name));
    await expect(writeSecretFile({ ...record, type: "file" }, directory)).rejects.toThrow(/dosya|geçersiz/i);
    expect(fs.readdirSync(directory)).toEqual([]);
  });

  it("creates a valid file and never overwrites without explicit intent", async () => {
    await value(file("credential.txt"));
    const output = path.join(directory, "credential.txt");
    await writeSecretFile({ ...record, type: "file" }, directory);
    expect(fs.readFileSync(output, "utf8")).toBe("synthetic");
    fs.writeFileSync(output, "existing");
    await expect(writeSecretFile({ ...record, type: "file" }, directory)).rejects.toThrow(/mevcut|üzerine/i);
    expect(fs.readFileSync(output, "utf8")).toBe("existing");
  });

  it("preserves an explicit filename and supports explicit overwrite", async () => {
    await value(file("source.txt"));
    const output = path.join(directory, "selected.txt");
    fs.writeFileSync(output, "existing");
    await writeSecretFile({ ...record, type: "file" }, output, { overwrite: true });
    expect(fs.readFileSync(output, "utf8")).toBe("synthetic");
    expect(fs.existsSync(path.join(directory, "source.txt"))).toBe(false);
  });
});

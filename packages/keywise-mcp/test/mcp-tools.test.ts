/**
 * Sifir-gorunurluk regresyonu: MCP katmani plaintext'e ulasan hicbir fonksiyonu
 * import etmemeli ve arac adlari "deger dondurme" ima etmemeli.
 * (bkz. memory keywise-mcp-zero-visibility, README "Sifir-gorunurluk kurali")
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = (f: string) => readFileSync(path.resolve(__dirname, "..", "src", f), "utf8");

describe("MCP zero-visibility", () => {
  it("mcp.ts never imports a plaintext-returning function", () => {
    const mcp = src("mcp.ts");
    expect(mcp).not.toMatch(/readValueForTerminal/);
    expect(mcp).not.toMatch(/\breadValue\b/);
    expect(mcp).not.toMatch(/decryptSecretValue/);
    expect(mcp).not.toMatch(/api\.reveal/);
  });

  it("secrets.ts keeps readValue module-private and only exposes it for the terminal path", () => {
    const secrets = src("secrets.ts");
    expect(secrets).toMatch(/^async function readValue\(/m); // export edilmemis
    expect(secrets).not.toMatch(/export async function readValue\(/);
    expect(secrets).toMatch(/export async function readValueForTerminal\(/);
  });

  it("registered tool names do not suggest returning secret values", () => {
    const mcp = src("mcp.ts");
    const names = [...mcp.matchAll(/registerTool\(\s*"([a-z_]+)"/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThanOrEqual(5);
    for (const name of names) {
      expect(name).not.toMatch(/get_value|reveal|read_secret|show_secret|print/);
    }
    expect(names).toEqual(
      expect.arrayContaining([
        "keywise_status",
        "keywise_list_keys",
        "keywise_write_env",
        "keywise_run",
        "keywise_copy_to_clipboard",
        "keywise_describe_key",
        "keywise_add_key_from_clipboard",
        "keywise_add_structured_key_from_clipboard",
        "keywise_add_file_secret",
        "keywise_write_secret_file",
        "keywise_ssh_run",
      ]),
    );
  });

  it("describe_key only reports field names, never values", () => {
    const mcp = src("mcp.ts");
    const block = mcp.slice(mcp.indexOf('"keywise_describe_key"'));
    const body = block.slice(0, block.indexOf("server.registerTool") > 0 ? block.indexOf("server.registerTool") : block.length);
    expect(body).toMatch(/describeSecret\(/);
    expect(body).not.toMatch(/\.value/);
  });

  it("secrets.ts keeps the derived-output helpers away from returning plaintext", () => {
    const secrets = src("secrets.ts");
    // Alan secimi ve SSH/DSN yardimcilari modul icinde kalir; disari yalnizca
    // ad/host/veritabani gibi gizli olmayan baglam cikar.
    expect(secrets).toMatch(/^async function readFieldValue\(/m);
    expect(secrets).not.toMatch(/export async function readFieldValue\(/);
    expect(secrets).toMatch(/export async function describeSecret\(/);
  });

  it("structured add never accepts a secret field as an argument", () => {
    const mcp = src("mcp.ts");
    const block = mcp.slice(mcp.indexOf('"keywise_add_structured_key_from_clipboard"'));
    const schema = block.slice(0, block.indexOf("async ("));
    // Gizli deger yalnizca panodan gelir; sema `password`/`value` alani tasimaz.
    expect(schema).not.toMatch(/password:\s*z\./);
    expect(schema).not.toMatch(/value:\s*z\./);
    expect(schema).toMatch(/secret_field/);

    const secrets = src("secrets.ts");
    // Gizli alan argumanlari sunucu tarafinda da suzulur.
    expect(secrets).toMatch(/allowSecretFields/);
    expect(secrets).toMatch(/secretKeys\.has\(key\) && !params\.allowSecretFields/);
  });

  it("describe exposes only schema-public fields, never secret values", () => {
    const mcp = src("mcp.ts");
    const block = mcp.slice(mcp.indexOf('"keywise_describe_key"'));
    const body = block.slice(0, block.indexOf('server.registerTool', 10));
    // Gizli/gizli-olmayan ayrimi semadan gelir; burada ham `fields` kullanilmaz.
    expect(body).toMatch(/publicFields/);
    expect(body).toMatch(/secretFields/);
    expect(body).not.toMatch(/d\.fields/);

    const secrets = src("secrets.ts");
    expect(secrets).toMatch(/publicStructuredFields\(/);
  });

  it("ssh_run returns only status through the agent execution boundary", () => {
    const mcp = src("mcp.ts");
    const block = mcp.slice(mcp.indexOf('"keywise_ssh_run"'));
    const body = block.slice(0, block.indexOf('server.registerTool', 10));
    expect(body).toMatch(/sshForAgent\(/);
    expect(body).not.toMatch(/r\.output/);
    expect(src("agentExecution.ts")).toMatch(/discardOutput: true/);
    // Anahtar/parola alanlarina bu katmanda hic dokunulmaz.
    expect(body).not.toMatch(/privateKey|password/);
  });

  it("file tools return only path and size, never content", () => {
    const mcp = src("mcp.ts");
    const block = mcp.slice(mcp.indexOf('"keywise_write_secret_file"'));
    expect(block).toMatch(/writeSecretFile\(/);
    expect(block).not.toMatch(/\.data/);
  });

  it("add_key takes the value from the clipboard, never from the model's arguments", () => {
    const mcp = src("mcp.ts");
    const block = mcp.slice(mcp.indexOf('"keywise_add_key_from_clipboard"'));
    const schema = block.slice(0, block.indexOf("async ("));
    expect(schema).not.toMatch(/value:\s*z\./);
    expect(block).toMatch(/readClipboard\(\)/);
  });
});

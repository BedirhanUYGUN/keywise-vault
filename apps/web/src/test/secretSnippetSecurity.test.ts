import { describe, expect, it } from "vitest";
import { formatSecretSnippet } from "@features/projects/secretShared";

describe("generated secret literals", () => {
  const value = 'synthetic"; injected(); //\n\\line\u0000\u2028';
  it("encodes Node values and property names as literals", () => {
    const process = { env: {} as Record<string, string> };
    let injected = false;
    const source = formatSecretSnippet("ODD-KEY", value, "node");
    // Execute only our synthetic generated assignment in a minimal test scope.
    new Function("process", "injected", source)(process, () => { injected = true; });
    expect(process.env["ODD-KEY"]).toBe(value);
    expect(injected).toBe(false);
  });
  it("encodes Python quote, newline and control characters", () => {
    const source = formatSecretSnippet("API_KEY", value, "python");
    expect(source).toBe(`API_KEY = ${JSON.stringify(value).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")}`);
    expect(source.split("\n")).toHaveLength(1);
  });
  it.each(["bad-key", "class", "a.b", "x;injected()"])("rejects invalid Python identifier %s", (key) => {
    expect(() => formatSecretSnippet(key, "synthetic", "python")).toThrow(/Python|değişken/i);
  });
  it("preserves JSON serialization and a plain value", () => {
    expect(JSON.parse(formatSecretSnippet("ODD-KEY", value, "json"))).toEqual({ "ODD-KEY": value });
    expect(formatSecretSnippet("API_KEY", value, "value")).toBe(value);
  });
});

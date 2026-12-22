import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * CSP regresyon testi (ADR-009 sertlestirme). Vault anahtari tarayicida
 * durdugu icin tek gercek tehdit XSS'tir; bu test inline script / handler
 * sizmasini ve nginx CSP direktiflerinin gevsemesini build'de yakalar.
 */
const webRoot = path.resolve(__dirname, "../..");

describe("security headers & markup", () => {
  it("index.html contains no inline scripts, inline handlers or external script hosts", () => {
    const html = readFileSync(path.join(webRoot, "index.html"), "utf8");
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const [tag, body] of scripts) {
      expect(body.trim(), `inline script found: ${tag}`).toBe("");
      expect(tag).toMatch(/\ssrc="\/[^"]+"/);
    }
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/javascript:/i);
    expect(html).not.toMatch(/https?:\/\/[^"' ]+\.(js|css)/i);
  });

  it("nginx CSP keeps the hardened directives", () => {
    const nginx = readFileSync(path.join(webRoot, "nginx-security-headers.conf"), "utf8");
    const cspLine = nginx.split("\n").find((line) => line.includes("Content-Security-Policy"));
    expect(cspLine).toBeDefined();
    const csp = cspLine as string;

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("connect-src 'self'");
    // script-src icinde unsafe-inline / unsafe-eval / dis host olmamali.
    const scriptSrc = /script-src ([^;]*)/.exec(csp)?.[1] ?? "";
    expect(scriptSrc).not.toContain("unsafe-inline");
    expect(scriptSrc).not.toContain("unsafe-eval");
    expect(scriptSrc).not.toMatch(/https?:/);

    expect(nginx).toContain('X-Frame-Options "DENY"');
    expect(nginx).toContain('X-Content-Type-Options "nosniff"');
    expect(nginx).toContain('Referrer-Policy "no-referrer"');
  });

  it("every nginx block that defines add_header also includes the security headers", () => {
    // nginx, kendi add_header'i olan bir location'da ustten gelenlerin tamamini dusurur.
    const nginx = readFileSync(path.join(webRoot, "nginx.conf"), "utf8");
    const include = "include /etc/nginx/keywise/security-headers.conf;";
    const locations = [...nginx.matchAll(/^ {2}location [^{]*\{[\s\S]*?^ {2}\}/gm)].map(([block]) => block);
    expect(locations.length).toBeGreaterThan(0);
    const withOwnHeaders = locations.filter((block) => block.includes("add_header"));
    expect(withOwnHeaders.length).toBeGreaterThan(0);
    for (const block of withOwnHeaders) expect(block).toContain(include);
    expect(nginx.replace(/^ {2}location [^{]*\{[\s\S]*?^ {2}\}/gm, "")).toContain(include);
  });

  it("stylesheet loads nothing from another origin", () => {
    const css = readFileSync(path.join(webRoot, "src/index.css"), "utf8");
    expect(css).not.toMatch(/(@import|url\()[^;]*https?:/i);
  });
});

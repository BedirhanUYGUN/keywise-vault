import { describe, expect, it } from "vitest";
import { formatSecretExport, parseSecretImportContent } from "@core/crypto/secretTransfer";

describe("secretTransfer", () => {
  it("parses env style content locally without exposing values to the backend", () => {
    const parsed = parseSecretImportContent(
      "[Apollo]\nAPI_KEY=sk-test\n# ignored\nBROKEN_LINE\nDB_URL=\"postgres://local\"",
    );

    expect(parsed).toEqual({
      heading: "Apollo",
      skipped: 1,
      pairs: [
        { key: "API_KEY", value: "sk-test" },
        { key: "DB_URL", value: "postgres://local" },
      ],
    });
  });

  it("formats decrypted rows as current-env JSON and all-env .env locally", () => {
    const rows = [
      { keyName: "API_KEY", value: "sk-test", environment: "dev" as const, tags: ["api"] },
      { keyName: "DB_URL", value: "postgres://prod", environment: "prod" as const, tags: [] },
    ];

    expect(formatSecretExport(rows.slice(0, 1), "json", "current")).toBe(
      JSON.stringify({ API_KEY: "sk-test" }, null, 2),
    );
    expect(formatSecretExport(rows, "env", "all")).toContain("# --- DEV ---\nAPI_KEY=sk-test");
    expect(formatSecretExport(rows, "env", "all")).toContain("# --- PROD ---\nDB_URL=postgres://prod");
  });
});

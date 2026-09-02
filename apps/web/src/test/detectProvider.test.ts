import { describe, expect, it } from "vitest";
import {
  detectProvider,
  humanizeKeyName,
  splitKeyValueLine,
  suggestFromInput,
} from "@core/secrets/detectProvider";

describe("detectProvider", () => {
  it.each([
    ["sk_live_51Hxxxxxxxxxxxxxxxxxxxxx", "Stripe", "STRIPE_SECRET_KEY", "key"],
    ["sk_test_51Hxxxxxxxxxxxxxxxxxxxxx", "Stripe", "STRIPE_SECRET_KEY", "key"],
    ["pk_live_51Hxxxxxxxxxxxxxxxxxxxxx", "Stripe", "STRIPE_PUBLISHABLE_KEY", "key"],
    ["ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", "GitHub", "GITHUB_TOKEN", "token"],
    ["github_pat_11AAAA_bbbbbbbb", "GitHub", "GITHUB_TOKEN", "token"],
    ["AKIAIOSFODNN7EXAMPLE", "AWS", "AWS_ACCESS_KEY_ID", "key"],
    ["re_123456789_abcdefgh", "Resend", "RESEND_API_KEY", "key"],
    ["sk-ant-api03-xxxxxxxxxxxxxxxx", "Anthropic", "ANTHROPIC_API_KEY", "key"],
    ["sk-proj-abcdefghijklmnopqrstuvwxyz0123", "OpenAI", "OPENAI_API_KEY", "key"],
    ["xoxb-1234567890-abcdefghij", "Slack", "SLACK_BOT_TOKEN", "token"],
    ["SG.abcdefghijklmnopqrst.uvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ", "SendGrid", "SENDGRID_API_KEY", "key"],
    ["AIzaSyA-abcdefghijklmnopqrstuvwxyz012345", "Google", "GOOGLE_API_KEY", "key"],
    ["postgres://user:pass@db.example.com:5432/app", "PostgreSQL", "DATABASE_URL", "endpoint"],
    ["mongodb+srv://user:pass@cluster0.mongodb.net/db", "MongoDB", "MONGODB_URI", "endpoint"],
    ["redis://:pass@redis.example.com:6379", "Redis", "REDIS_URL", "endpoint"],
  ])("recognises %s", (value, provider, keyName, type) => {
    const guess = detectProvider(value);
    expect(guess).not.toBeNull();
    expect(guess?.provider).toBe(provider);
    expect(guess?.keyName).toBe(keyName);
    expect(guess?.type).toBe(type);
    expect(guess?.confidence).toBe("high");
  });

  it("derives a provider from an https host and marks it medium confidence", () => {
    const guess = detectProvider("https://api.acmehub.com.tr/v1/health");
    expect(guess).toEqual(
      expect.objectContaining({ provider: "Acmehub", type: "endpoint", keyName: "ACMEHUB_URL", confidence: "medium" }),
    );
  });

  it("treats a three-segment eyJ token as a JWT", () => {
    const guess = detectProvider("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc123_-XYZ");
    expect(guess).toEqual(expect.objectContaining({ provider: "JWT", type: "token", confidence: "medium" }));
  });

  it("returns null for unknown values and empty input", () => {
    expect(detectProvider("hunter2")).toBeNull();
    expect(detectProvider("   ")).toBeNull();
    expect(detectProvider("eyJ-not-a-jwt")).toBeNull();
  });

  it("does not confuse an Anthropic key with OpenAI", () => {
    expect(detectProvider("sk-ant-api03-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx")?.provider).toBe("Anthropic");
  });
});

describe("splitKeyValueLine / suggestFromInput", () => {
  it("splits KEY=value, export KEY=value and KEY: value, stripping quotes", () => {
    expect(splitKeyValueLine("STRIPE_SECRET_KEY=sk_live_abc")).toEqual({ keyName: "STRIPE_SECRET_KEY", value: "sk_live_abc" });
    expect(splitKeyValueLine('export db_url="postgres://x"')).toEqual({ keyName: "DB_URL", value: "postgres://x" });
    expect(splitKeyValueLine("TOKEN: 'abc def'")).toEqual({ keyName: "TOKEN", value: "abc def" });
    expect(splitKeyValueLine("sk_live_abc")).toBeNull();
    expect(splitKeyValueLine("KEY=")).toBeNull();
  });

  it("suggestFromInput combines the pair key name with the detected provider", () => {
    const suggestion = suggestFromInput("MY_STRIPE=sk_live_51Hxxxxxxxxxxxxxxxxxxxxx");
    expect(suggestion.value).toBe("sk_live_51Hxxxxxxxxxxxxxxxxxxxxx");
    expect(suggestion.keyNameFromInput).toBe("MY_STRIPE");
    expect(suggestion.guess?.provider).toBe("Stripe");

    const plain = suggestFromInput("  hunter2  ");
    expect(plain).toEqual({ value: "hunter2", guess: null, keyNameFromInput: null });
  });

  it("humanizes env names", () => {
    expect(humanizeKeyName("STRIPE_SECRET_KEY")).toBe("Stripe Secret Key");
    expect(humanizeKeyName("db_url")).toBe("Db Url");
  });
});

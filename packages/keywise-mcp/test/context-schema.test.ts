import { describe, expect, it } from "vitest";
import { z } from "zod";
import * as contextModule from "../src/context.js";

describe("agent-visible context schema", () => {
  it("rejects secret-shaped fields rather than accepting arbitrary metadata", () => {
    const schema = (contextModule as { contextSchema?: z.ZodType }).contextSchema;
    expect(schema).toBeDefined();
    if (!schema) return;
    expect(schema.safeParse({ description: "DNS read", token: "synthetic-secret" }).success).toBe(false);
    expect(schema.safeParse({ hostedProjects: [{ name: "Store", password: "synthetic-secret" }] }).success).toBe(false);
    expect(schema.safeParse({ permissions: Array(51).fill("read") }).success).toBe(false);
    expect(schema.parse({ description: " DNS read ", permissions: [" dns:read "] })).toEqual({ description: "DNS read", permissions: ["dns:read"] });
  });
});

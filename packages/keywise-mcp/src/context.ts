import fs from "node:fs";
import type { SecretContext } from "@keywise/crypto";
import { z } from "zod";

/** Public lookup metadata only. Unknown keys (including credential fields) fail closed. */
export const contextSchema = z.object({
  description: z.string().trim().max(2000).optional(),
  permissions: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  resource: z.string().trim().max(500).optional(),
  serverName: z.string().trim().max(255).optional(),
  host: z.string().trim().max(255).optional(),
  hostedProjects: z.array(z.object({
    name: z.string().trim().min(1).max(255),
    path: z.string().trim().max(500).optional(),
    url: z.string().trim().max(1000).optional(),
  }).strict()).max(50).optional(),
}).strict();

export function readContextFile(file?: string): SecretContext | undefined {
  if (!file) return undefined;
  try {
    return contextSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    // JSON/Zod errors may include input values. Never print them to an agent.
    throw new Error("Bağlam dosyası okunamadı veya biçimi geçersiz. Yalnızca gizli olmayan kayıt bilgileri içeren JSON kullanın.");
  }
}

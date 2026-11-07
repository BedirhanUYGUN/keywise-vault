import type { Command } from "commander";
import { api, type SecretMeta, type SecretSearchOptions } from "./api.js";
import { contextSchema, readContextFile } from "./context.js";
import { findOne, resolveEnv, resolveProject, searchSecrets } from "./secrets.js";

type ScopeOptions = { project?: string; env?: string };
type SearchOptions = ScopeOptions & Pick<
  SecretSearchOptions,
  "provider" | "type" | "host" | "permission" | "resource"
>;

async function resolveScope(options: ScopeOptions): Promise<SecretSearchOptions> {
  const scope: SecretSearchOptions = {};
  if (options.project) scope.project = (await resolveProject(options.project)).id;
  if (options.env) scope.env = resolveEnv(options.env);
  return scope;
}

/** Keep response expansion from accidentally printing encrypted or private fields. */
function publicRecord(record: SecretMeta) {
  const context = contextSchema.safeParse(record.context ?? {});
  return {
    id: record.id,
    keyName: record.keyName,
    name: record.name,
    projectId: record.projectId,
    environment: record.environment,
    provider: record.provider,
    type: record.type,
    context: context.success ? context.data : {},
    sourceRef: record.sourceRef ?? null,
  };
}

/** Metadata-only discovery and context editing; neither command opens the vault. */
export function registerAgentCommands(program: Command): void {
  program
    .command("search [query]")
    .description("Kayıtları kullanım amacı, sunucu veya izin bilgileriyle ara (değer gösterilmez)")
    .option("-p, --project <project>", "Proje adı veya kimliği")
    .option("-e, --env <env>", "Ortam (local|dev|prod)")
    .option("--provider <provider>", "Sağlayıcı filtresi")
    .option("--type <type>", "Kayıt türü filtresi")
    .option("--host <host>", "Sunucu adı veya IP adresiyle tam eşleşme")
    .option("--permission <permission>", "İzin adıyla tam eşleşme")
    .option("--resource <resource>", "Kaynak filtresi")
    .action(async (query: string | undefined, options: SearchOptions) => {
      const filters = await resolveScope(options);
      for (const key of ["provider", "type", "host", "permission", "resource"] as const) {
        if (options[key] !== undefined) filters[key] = options[key];
      }
      const records = await searchSecrets(query ?? "", filters);
      console.log(JSON.stringify(records.map(publicRecord), null, 2));
    });

  program
    .command("context <query>")
    .description("Kaydın gizli olmayan kullanım ve sunucu bilgilerini JSON dosyasından güncelle")
    .requiredOption("--file <metadata.json>", "Yalnızca gizli olmayan bağlam bilgileri içeren JSON dosyası")
    .option("-p, --project <project>", "Proje adı veya kimliği")
    .option("-e, --env <env>", "Ortam (local|dev|prod)")
    .action(async (query: string, options: ScopeOptions & { file: string }) => {
      // Validate before any lookup, so invalid input causes no network access.
      const context = readContextFile(options.file);
      if (context === undefined) throw new Error("Bağlam dosyası gerekli (--file).");
      const record = await findOne(query, await resolveScope(options));
      const updated = await api.updateSecretContext(record.id, context);
      console.log(JSON.stringify(publicRecord(updated), null, 2));
    });
}

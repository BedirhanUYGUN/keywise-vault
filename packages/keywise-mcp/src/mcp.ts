/**
 * Keywise MCP sunucusu — "kor" araclar.
 *
 * KURAL: Hicbir arac sonucu secret DEGERI icermez. Degerler Keywise'tan bu
 * surece iner ve dogrudan hedefe (dosya / process env / pano) gider. Modelin
 * gordugu tek sey: adlar, sayilar, yollar, durum. `get_value` gibi bir arac
 * bilincli olarak YOKTUR ve eklenmemelidir (bkz. memory: keywise-mcp-zero-visibility).
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { api, ApiError, type SecretMeta } from "./api.js";
import { runForAgent, sshForAgent } from "./agentExecution.js";
import { contextSchema } from "./context.js";
import {
  addFileSecret,
  addSecret,
  addStructuredSecret,
  copySecretToClipboard,
  describeSecret,
  findOne,
  readClipboard,
  resolveEnv,
  resolveProject,
  runWithSelectedSecret,
  searchSecrets,
  writeEnvFile,
  writeSecretFile,
} from "./secrets.js";
import { currentUser } from "./vault.js";

const envSchema = z.enum(["local", "dev", "prod"]).optional().describe("Ortam. Aramada verilmezse tümü; ekleme/proje çalıştırmada son kullanılan veya dev.");
const projectSchema = z.string().optional().describe("Proje adı veya slug. Aramada verilmezse tüm yetkili projeler; ekleme/proje çalıştırmada son kullanılan.");

function text(s: string) {
  return { content: [{ type: "text" as const, text: s }] };
}

function fail(err: unknown) {
  // Raw errors can contain command output, clipboard contents or API request values.
  // Only fixed messages cross the MCP boundary.
  const status = err instanceof ApiError ? err.status : undefined;
  const msg = status === 401 ? "Oturum yok veya süresi dolmuş. Kendi terminalinizde kw login çalıştırın."
    : status === 426 ? "Keywise API güncellemesi gerekiyor. Kayıt bağlamı ve sunucu filtreleri için güncel API ile 0021 migration gereklidir."
    : status === 403 ? "Bu işlem için yetkiniz yok."
    : status === 409 ? "Bu kayıt zaten var. Farklı bir değişken adı seçin."
    : status === 422 ? "Girdi geçersiz veya API sürümü bu alanları desteklemiyor. Yeni bağlam alanları için güncel API ve 0021 migration gerekir."
    : "İşlem tamamlanamadı. Kayıt seçimini ve oturumu kontrol edin; ayrıntıları kendi terminalinizden inceleyin. Birden fazla eşleşmede keywise_list_keys ile kayıt kimliğini seçin.";
  return { content: [{ type: "text" as const, text: `HATA: ${msg}` }], isError: true };
}

function publicRecord(s: SecretMeta) {
  const parsed = contextSchema.safeParse(s.context ?? {});
  return {
    id: s.id, keyName: s.keyName, name: s.name, projectId: s.projectId,
    environment: s.environment, provider: s.provider, type: s.type,
    context: parsed.success ? parsed.data : {}, sourceRef: s.sourceRef ?? null,
  };
}

const searchFilters = {
  project: projectSchema, env: envSchema,
  provider: z.string().optional().describe("Sağlayıcı, örn. Cloudflare"),
  type: z.string().optional().describe("Kayıt türü, örn. ssh veya token"),
  host: z.string().optional().describe("IP veya sunucu adresi; tam eşleşme"),
  permission: z.string().optional().describe("Beyan edilen izin, örn. dns:read; tam eşleşme"),
  resource: z.string().optional().describe("Hedef kaynak, örn. example.com"),
};

export async function startMcpServer(): Promise<void> {
  const server = new McpServer({ name: "keywise", version: "0.1.0" });

  server.registerTool(
    "keywise_status",
    { description: "Oturum durumu: hangi hesapla bagli, hangi projeler var. Deger icermez.", inputSchema: {} },
    async () => {
      try {
        const user = currentUser();
        if (!user) return text("Oturum yok. Terminalde `kw login` calistirilmali (sifre asla sohbete yazilmaz).");
        const projects = await api.projects();
        return text(`Hesap: ${user.email}\nProjeler: ${projects.map((p) => `${p.id} (${p.name}, ${p.keyCount ?? "?"} anahtar)`).join(", ")}`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "keywise_list_keys",
    {
      description:
        "Kayıtları tüm projelerde ad, kullanım amacı, izin, kaynak ve sunucu IP'siyle bulur. " +
        "Değerleri çözmez; yalnız kayıt kimliği ve açık bağlam döner. Aynı adlı tokenları izin ve kaynakla ayırın; işlemlerde kesin seçim için id kullanın.",
      inputSchema: {
        ...searchFilters,
        query: z.string().optional().describe("Ad / kullanım amacı / sunucu adı / barındırılan proje"),
      },
    },
    async ({ project, env, query, provider, type, host, permission, resource }) => {
      try {
        const items = await searchSecrets(query ?? "", {
          project: project ? (await resolveProject(project)).id : undefined,
          env: env ? resolveEnv(env) : undefined, provider, type, host, permission, resource,
        });
        if (items.length === 0) return text("Eslesen anahtar yok.");
        return text(JSON.stringify({ count: items.length, records: items.map(publicRecord) }));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "keywise_list_servers",
    {
      description: "Kayıtlı SSH sunucularını IP, ad veya barındırılan projeyle bulur. Açık envanteri ve proje sayısını verir; canlı sunucuyu taramaz, sırları çözmez.",
      inputSchema: { query: z.string().optional(), project: projectSchema, env: envSchema, host: searchFilters.host },
    },
    async ({ query, project, env, host }) => {
      try {
        const rows = await searchSecrets(query ?? "", { project: project ? (await resolveProject(project)).id : undefined, env: env ? resolveEnv(env) : undefined, type: "ssh", host });
        return text(JSON.stringify({ count: rows.length, servers: rows.map((s) => {
          const record = publicRecord(s);
          return { ...record, hostedProjectCount: record.context.hostedProjects?.length ?? 0 };
        }) }));
      } catch (err) { return fail(err); }
    },
  );

  server.registerTool(
    "keywise_update_context",
    {
      description: "Mevcut kaydın yalnız açık kullanım amacı/izin/kaynak/sunucu/proje bilgilerini değiştirir. Gizli değeri okumaz veya değiştirmez. context tüm açık bağlamın yeni halidir; {} temizler. Token/parola/özel anahtar bu alana yazılmaz.",
      inputSchema: { query: z.string().describe("Kayıt kimliği veya benzersiz adı"), project: projectSchema, env: envSchema, context: contextSchema },
    },
    async ({ query, project, env, context }) => {
      try {
        const s = await findOne(query, { project: project ? (await resolveProject(project)).id : undefined, env: env ? resolveEnv(env) : undefined });
        const updated = await api.updateSecretContext(s.id, context);
        return text(JSON.stringify(publicRecord(updated)));
      } catch (err) { return fail(err); }
    },
  );

  server.registerTool(
    "keywise_write_env",
    {
      description:
        "Projenin bir ortamindaki TUM anahtarlari .env dosyasina yazar. Degerler modele DONMEZ; yalnizca yazilan anahtar adlari ve dosya yolu doner.",
      inputSchema: {
        project: projectSchema,
        env: envSchema,
        path: z.string().default(".env").describe("Hedef dosya (varsayilan ./.env)"),
        cwd: z.string().optional().describe("Goreli yolun cozulecegi dizin"),
      },
    },
    async ({ project, env, path: target, cwd }) => {
      try {
        const p = await resolveProject(project);
        const e = resolveEnv(env);
        const abs = cwd ? `${cwd.replace(/[\\/]+$/, "")}/${target}` : target;
        const r = await writeEnvFile(p, e, abs);
        const warn = r.gitignored ? "" : "\nUYARI: bu dosya .gitignore'da gorunmuyor; commit etmeyin.";
        const skipped = r.skipped.length ? `\nAtlanan (eski format, web'de yeniden kaydedin): ${r.skipped.join(", ")}` : "";
        return text(`${r.written.length} anahtar yazildi -> ${r.path}\n${r.written.join(", ")}${skipped}${warn}`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "keywise_run",
    {
      description:
        "Komutu projenin anahtarları ortam değişkenlerine enjekte edilerek çalıştırır. Yalnız çıkış kodu ve anahtar adları döner; stdout/stderr atılır. Komutun dosya/ağ erişimini izole etmez.",
      inputSchema: {
        project: projectSchema,
        env: envSchema,
        command: z.string().describe("Calistirilacak komut, orn. npm"),
        args: z.array(z.string()).default([]).describe("Argumanlar, orn. [\"run\",\"dev\"]"),
        cwd: z.string().optional(),
      },
    },
    async ({ project, env, command, args, cwd }) => {
      try {
        const r = await runForAgent(await resolveProject(project), resolveEnv(env), command, args, { cwd });
        return text(`exit=${r.exitCode} · enjekte edilen: ${r.injected.join(", ")}${r.skipped.length ? ` · atlanan: ${r.skipped.join(", ")}` : ""}`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "keywise_run_with_key",
    {
      description: "Yalnız seçilen tek tokenı/alanı komutun ortamına verir; projenin diğer anahtarlarını açmaz. Değer argüman olmaz, stdout/stderr atılır; yalnız durum döner. Dosya/ağ izolasyonu sağlamaz.",
      inputSchema: {
        query: z.string().describe("Kesin kayıt kimliği veya benzersiz ad"),
        project: projectSchema, env: envSchema,
        command: z.string(), args: z.array(z.string()).default([]), cwd: z.string().optional(),
        env_name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).optional().describe("Komutun beklediği değişken adı; varsayılan kaydın keyName alanı"),
        field: z.string().optional().describe("Çok alanlı kayıtta seçilecek tek alan"),
      },
    },
    async ({ query, project, env, command, args, cwd, env_name, field }) => {
      try {
        const s = await findOne(query, { project: project ? (await resolveProject(project)).id : undefined, env: env ? resolveEnv(env) : undefined });
        const r = await runWithSelectedSecret(s, command, args, { cwd, envName: env_name, field });
        return text(`exit=${r.exitCode} · enjekte edilen: ${r.injected.join(", ")}`);
      } catch (err) { return fail(err); }
    },
  );

  server.registerTool(
    "keywise_copy_to_clipboard",
    {
      description:
        "Tek bir anahtarin degerini KULLANICININ panosuna kopyalar (30 sn sonra temizlenir). Deger modele donmez. " +
        "Cok alanli kayitlarda (ssh/database/login) hangi alanin istendigi `field` ile belirtilir; " +
        "belirtilmezse mevcut alan adlari listelenir.",
      inputSchema: {
        query: z.string().describe("Anahtar adi / ad / saglayici"),
        project: projectSchema,
        env: envSchema,
        field: z.string().optional().describe("Cok alanli kayitta alan adi, orn. password / host / privateKey"),
      },
    },
    async ({ query, project, env, field }) => {
      try {
        const s = await findOne(query, { project: project ? (await resolveProject(project)).id : undefined, env: env ? resolveEnv(env) : undefined });
        await copySecretToClipboard(s, 30, field);
        const suffix = field ? ` · ${field}` : "";
        return text(`${s.keyName} [${s.projectId}/${s.environment}]${suffix} panoya kopyalandi; 30 sn sonra temizlenir.`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "keywise_describe_key",
    {
      description:
        "Bir kayittan BAGLANTI BILGILERINI okur: gizli olmayan alan degerleri (host, port, user, " +
        "url, database) doner, gizli alanlarin (parola, ozel anahtar) yalnizca ADI gorunur. " +
        "\"Nereye baglanacagim\" sorusunun cevabi buradadir; parolayi gormeden komutu kurabilirsin.",
      inputSchema: { query: z.string().describe("Anahtar adi / ad / saglayici"), project: projectSchema, env: envSchema },
    },
    async ({ query, project, env }) => {
      try {
        const s = await findOne(query, { project: project ? (await resolveProject(project)).id : undefined, env: env ? resolveEnv(env) : undefined });
        const d = await describeSecret(s);
        const nl = String.fromCharCode(10);
        const source = d.sourceRef ? nl + "Nerede kullaniliyor: " + d.sourceRef : "";
        const context = nl + "Açık bağlam: " + JSON.stringify(contextSchema.parse(d.context ?? {}));
        if (!d.structured) {
          const file = d.file ? ` · dosya: ${d.file.name} (${d.file.size} bayt)` : " · tek degerli kayit";
          return text(`${d.keyName} [${d.projectId}/${d.environment}] · tip: ${d.type}${file}.${source}${context}`);
        }
        const publicLines = Object.entries(d.publicFields).map(([k, v]) => `  ${k} = ${v}`);
        const hidden = d.secretFields.length ? d.secretFields.join(", ") : "yok";
        return text(
          [
            `${d.keyName} [${d.projectId}/${d.environment}] · tip: ${d.type}${source}${context}`,
            "Baglanti bilgileri:",
            publicLines.length ? publicLines.join(nl) : "  (yok)",
            `Gizli alanlar (deger donmez): ${hidden}`,
            "Gizli degeri kullanmak icin: keywise_copy_to_clipboard(field=...) ya da keywise_ssh_run.",
          ].join(nl),
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "keywise_ssh_run",
    {
      description:
        "SSH kaydiyla uzak sunucuda komut calistirir. Ozel anahtar bu surecte gecici bir dosyaya " +
        "yazilir, is bitince silinir; anahtar/parola modele DONMEZ. Yalnız hedef ve çıkış kodu döner; stdout/stderr atılır. " +
        "Kayitta ozel anahtar yoksa (sadece parola varsa) otomatiklestirilemez ve hata doner.",
      inputSchema: {
        query: z.string().describe("SSH kaydinin adi, orn. ACMEHUB_PROD_SSH"),
        command: z.string().describe("Uzak sunucuda calistirilacak komut, orn. \"docker ps\""),
        project: projectSchema,
        env: envSchema,
      },
    },
    async ({ query, command, project, env }) => {
      try {
        const s = await findOne(query, { project: project ? (await resolveProject(project)).id : undefined, env: env ? resolveEnv(env) : undefined });
        const r = await sshForAgent(s, command);
        return text(`${r.target} · exit=${r.exitCode}`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "keywise_add_structured_key_from_clipboard",
    {
      description:
        "Cok alanli kayit olusturur (ssh / database / login). Gizli alan (parola, ozel anahtar) " +
        "ARGUMAN OLARAK VERILMEZ; kullanicinin PANOSUNDAN okunur. Gizli olmayan alanlar (host, port, " +
        "user, url, database, sslmode) `fields` icinde verilir. Deger modele donmez.",
      inputSchema: {
        key_name: z.string().describe("Ortam degisken adi, orn. PROD_SSH"),
        type: z
          .enum(["ssh", "database", "login"])
          .describe("Kayit tipi; alan semasini belirler"),
        fields: z
          .record(z.string(), z.string())
          .default({})
          .describe('Gizli OLMAYAN alanlar, orn. {"host":"1.2.3.4","user":"root","port":"22"}'),
        secret_field: z
          .string()
          .optional()
          .describe("Panodan doldurulacak gizli alan (password | privateKey | totp)"),
        project: projectSchema,
        env: envSchema,
        name: z.string().optional(),
        provider: z.string().optional(),
        notes: z.string().optional(),
        source_ref: z.string().optional().describe("Nerede kullanildigi: runbook/dosya isaretcisi, orn. secrets/tbr-project.md#deploy"),
        context: contextSchema.optional().describe("Gizli olmayan kullanım amacı, izin, kaynak ve sunucu/proje bilgileri"),
      },
    },
    async ({ key_name, type, fields, secret_field, project, env, name, provider, notes, source_ref, context }) => {
      try {
        const r = await addStructuredSecret({
          project: await resolveProject(project),
          env: resolveEnv(env),
          keyName: key_name,
          type,
          fields,
          secretField: secret_field,
          name,
          provider,
          notes,
          sourceRef: source_ref,
          context,
        });
        const ignored = r.ignored.length
          ? ` Yok sayilan gizli alan argumanlari: ${r.ignored.join(", ")} (panodan verilmeli).`
          : "";
        return text(`${r.keyName} kaydedildi (${r.type}): ${r.fields.join(", ")}.${ignored}`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "keywise_add_file_secret",
    {
      description:
        "Yerel bir dosyayi (.json/.pem/.jks/.env) sir olarak kaydeder. Dosya icerigi bu surecte okunur, " +
        "sifrelenir ve modele DONMEZ; yalnizca ad ve boyut doner.",
      inputSchema: {
        key_name: z.string().describe("Ortam degisken adi, orn. GCP_SERVICE_ACCOUNT"),
        file_path: z.string().describe("Yuklenecek dosyanin yolu"),
        project: projectSchema,
        env: envSchema,
        name: z.string().optional(),
        notes: z.string().optional(),
        source_ref: z.string().optional().describe("Nerede kullanildigi: runbook/dosya isaretcisi, orn. secrets/tbr-project.md#deploy"),
        context: contextSchema.optional(),
      },
    },
    async ({ key_name, file_path, project, env, name, notes, source_ref, context }) => {
      try {
        const r = await addFileSecret({
          project: await resolveProject(project),
          env: resolveEnv(env),
          keyName: key_name,
          filePath: file_path,
          name,
          notes,
          sourceRef: source_ref,
          context,
        });
        return text(`${r.keyName} kaydedildi (${r.fileName}, ${r.size} bayt). Icerik modele gosterilmedi.`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "keywise_write_secret_file",
    {
      description:
        "Dosya sirrini diske yazar (izin 600). Icerik modele DONMEZ; yalnizca yol, dosya adi ve boyut doner.",
      inputSchema: {
        query: z.string().describe("Anahtar adi / ad"),
        path: z.string().optional().describe("Hedef dosya veya dizin (varsayilan: kayittaki dosya adi)"),
        overwrite: z.boolean().optional().describe("Yalnız kullanıcı mevcut dosyanın üzerine yazılmasını açıkça istediyse true"),
        cwd: z.string().optional().describe("Goreli yolun cozulecegi dizin"),
        project: projectSchema,
        env: envSchema,
      },
    },
    async ({ query, path: target, cwd, project, env, overwrite }) => {
      try {
        const s = await findOne(query, { project: project ? (await resolveProject(project)).id : undefined, env: env ? resolveEnv(env) : undefined });
        const resolved = target && cwd ? `${cwd.replace(/[\/]+$/, "")}/${target}` : target;
        const r = await writeSecretFile(s, resolved, { overwrite });
        return text(`${r.fileName} (${r.size} bayt) -> ${r.path}`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "keywise_add_key_from_clipboard",
    {
      description:
        "Kullanicinin PANOSUNDAKI degeri yeni anahtar olarak kaydeder (deger arguman olarak verilmez, modele donmez). Saglayici/tip degerden otomatik tahmin edilir.",
      inputSchema: {
        key_name: z.string().describe("Ortam degisken adi, orn. STRIPE_SECRET_KEY"),
        project: projectSchema,
        env: envSchema,
        name: z.string().optional(),
        provider: z.string().optional(),
        notes: z.string().optional(),
        source_ref: z.string().optional().describe("Nerede kullanildigi: runbook/dosya isaretcisi, orn. secrets/tbr-project.md#deploy"),
        context: contextSchema.optional().describe("Kullanım amacı ve beyan edilen izinler; token buraya yazılmaz"),
      },
    },
    async ({ key_name, project, env, name, provider, notes, source_ref, context }) => {
      try {
        const value = await readClipboard();
        if (!value) return fail(new Error("Pano bos. Kullanici degeri once kopyalamali."));
        const r = await addSecret({ project: await resolveProject(project), env: resolveEnv(env), keyName: key_name, value, name, provider, notes, sourceRef: source_ref, context });
        return text(`${r.keyName} kaydedildi (${r.provider || "saglayici ?"}, ${r.type}). Pano degeri kullanildi; icerik modele gosterilmedi.`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

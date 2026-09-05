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
import { api } from "./api.js";
import {
  addFileSecret,
  addSecret,
  addStructuredSecret,
  copySecretToClipboard,
  describeSecret,
  openSshSession,
  findOne,
  listSecrets,
  readClipboard,
  resolveEnv,
  resolveProject,
  runWithEnv,
  searchSecrets,
  writeEnvFile,
  writeSecretFile,
} from "./secrets.js";
import { currentUser } from "./vault.js";

const envSchema = z.enum(["local", "dev", "prod"]).optional().describe("Ortam (varsayilan: son kullanilan / dev)");
const projectSchema = z.string().optional().describe("Proje adi veya slug (varsayilan: son kullanilan)");

function text(s: string) {
  return { content: [{ type: "text" as const, text: s }] };
}

function fail(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  return { content: [{ type: "text" as const, text: `HATA: ${msg}` }], isError: true };
}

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
        "Bir projedeki anahtarlarin ADLARINI listeler (deger yok). Hangi key'in nerede oldugunu bulmak icin. " +
        'Arama cok alanli kayitlarin alan adlarini da kapsar (orn. "port", "known hosts").',
      inputSchema: {
        project: projectSchema,
        env: envSchema,
        query: z.string().optional().describe("Ada/saglayiciya/alan adina gore filtre"),
      },
    },
    async ({ project, env, query }) => {
      try {
        const e = env ? resolveEnv(env) : undefined;
        const items = query
          ? await searchSecrets(query, { project: project ? (await resolveProject(project)).id : undefined, env: e })
          : await listSecrets(await resolveProject(project), e);
        if (items.length === 0) return text("Eslesen anahtar yok.");
        const lines = items.map(
          (s) =>
            `${s.keyName}\t${s.projectId}/${s.environment}\t${s.provider || "-"}\t${s.type}\t${s.encryptionMode === "backend" ? "(eski format)" : ""}`,
        );
        return text(`${items.length} anahtar:\nKEY\tPROJE/ORTAM\tSAGLAYICI\tTIP\n${lines.join("\n")}`);
      } catch (err) {
        return fail(err);
      }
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
        "Komutu, projenin anahtarlari ortam degiskeni olarak ENJEKTE edilmis sekilde calistirir (diske yazmaz). Komutun ciktisi doner; secret'lar donmez (komut kendisi yazdirmadigi surece).",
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
        const r = await runWithEnv(await resolveProject(project), resolveEnv(env), command, args, { cwd });
        return text(`exit=${r.exitCode} · enjekte edilen: ${r.injected.join(", ")}${r.skipped.length ? ` · atlanan: ${r.skipped.join(", ")}` : ""}\n--- cikti ---\n${r.output}`);
      } catch (err) {
        return fail(err);
      }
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
        if (!d.structured) {
          const file = d.file ? ` · dosya: ${d.file.name} (${d.file.size} bayt)` : " · tek degerli kayit";
          return text(`${d.keyName} [${d.projectId}/${d.environment}] · tip: ${d.type}${file}.${source}`);
        }
        const publicLines = Object.entries(d.publicFields).map(([k, v]) => `  ${k} = ${v}`);
        const hidden = d.secretFields.length ? d.secretFields.join(", ") : "yok";
        return text(
          [
            `${d.keyName} [${d.projectId}/${d.environment}] · tip: ${d.type}${source}`,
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
        "yazilir, is bitince silinir; anahtar/parola modele DONMEZ. Yalnizca komutun ciktisi doner. " +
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
        const r = await openSshSession(s, {
          remoteCommand: [command],
          capture: true,
          extraArgs: ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15"],
        });
        return text(`${r.target} · exit=${r.exitCode}
--- cikti ---
${r.output ?? ""}`);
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
      },
    },
    async ({ key_name, type, fields, secret_field, project, env, name, provider, notes, source_ref }) => {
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
      },
    },
    async ({ key_name, file_path, project, env, name, notes, source_ref }) => {
      try {
        const r = await addFileSecret({
          project: await resolveProject(project),
          env: resolveEnv(env),
          keyName: key_name,
          filePath: file_path,
          name,
          notes,
          sourceRef: source_ref,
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
        cwd: z.string().optional().describe("Goreli yolun cozulecegi dizin"),
        project: projectSchema,
        env: envSchema,
      },
    },
    async ({ query, path: target, cwd, project, env }) => {
      try {
        const s = await findOne(query, { project: project ? (await resolveProject(project)).id : undefined, env: env ? resolveEnv(env) : undefined });
        const resolved = target && cwd ? `${cwd.replace(/[\/]+$/, "")}/${target}` : target;
        const r = await writeSecretFile(s, resolved);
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
      },
    },
    async ({ key_name, project, env, name, provider, notes, source_ref }) => {
      try {
        const value = await readClipboard();
        if (!value) return fail(new Error("Pano bos. Kullanici degeri once kopyalamali."));
        const r = await addSecret({ project: await resolveProject(project), env: resolveEnv(env), keyName: key_name, value, name, provider, notes, sourceRef: source_ref });
        return text(`${r.keyName} kaydedildi (${r.provider || "saglayici ?"}, ${r.type}). Pano degeri kullanildi; icerik modele gosterilmedi.`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

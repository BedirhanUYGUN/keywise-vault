#!/usr/bin/env node
import { createInterface } from "node:readline";
import { Command } from "commander";
import { readConfig, writeConfig } from "./config.js";
import { startMcpServer } from "./mcp.js";
import { clearSession } from "./session.js";
import {
  addFileSecret,
  addSecret,
  addStructuredSecret,
  buildDatabaseDsnForTerminal,
  copyDatabaseDsn,
  copySecretToClipboard,
  describeSecret,
  DSN_SCHEMES,
  findOne,
  listSecrets,
  openSshSession,
  readClipboard,
  readValueForTerminal,
  resolveEnv,
  resolveProject,
  runWithEnv,
  writeEnvFile,
  writeSecretFile,
} from "./secrets.js";
import { currentUser, login } from "./vault.js";
import { getStructuredSecretSchema, STRUCTURED_SECRET_SCHEMAS } from "@keywise/crypto";
import { api } from "./api.js";
import { registerAgentCommands } from "./agentCommands.js";
import { readContextFile } from "./context.js";

const program = new Command();
program.name("kw").description("Keywise CLI / MCP — secret'lari degerlerini gostermeden kullan").version("0.1.0");
registerAgentCommands(program);

function prompt(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      const out = process.stdout as NodeJS.WriteStream & { _kwMuted?: boolean };
      const origWrite = out.write.bind(out);
      out.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
        if (out._kwMuted && typeof chunk === "string" && chunk !== question && !chunk.startsWith("\n")) return true;
        return (origWrite as (...a: unknown[]) => boolean)(chunk, ...rest);
      }) as typeof out.write;
      rl.question(question, (answer) => {
        out._kwMuted = false;
        out.write = origWrite;
        process.stdout.write("\n");
        rl.close();
        resolve(answer);
      });
      out._kwMuted = true;
      return;
    }
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

program
  .command("login")
  .description("Giris yap; vault'u ac (sifre yalnizca bu surecte kullanilir)")
  .option("-e, --email <email>")
  .option("--api <url>", "API adresi", readConfig().apiUrl)
  .option("--password-stdin", "Sifreyi stdin'den oku (otomasyon icin; kabuk gecmisine dusmesin)")
  .action(async (opts: { email?: string; api: string; passwordStdin?: boolean }) => {
    writeConfig({ apiUrl: opts.api });
    let password: string;
    if (opts.passwordStdin) {
      password = (await new Promise<string>((resolve) => {
        let data = "";
        process.stdin.setEncoding("utf8");
        process.stdin.on("data", (c) => (data += c));
        process.stdin.on("end", () => resolve(data));
      })).replace(/\r?\n$/, "");
    } else {
      if (!process.stdin.isTTY) {
        throw new Error(
          "Sifre istemi icin etkilesimli bir terminal gerekir. Windows Terminal / PowerShell acip `kw login` calistirin " +
            "(ya da otomasyon icin: `kw login --password-stdin`).",
        );
      }
      password = await prompt("Sifre: ", true);
    }
    const email = opts.email ?? (await prompt("E-posta: "));
    const me = await login(email.trim(), password);
    console.log(`Giris basarili: ${me.email}. Vault acik; oturum bu cihazda sarili saklandi.`);
  });

program.command("logout").description("Oturumu ve cihaz anahtarini sil").action(async () => {
  await clearSession();
  console.log("Cikis yapildi.");
});

program.command("whoami").action(async () => {
  const u = currentUser();
  console.log(u ? `${u.email} (${readConfig().apiUrl})` : "Oturum yok. `kw login`");
});

program.command("projects").description("Projeleri listele").action(async () => {
  for (const p of await api.projects()) console.log(`${p.id}\t${p.name}\t${p.keyCount ?? ""}`);
});

program
  .command("ls")
  .description("Anahtar adlarini listele (deger yok)")
  .option("-p, --project <project>")
  .option("-e, --env <env>")
  .action(async (opts: { project?: string; env?: string }) => {
    const env = opts.env ? resolveEnv(opts.env) : undefined;
    // -p yoksa tum projeler: "hangisi nerede" sorusu tek komutla cevaplanir.
    const projects = opts.project ? [await resolveProject(opts.project)] : await api.projects();
    let total = 0;
    for (const p of projects) {
      const items = await listSecrets(p, env);
      for (const s of items) {
        total += 1;
        console.log(`${s.keyName}\t${s.projectId}/${s.environment}\t${s.provider || "-"}${s.encryptionMode === "backend" ? "\t(eski format)" : ""}`);
      }
    }
    if (!total) console.log("Anahtar yok.");
  });

/** Sorguyu tek kayda indirger; -p/-e verilmisse daraltir. */
async function locate(query: string, opts: { project?: string; env?: string }) {
  return findOne(query, {
    project: opts.project ? (await resolveProject(opts.project)).id : undefined,
    env: opts.env ? resolveEnv(opts.env) : undefined,
  });
}

program
  .command("get <query>")
  .description("Anahtari bul, degerini panoya kopyala (--stdout ile yazdir)")
  .option("-p, --project <project>")
  .option("-e, --env <env>")
  .option("-f, --field <field>", "Cok alanli kayitta hangi alan (orn. password, host)")
  .option("-o, --out <file>", "Dosya sirrini diske yaz (izin 600)")
  .option("--overwrite", "--out hedefindeki mevcut dosyanın üzerine açıkça yaz")
  .option("--stdout", "Panoya degil stdout'a yaz (dikkat: terminal gecmisine dusebilir)")
  .action(async (query: string, opts: { project?: string; env?: string; field?: string; out?: string; stdout?: boolean; overwrite?: boolean }) => {
    const s = await locate(query, opts);
    if (opts.out) {
      const r = await writeSecretFile(s, opts.out, { overwrite: opts.overwrite });
      console.error(`${r.fileName} (${r.size} bayt) -> ${r.path}`);
      return;
    }
    if (opts.stdout) {
      // Acik istek: pipe senaryosu (orn. `kw get X --stdout | some-tool`). Terminal gecmisine dusebilir.
      process.stdout.write(await readValueForTerminal(s, opts.field));
      return;
    }
    await copySecretToClipboard(s, 30, opts.field);
    const suffix = opts.field ? ` · ${opts.field}` : "";
    console.error(`${s.keyName} [${s.projectId}/${s.environment}]${suffix} panoya kopyalandi (30 sn).`);
  });

program
  .command("describe <query>")
  .description("Kayitta hangi alanlar var (deger gosterilmez)")
  .option("-p, --project <project>")
  .option("-e, --env <env>")
  .action(async (query: string, opts: { project?: string; env?: string }) => {
    const d = await describeSecret(await locate(query, opts));
    console.log(`${d.keyName} [${d.projectId}/${d.environment}] · tip: ${d.type}`);
    if (d.sourceRef) console.log(`Nerede kullaniliyor: ${d.sourceRef}`);
    if (Object.keys(d.context).length) console.log(`Açık bağlam: ${JSON.stringify(d.context)}`);
    if (d.file) console.log(`Dosya: ${d.file.name} (${d.file.size} bayt, ${d.file.mime})`);
    if (!d.structured) {
      if (!d.file) console.log("Tek degerli kayit.");
      return;
    }
    for (const [key, value] of Object.entries(d.publicFields)) console.log(`  ${key}	${value}`);
    if (d.secretFields.length) console.log(`Gizli alanlar (deger gosterilmez): ${d.secretFields.join(", ")}`);
  });

program
  .command("ssh <query>")
  .description("SSH kaydiyla baglan; `--` sonrasi uzak sunucuda komut olarak calisir")
  .option("-p, --project <project>")
  .option("-e, --env <env>")
  .allowUnknownOption()
  .argument("[remote...]", "uzak sunucuda calistirilacak komut (bossa etkilesimli oturum)")
  .action(async (query: string, remote: string[], opts: { project?: string; env?: string }) => {
    const s = await locate(query, opts);
    const r = await openSshSession(s, { remoteCommand: remote });
    if (r.auth === "password") {
      console.error(`Parola panoya kopyalandi (${r.clipboardSeconds} sn); ssh sorunca yapistirin.`);
    }
    process.exitCode = r.exitCode;
  });

program
  .command("dsn <query>")
  .description("Veritabani kaydindan baglanti dizesini panoya kopyala")
  .option("-p, --project <project>")
  .option("-e, --env <env>")
  .option("-s, --scheme <scheme>", `Baglanti semasi (${Object.keys(DSN_SCHEMES).join("|")})`, "postgresql")
  .option("--stdout", "Panoya degil stdout'a yaz (dikkat: terminal gecmisine dusebilir)")
  .action(async (query: string, opts: { project?: string; env?: string; scheme: string; stdout?: boolean }) => {
    const s = await locate(query, opts);
    if (opts.stdout) {
      process.stdout.write(await buildDatabaseDsnForTerminal(s, opts.scheme));
      return;
    }
    const r = await copyDatabaseDsn(s, { scheme: opts.scheme });
    console.error(`${s.keyName} · ${r.scheme}://${r.host}/${r.database} panoya kopyalandi (30 sn).`);
  });

program
  .command("add <pair>")
  .description("KEY=value kaydet (deger panodan da okunabilir: KEY=@clipboard)")
  .option("-p, --project <project>")
  .option("-e, --env <env>")
  .option("--name <name>")
  .option("--provider <provider>")
  .option("--source <ref>", "Nerede kullanildigi (runbook/dosya isaretcisi)")
  .option("--context <file>", "Gizli olmayan kullanım amacı/izin/sunucu bilgilerini içeren JSON")
  .action(async (pair: string, opts: { project?: string; env?: string; name?: string; provider?: string; source?: string; context?: string }) => {
    const idx = pair.indexOf("=");
    if (idx <= 0) throw new Error("Bicim: KEY=value");
    const keyName = pair.slice(0, idx);
    let value = pair.slice(idx + 1);
    if (value === "@clipboard") value = await readClipboard();
    if (!value) throw new Error("Deger bos.");
    const r = await addSecret({ project: await resolveProject(opts.project), env: resolveEnv(opts.env), keyName, value, name: opts.name, provider: opts.provider, sourceRef: opts.source, context: readContextFile(opts.context) });
    console.log(`${r.keyName} kaydedildi (${r.provider || "?"}, ${r.type}).`);
  });

program
  .command("add-file <KEY>")
  .description("Bir dosyayi (.json/.pem/.jks/.env) sir olarak kaydet")
  .requiredOption("--file <path>", "Yuklenecek dosya")
  .option("-p, --project <project>")
  .option("-e, --env <env>")
  .option("--name <name>")
  .option("--notes <notes>")
  .option("--source <ref>", "Nerede kullanildigi (runbook/dosya isaretcisi)")
  .option("--context <file>", "Gizli olmayan bağlam JSON dosyası")
  .action(async (key: string, opts: { file: string; project?: string; env?: string; name?: string; notes?: string; source?: string; context?: string }) => {
    const r = await addFileSecret({
      project: await resolveProject(opts.project),
      env: resolveEnv(opts.env),
      keyName: key,
      filePath: opts.file,
      name: opts.name,
      notes: opts.notes,
      sourceRef: opts.source,
      context: readContextFile(opts.context),
    });
    console.log(`${r.keyName} kaydedildi (${r.fileName}, ${r.size} bayt).`);
  });

program
  .command("add-fields <KEY>")
  .description(`Cok alanli kayit olustur (${STRUCTURED_SECRET_SCHEMAS.map((s) => s.type).join("|")}); alanlar tek tek sorulur`)
  .requiredOption("-t, --type <type>", "ssh | database | login")
  .option("-p, --project <project>")
  .option("-e, --env <env>")
  .option("--name <name>")
  .option("--notes <notes>")
  .option("--source <ref>", "Nerede kullanildigi (runbook/dosya isaretcisi)")
  .option("--context <file>", "Gizli olmayan bağlam JSON dosyası")
  .action(async (key: string, opts: { type: string; project?: string; env?: string; name?: string; notes?: string; source?: string; context?: string }) => {
    const schema = getStructuredSecretSchema(opts.type);
    if (!schema) throw new Error(`Bilinmeyen tip: ${opts.type}`);
    if (!process.stdin.isTTY) throw new Error("Alanlari sormak icin etkilesimli bir terminal gerekir.");

    // Alanlar terminalde sorulur; parolalar gizli okunur ve arguman/gecmise dusmez.
    const fields: Record<string, string> = {};
    for (const field of schema.fields) {
      const suffix = field.required ? "" : " (istege bagli)";
      const preset = field.defaultValue ? ` [${field.defaultValue}]` : "";
      const answer = await prompt(`${field.label}${suffix}${preset}: `, field.kind === "password");
      fields[field.key] = answer.trim() || field.defaultValue || "";
    }

    const r = await addStructuredSecret({
      project: await resolveProject(opts.project),
      env: resolveEnv(opts.env),
      keyName: key,
      type: schema.type,
      fields,
      // Degerler gizli terminal isteminden geldi; model baglamina girmedi.
      allowSecretFields: true,
      name: opts.name,
      notes: opts.notes,
      sourceRef: opts.source,
      context: readContextFile(opts.context),
    });
    console.log(`${r.keyName} kaydedildi (${r.type}): ${r.fields.join(", ")}`);
  });

const envCmd = program.command("env").description(".env islemleri");
envCmd
  .command("pull")
  .description("Projenin ortamindaki anahtarlari .env dosyasina yaz")
  .option("-p, --project <project>")
  .option("-e, --env <env>")
  .option("-o, --out <file>", "Hedef dosya", ".env")
  .action(async (opts: { project?: string; env?: string; out: string }) => {
    const r = await writeEnvFile(await resolveProject(opts.project), resolveEnv(opts.env), opts.out);
    console.log(`${r.written.length} anahtar yazildi -> ${r.path}`);
    if (r.skipped.length) console.log(`Atlanan (eski format): ${r.skipped.join(", ")}`);
    if (!r.gitignored) console.log("UYARI: dosya .gitignore'da gorunmuyor.");
  });

program
  .command("run")
  .description("Komutu anahtarlar env'e enjekte edilmis calistir: kw run -p tbr -e dev -- npm run dev")
  .option("-p, --project <project>")
  .option("-e, --env <env>")
  .allowUnknownOption()
  .argument("<cmd...>")
  .action(async (cmd: string[], opts: { project?: string; env?: string }) => {
    const [command, ...args] = cmd;
    const r = await runWithEnv(await resolveProject(opts.project), resolveEnv(opts.env), command, args, { inherit: true });
    process.exit(r.exitCode);
  });

program.command("mcp").description("MCP sunucusunu (stdio) baslat — Claude Code icin").action(async () => {
  await startMcpServer();
});

program.parseAsync(process.argv).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  // process.exit() native handle'lar (keyring) kapanmadan cikip libuv assert'i
  // tetikliyor; exitCode ile dogal kapanis.
  process.exitCode = 1;
});

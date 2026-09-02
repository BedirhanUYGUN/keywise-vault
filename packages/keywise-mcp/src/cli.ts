#!/usr/bin/env node
import { createInterface } from "node:readline";
import { Command } from "commander";
import { readConfig, writeConfig } from "./config.js";
import { startMcpServer } from "./mcp.js";
import { clearSession } from "./session.js";
import {
  addSecret,
  copySecretToClipboard,
  findOne,
  listSecrets,
  readClipboard,
  readValueForTerminal,
  resolveEnv,
  resolveProject,
  runWithEnv,
  writeEnvFile,
} from "./secrets.js";
import { currentUser, login } from "./vault.js";
import { api } from "./api.js";

const program = new Command();
program.name("kw").description("Keywise CLI / MCP — secret'lari degerlerini gostermeden kullan").version("0.1.0");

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

program
  .command("get <query>")
  .description("Anahtari bul, degerini panoya kopyala (--stdout ile yazdir)")
  .option("-p, --project <project>")
  .option("-e, --env <env>")
  .option("--stdout", "Panoya degil stdout'a yaz (dikkat: terminal gecmisine dusebilir)")
  .action(async (query: string, opts: { project?: string; env?: string; stdout?: boolean }) => {
    const s = await findOne(query, { project: opts.project ? (await resolveProject(opts.project)).id : undefined, env: opts.env ? resolveEnv(opts.env) : undefined });
    if (opts.stdout) {
      // Acik istek: pipe senaryosu (orn. `kw get X --stdout | some-tool`). Terminal gecmisine dusebilir.
      process.stdout.write(await readValueForTerminal(s));
      return;
    }
    await copySecretToClipboard(s);
    console.error(`${s.keyName} [${s.projectId}/${s.environment}] panoya kopyalandi (30 sn).`);
  });

program
  .command("add <pair>")
  .description("KEY=value kaydet (deger panodan da okunabilir: KEY=@clipboard)")
  .option("-p, --project <project>")
  .option("-e, --env <env>")
  .option("--name <name>")
  .option("--provider <provider>")
  .action(async (pair: string, opts: { project?: string; env?: string; name?: string; provider?: string }) => {
    const idx = pair.indexOf("=");
    if (idx <= 0) throw new Error("Bicim: KEY=value");
    const keyName = pair.slice(0, idx);
    let value = pair.slice(idx + 1);
    if (value === "@clipboard") value = await readClipboard();
    if (!value) throw new Error("Deger bos.");
    const r = await addSecret({ project: await resolveProject(opts.project), env: resolveEnv(opts.env), keyName, value, name: opts.name, provider: opts.provider });
    console.log(`${r.keyName} kaydedildi (${r.provider || "?"}, ${r.type}).`);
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

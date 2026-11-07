import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Copy, KeyRound, Loader2, Search, Wand2 } from "lucide-react";
import { ApiError, searchSecrets, updateProjectSecret } from "@core/api/client";
import { useAuth } from "@core/auth/AuthContext";
import { useSecretClipboard } from "@core/palette/useSecretClipboard";
import { useProjectData } from "@core/projects/ProjectDataContext";
import { upgradeLegacySecrets } from "@core/secrets/upgradeLegacySecret";
import { needsMetadataFix, normalizeSecretMetadata } from "@core/secrets/normalize";
import { SECRETS_CHANGED_EVENT } from "@core/secrets/secretEvents";
import { formatDateTimeTr } from "@core/format";
import { useAppUi } from "@core/ui/AppUiContext";
import type { Environment, Secret } from "@core/types";
import { Badge } from "@core/ui/Badge";
import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Select } from "@core/ui/Select";
import { UnlockPromptModal, type UnlockPromptState } from "@core/vault/UnlockPromptModal";

const PAGE_SIZE = 50;
const ENVIRONMENTS: Array<Environment | "all"> = ["all", "local", "dev", "prod"];
const envBadge: Record<Environment, "secondary" | "warning" | "destructive"> = {
  local: "secondary",
  dev: "warning",
  prod: "destructive",
};

/**
 * Ana ekran (plan Faz 2a): tum projelerdeki anahtarlar tek listede, son
 * guncellenen ustte. Proje/ortam/saglayici filtre olarak yanda; hiyerarsi
 * zorunlu adim olmaktan cikar. Satira tikla = kopyala.
 */
export function KeysPage() {
  const { user } = useAuth();
  const { projects } = useProjectData();
  const [query, setQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState("all");
  const [envFilter, setEnvFilter] = useState<Environment | "all">("all");
  const [providerFilter, setProviderFilter] = useState("all");
  const [items, setItems] = useState<Secret[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [secretRevision, setSecretRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [unlockPrompt, setUnlockPrompt] = useState<UnlockPromptState | null>(null);
  const [upgradeProgress, setUpgradeProgress] = useState<{ done: number; total: number } | null>(null);
  const [fixingId, setFixingId] = useState<string | null>(null);
  const [fixingAll, setFixingAll] = useState(false);
  const { showToast } = useAppUi();
  const legacyItems = useMemo(() => items.filter((s) => s.encryptionMode === "backend"), [items]);
  // Adi standarda uymayan veya saglayicisi katalog disi yazilmis kayitlar (Adim 2).
  const fixableItems = useMemo(
    () => items.filter((s) => needsMetadataFix({ keyName: s.keyName, name: s.name, provider: s.provider })),
    [items],
  );

  const promptUnlockPassword = useCallback(
    () => new Promise<string | null>((resolve) => setUnlockPrompt({ value: "", resolve })),
    [],
  );
  const { copyValue } = useSecretClipboard(promptUnlockPassword);

  useEffect(() => {
    const reload = () => setSecretRevision((current) => current + 1);
    window.addEventListener(SECRETS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(SECRETS_CHANGED_EVENT, reload);
  }, []);

  useEffect(() => {
    setOffset(0);
  }, [query, projectFilter, envFilter, providerFilter]);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const page = await searchSecrets({
          query: query.trim(),
          project: projectFilter === "all" ? undefined : projectFilter,
          environment: envFilter === "all" ? undefined : envFilter,
          provider: providerFilter === "all" ? undefined : providerFilter,
          limit: PAGE_SIZE,
          offset,
          signal: controller.signal,
        });
        setItems(page.items);
        setTotal(page.total);
      } catch (err) {
        if (controller.signal.aborted) return;
        setItems([]);
        setTotal(0);
        setError(err instanceof Error ? err.message : "Anahtarlar yüklenemedi.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, query ? 250 : 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [user, query, projectFilter, envFilter, providerFilter, offset, secretRevision]);

  const providers = useMemo(
    () => Array.from(new Set(items.map((item) => item.provider).filter(Boolean))).sort(),
    [items],
  );
  const projectName = useCallback(
    (id: string) => projects.find((project) => project.id === id)?.name ?? id,
    [projects],
  );

  const handleCopy = async (secret: Secret) => {
    setCopyingId(secret.id);
    setError("");
    try {
      await copyValue(secret);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kopyalanamadı.");
    } finally {
      setCopyingId(null);
    }
  };

  // Eski (backend) formattaki kayitlari toplu olarak zero-knowledge formata tasir;
  // degerler yalnizca bu cihazda, upgradeLegacySecret icinde gorunur.
  const handleUpgradeAll = async () => {
    if (!user || legacyItems.length === 0 || upgradeProgress) return;
    setError("");
    setUpgradeProgress({ done: 0, total: legacyItems.length });
    try {
      const result = await upgradeLegacySecrets(legacyItems, user.id, promptUnlockPassword, (done, total) =>
        setUpgradeProgress({ done, total }),
      );
      if (result.failed.length === 0) {
        showToast(`${result.upgraded.length} kayıt yeni şifrelemeye taşındı`, "success");
      } else {
        setError(
          `${result.upgraded.length} kayıt taşındı, ${result.failed.length} başarısız: ` +
            result.failed.map((f) => `${f.keyName} (${f.error})`).join("; "),
        );
      }
      setOffset((current) => current); // ayni sayfayi yeniden yukle
      setItems((current) => current.map((s) => (result.upgraded.includes(s.keyName) && s.encryptionMode === "backend" ? { ...s, encryptionMode: "client" as const } : s)));
    } finally {
      setUpgradeProgress(null);
    }
  };

  // Metadata duzeltme: yalnizca ad/saglayici/keyName PATCH'lenir, degere dokunulmaz.
  const applyMetadataFix = async (secret: Secret) => {
    const normalized = normalizeSecretMetadata({
      keyName: secret.keyName,
      name: secret.name,
      provider: secret.provider,
    });
    await updateProjectSecret({
      secretId: secret.id,
      payload: { name: normalized.name, provider: normalized.provider, keyName: normalized.keyName },
    });
    setItems((current) =>
      current.map((item) => (item.id === secret.id ? { ...item, ...normalized } : item)),
    );
    return normalized;
  };

  const handleFix = async (secret: Secret) => {
    if (fixingId || fixingAll) return;
    setFixingId(secret.id);
    setError("");
    try {
      const normalized = await applyMetadataFix(secret);
      showToast(`${normalized.keyName} olarak düzeltildi`, "success");
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 409
          ? `${secret.keyName} düzeltilemedi: bu ortamda aynı adla bir anahtar zaten var.`
          : err instanceof Error
            ? err.message
            : "Düzeltilemedi.",
      );
    } finally {
      setFixingId(null);
    }
  };

  const handleFixAll = async () => {
    if (fixingAll || fixableItems.length === 0) return;
    setFixingAll(true);
    setError("");
    const failed: string[] = [];
    let fixed = 0;
    try {
      for (const secret of fixableItems) {
        try {
          await applyMetadataFix(secret);
          fixed += 1;
        } catch (err) {
          failed.push(
            err instanceof ApiError && err.status === 409
              ? `${secret.keyName} (aynı ad zaten var)`
              : secret.keyName,
          );
        }
      }
      if (failed.length === 0) {
        showToast(`${fixed} kayıt standarda çekildi`, "success");
      } else {
        setError(`${fixed} kayıt düzeltildi, ${failed.length} başarısız: ${failed.join("; ")}`);
      }
    } finally {
      setFixingAll(false);
    }
  };

  if (!user) return null;

  const hasFilters = query.trim() || projectFilter !== "all" || envFilter !== "all" || providerFilter !== "all";

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <KeyRound className="h-6 w-6 text-[var(--muted-foreground)]" />
          <h1 className="text-2xl font-semibold text-[var(--foreground)]">Anahtarlar</h1>
          {!loading && <span className="text-sm text-[var(--muted-foreground)]">{total} kayıt</span>}
        </div>
        <div className="flex items-center gap-3">
          {fixableItems.length > 0 && (
            <Button size="sm" variant="outline" onClick={() => void handleFixAll()} disabled={fixingAll || fixingId !== null}>
              {fixingAll ? "Düzeltiliyor…" : `${fixableItems.length} kaydın adını düzelt`}
            </Button>
          )}
          {legacyItems.length > 0 && (
            <Button size="sm" variant="outline" onClick={() => void handleUpgradeAll()} disabled={upgradeProgress !== null}>
              {upgradeProgress
                ? `Yükseltiliyor ${upgradeProgress.done}/${upgradeProgress.total}…`
                : `Eski formattaki ${legacyItems.length} kaydı yükselt`}
            </Button>
          )}
          <p className="text-xs text-[var(--muted-foreground)]">
            Eklemek için <kbd className="rounded border border-[var(--border)] bg-[var(--muted)] px-1.5 text-[11px]">Ctrl K</kbd> ile yapıştır.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Ad, kullanım amacı, IP veya proje…"
            className="pl-8"
            aria-label="Anahtar ara"
          />
        </div>
        <Select value={projectFilter} onChange={(event) => setProjectFilter(event.target.value)} className="w-auto min-w-[150px]" aria-label="Proje filtresi">
          <option value="all">Tüm projeler</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>{project.name}</option>
          ))}
        </Select>
        <Select value={envFilter} onChange={(event) => setEnvFilter(event.target.value as Environment | "all")} className="w-auto min-w-[120px]" aria-label="Ortam filtresi">
          {ENVIRONMENTS.map((env) => (
            <option key={env} value={env}>{env === "all" ? "Tüm ortamlar" : env}</option>
          ))}
        </Select>
        <Select value={providerFilter} onChange={(event) => setProviderFilter(event.target.value)} className="w-auto min-w-[150px]" aria-label="Sağlayıcı filtresi">
          <option value="all">Tüm sağlayıcılar</option>
          {providers.map((provider) => (
            <option key={provider} value={provider}>{provider}</option>
          ))}
        </Select>
      </div>

      {error && (
        <div className="rounded-md border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive-text)]">
          {error}
        </div>
      )}

      {/* Dar ekranda tablo ezilmek yerine yatay kayar. */}
      <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
        {loading && items.length === 0 && (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-[var(--muted-foreground)]">
            <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
          </div>
        )}
        {!loading && items.length === 0 && (
          <div className="space-y-2 py-12 text-center text-sm text-[var(--muted-foreground)]">
            <p>{hasFilters ? "Eşleşen anahtar yok." : "Henüz anahtar yok."}</p>
            {!hasFilters && (
              <p>
                <kbd className="rounded border border-[var(--border)] bg-[var(--muted)] px-1.5 text-[11px]">Ctrl K</kbd> ile bir API key yapıştır ya da{" "}
                <Link to="/projects" className="text-[var(--primary-text)] hover:underline">Projeler</Link>'den ekle.
              </p>
            )}
          </div>
        )}
        {items.length > 0 && (
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-[var(--muted)] text-left text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
              <tr>
                <th className="px-4 py-2 font-medium">Anahtar</th>
                <th className="px-4 py-2 font-medium">Proje</th>
                <th className="px-4 py-2 font-medium">Ortam</th>
                <th className="hidden px-4 py-2 font-medium md:table-cell">Güncellendi</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {items.map((secret) => (
                <tr
                  key={secret.id}
                  className="cursor-pointer hover:bg-[var(--accent)]/60"
                  onClick={() => void handleCopy(secret)}
                  title="Değeri panoya kopyala"
                >
                  <td className="px-4 py-2.5">
                    <div className="font-medium">{secret.name}</div>
                    <div className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                      <code>{secret.keyName}</code>
                      {secret.provider && <span>· {secret.provider}</span>}
                      {secret.encryptionMode === "backend" && (
                        <Badge variant="warning" className="text-[11px]">eski format</Badge>
                      )}
                      {needsMetadataFix({ keyName: secret.keyName, name: secret.name, provider: secret.provider }) && (
                        <Badge variant="warning" className="text-[11px]">ad standart dışı</Badge>
                      )}
                    </div>
                    {secret.context?.description && (
                      <p className="mt-1 line-clamp-2 max-w-md text-xs text-[var(--muted-foreground)]">{secret.context.description}</p>
                    )}
                    {(secret.context?.permissions?.length || secret.context?.resource || secret.context?.host) && (
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
                        {secret.context.permissions?.map((permission) => <Badge key={permission} variant="outline" className="text-[11px]">{permission}</Badge>)}
                        {secret.context.resource && <span>{secret.context.resource}</span>}
                        {secret.context.host && <span>{secret.context.serverName ? `${secret.context.serverName} · ` : ""}{secret.context.host}</span>}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-[var(--muted-foreground)]">{projectName(secret.projectId)}</td>
                  <td className="px-4 py-2.5">
                    <Badge variant={envBadge[secret.environment]}>{secret.environment}</Badge>
                  </td>
                  <td className="hidden px-4 py-2.5 text-xs text-[var(--muted-foreground)] md:table-cell">
                    {formatDateTimeTr(secret.updatedAt)}
                  </td>
                  <td className="px-2 py-2.5">
                    <div className="flex items-center justify-end gap-1">
                      {needsMetadataFix({ keyName: secret.keyName, name: secret.name, provider: secret.provider }) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`${secret.keyName} adını düzelt`}
                          title={`→ ${normalizeSecretMetadata({ keyName: secret.keyName, name: secret.name, provider: secret.provider }).keyName}`}
                          disabled={fixingId === secret.id || fixingAll}
                          onClick={(event) => {
                            event.stopPropagation();
                            void handleFix(secret);
                          }}
                        >
                          {fixingId === secret.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`${secret.keyName} kopyala`}
                        disabled={copyingId === secret.id}
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleCopy(secret);
                        }}
                      >
                        {copyingId === secret.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />}
                      </Button>
                      <Link
                        to={`/projects?project=${encodeURIComponent(secret.projectId)}&env=${secret.environment}&secret=${encodeURIComponent(secret.id)}`}
                        className="rounded p-1.5 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                        aria-label={`${secret.keyName} kaydını aç`}
                        onClick={(event) => event.stopPropagation()}
                      >
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between text-sm text-[var(--muted-foreground)]">
          <span>{offset + 1}–{Math.min(offset + PAGE_SIZE, total)} / {total}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Önceki</Button>
            <Button variant="outline" size="sm" disabled={offset + PAGE_SIZE >= total || loading} onClick={() => setOffset(offset + PAGE_SIZE)}>Sonraki</Button>
          </div>
        </div>
      )}

      <UnlockPromptModal
        prompt={unlockPrompt}
        onChange={(value) => setUnlockPrompt((current) => (current ? { ...current, value } : current))}
        onCancel={() => {
          unlockPrompt?.resolve(null);
          setUnlockPrompt(null);
        }}
        onSubmit={() => {
          if (!unlockPrompt) return;
          unlockPrompt.resolve(unlockPrompt.value);
          setUnlockPrompt(null);
        }}
      />
    </div>
  );
}

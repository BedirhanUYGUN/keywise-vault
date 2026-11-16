import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronRight, Clock3, Cloud, Copy, Database, FileKey, FolderClosed, KeyRound, Loader2, Plus, Search, Send, ShieldCheck, Terminal, Wand2 } from "lucide-react";
import { ApiError, searchSecrets, updateProjectSecret } from "@core/api/client";
import { useAuth } from "@core/auth/AuthContext";
import { useSecretClipboard } from "@core/palette/useSecretClipboard";
import { CommandPalette } from "@core/palette/CommandPalette";
import { useProjectData } from "@core/projects/ProjectDataContext";
import { upgradeLegacySecrets } from "@core/secrets/upgradeLegacySecret";
import { needsMetadataFix, normalizeSecretMetadata } from "@core/secrets/normalize";
import { SECRETS_CHANGED_EVENT } from "@core/secrets/secretEvents";
import { FILE_SECRET_TYPE, getStructuredSecretSchema } from "@core/secrets/secretFields";
import { useAppUi } from "@core/ui/AppUiContext";
import type { Environment, Secret } from "@core/types";
import { Badge } from "@core/ui/Badge";
import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Select } from "@core/ui/Select";
import { UnlockPromptModal, type UnlockPromptState } from "@core/vault/UnlockPromptModal";
import "./KeysPage.css";

const PAGE_SIZE = 50;
const ENVIRONMENTS: Array<Environment | "all"> = ["all", "local", "dev", "prod"];
const environmentLabels: Record<Environment, string> = { local: "Yerel", dev: "Geliştirme", prod: "Üretim" };

function RecordIcon({ secret }: { secret: Secret }) {
  const type = secret.type.toLowerCase();
  if (type === "ssh") return <Terminal aria-hidden="true" />;
  if (type === "database") return <Database aria-hidden="true" />;
  if (type === FILE_SECRET_TYPE) return <FileKey aria-hidden="true" />;
  if (secret.provider.toLowerCase().includes("cloud")) return <Cloud aria-hidden="true" />;
  if (secret.provider.toLowerCase().includes("resend")) return <Send aria-hidden="true" />;
  return <KeyRound aria-hidden="true" />;
}

/**
 * Ana ekran (plan Faz 2a): tum projelerdeki anahtarlar tek listede, son
 * guncellenen ustte. Proje/ortam/saglayici filtre olarak yanda; hiyerarsi
 * zorunlu adim olmaktan cikar. Kayit adi detaylari acar; kopyalama ayri
 * dugmededir. Cok alanli ve dosya kayitlari mevcut proje detayina gider.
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
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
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
    if (!copiedId) return;
    const timer = window.setTimeout(() => setCopiedId(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedId]);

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
        if (!controller.signal.aborted) {
          setItems(page.items);
          setTotal(page.total);
        }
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
    () => Array.from(new Set([...items.map((item) => item.provider), providerFilter === "all" ? "" : providerFilter].filter(Boolean))).sort(),
    [items, providerFilter],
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
      setCopiedId(secret.id);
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

  const hasFilters = Boolean(query.trim() || projectFilter !== "all" || envFilter !== "all" || providerFilter !== "all");
  const clearFilters = () => {
    setQuery("");
    setProjectFilter("all");
    setEnvFilter("all");
    setProviderFilter("all");
    setOffset(0);
  };

  return (
    <div className="keys-page">
      <div className="keys-heading">
        <div>
          <h1>Anahtarlar</h1>
          <p>Kaydet, kolayca bul, ihtiyacın olduğunda kullan.</p>
        </div>
        <Button className="keys-new" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />Yeni kayıt
        </Button>
      </div>

      <div className="keys-search">
        <Search aria-hidden="true" />
        <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
          placeholder="Ad, kullanım amacı, IP veya sağlayıcı ara…" aria-label="Anahtar ara" autoComplete="off" spellCheck={false} />
        <kbd aria-hidden="true">Ctrl K</kbd>
      </div>
      <div className="keys-filters">
        <Select value={projectFilter} onChange={(event) => setProjectFilter(event.target.value)} aria-label="Proje filtresi">
          <option value="all">Tüm projeler</option>
          {projects.filter((project) => project.readEnvironments?.length !== 0).map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </Select>
        <Select value={envFilter} onChange={(event) => setEnvFilter(event.target.value as Environment | "all")} aria-label="Ortam filtresi">
          {ENVIRONMENTS.map((env) => <option key={env} value={env}>{env === "all" ? "Tüm ortamlar" : environmentLabels[env]}</option>)}
        </Select>
        <Select value={providerFilter} onChange={(event) => setProviderFilter(event.target.value)} aria-label="Sağlayıcı filtresi">
          <option value="all">Tüm sağlayıcılar</option>
          {providers.map((provider) => <option key={provider} value={provider}>{provider}</option>)}
        </Select>
        <span className="keys-filter-note">Değerler her zaman gizli</span>
      </div>

      {(fixableItems.length > 0 || legacyItems.length > 0) && (
        <div className="keys-maintenance">
          {fixableItems.length > 0 && <Button size="sm" variant="outline" onClick={() => void handleFixAll()} disabled={fixingAll || fixingId !== null}>
            {fixingAll ? "Düzeltiliyor…" : fixableItems.length + " kaydın adını düzelt"}
          </Button>}
          {legacyItems.length > 0 && <Button size="sm" variant="outline" onClick={() => void handleUpgradeAll()} disabled={upgradeProgress !== null}>
            {upgradeProgress ? "Yükseltiliyor " + upgradeProgress.done + "/" + upgradeProgress.total + "…" : "Eski formattaki " + legacyItems.length + " kaydı yükselt"}
          </Button>}
        </div>
      )}
      {error && <div className="keys-error" role="alert">{error}<Button variant="ghost" size="sm" onClick={() => setSecretRevision((value) => value + 1)}>Yeniden dene</Button></div>}

      <div className="keys-list-heading">
        <span role="status" aria-live="polite">{loading ? "Yükleniyor…" : total + " kayıt"}</span>
        <span><Clock3 aria-hidden="true" />Son güncellenenler</span>
      </div>
      <div className="keys-list" aria-busy={loading}>
        {loading && items.length === 0 && <div className="keys-empty" role="status"><Loader2 className="animate-spin" aria-hidden="true" />Anahtarlar yükleniyor…</div>}
        {!loading && !error && items.length === 0 && (
          <div className="keys-empty">
            {hasFilters ? <Search aria-hidden="true" /> : <KeyRound aria-hidden="true" />}
            <h2>{hasFilters ? "Bir eşleşme bulamadık" : "İlk anahtarını ekle"}</h2>
            <p>{hasFilters ? "Daha kısa bir ad dene veya proje ve ortam filtrelerini kaldır." : "Kopyaladığın bir API anahtarıyla başlayabilirsin. Diğer ayrıntıları sonra tamamlarsın."}</p>
            {hasFilters ? <Button variant="outline" onClick={clearFilters}>Aramayı ve filtreleri temizle</Button> : <Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" aria-hidden="true" />Yeni kayıt</Button>}
          </div>
        )}
        {items.length > 0 && <ul aria-label="Anahtar kayıtları" className="keys-records">
          {items.map((secret) => {
            const href = "/projects?project=" + encodeURIComponent(secret.projectId) + "&env=" + encodeURIComponent(secret.environment) + "&secret=" + encodeURIComponent(secret.id);
            const multiField = Boolean(getStructuredSecretSchema(secret.type));
            const file = secret.type.toLowerCase() === FILE_SECRET_TYPE;
            return <li key={secret.id} className="keys-record">
              <div className="keys-record-content">
                <Link to={href} className="keys-record-main" aria-label={(secret.name || secret.keyName) + " kaydını aç"}>
                  <span className="keys-record-icon"><RecordIcon secret={secret} /></span>
                  <span className="keys-record-text">
                    <span className="keys-record-name">{secret.name || secret.keyName}</span>
                    <span className="keys-record-key">{secret.provider && <span>{secret.provider}<span aria-hidden="true"> · </span></span>}<code>{secret.keyName}</code></span>
                    {secret.context?.description && <span className="keys-record-description">{secret.context.description}</span>}
                  </span>
                </Link>
                {(secret.context?.permissions?.length || secret.context?.resource || secret.context?.host || secret.encryptionMode === "backend" || needsMetadataFix(secret)) && <div className="keys-context">
                  {secret.context?.permissions?.map((permission) => <Badge key={permission} variant="outline">{permission}</Badge>)}
                  {secret.context?.resource && <span>{secret.context.resource}</span>}
                  {secret.context?.host && <span>{secret.context.serverName ? secret.context.serverName + " · " : ""}{secret.context.host}</span>}
                  {secret.encryptionMode === "backend" && <Badge variant="warning">eski format</Badge>}
                  {needsMetadataFix(secret) && <Badge variant="warning">ad standart dışı</Badge>}
                </div>}
              </div>
              <div className="keys-record-meta">
                <span className="keys-project"><FolderClosed aria-hidden="true" />{projectName(secret.projectId)}</span>
                <span className={"keys-env keys-env-" + secret.environment}>{environmentLabels[secret.environment]}</span>
              </div>
              <div className="keys-record-actions">
                {needsMetadataFix(secret) && <Button variant="ghost" size="icon" aria-label={secret.keyName + " adını düzelt"} disabled={fixingId === secret.id || fixingAll} onClick={() => void handleFix(secret)}>
                  {fixingId === secret.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Wand2 className="h-4 w-4" aria-hidden="true" />}
                </Button>}
                {file || multiField ? <Link to={href} className="keys-open-fields" aria-label={secret.keyName + (file ? " dosyasını aç" : " alanlarını gör")}>{file ? "Dosyayı aç" : "Alanları gör"}</Link> :
                  <Button variant="outline" size="sm" className={"keys-copy" + (copiedId === secret.id ? " keys-copied" : "")} aria-label={secret.keyName + " kopyala"} disabled={copyingId !== null} onClick={() => void handleCopy(secret)}>
                    {copyingId === secret.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : copiedId === secret.id ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                    {copiedId === secret.id ? "Kopyalandı" : "Kopyala"}
                  </Button>}
                <Link to={href} className="keys-detail-link" aria-label={secret.keyName + " kaydını aç"}><ChevronRight aria-hidden="true" /></Link>
              </div>
            </li>;
          })}
        </ul>}
      </div>
      {total > PAGE_SIZE && <div className="keys-pagination">
        <span>{offset + 1}–{Math.min(offset + PAGE_SIZE, total)} / {total}</span>
        <div><Button variant="outline" size="sm" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Önceki</Button><Button variant="outline" size="sm" disabled={offset + PAGE_SIZE >= total || loading} onClick={() => setOffset(offset + PAGE_SIZE)}>Sonraki</Button></div>
      </div>}
      <footer className="keys-footer"><span><ShieldCheck aria-hidden="true" />Gizli değerler listede gösterilmez.</span><span><kbd>Ctrl K</kbd> hızlı ara veya ekle</span></footer>
      {createOpen && <CommandPalette open initialMode="add" onClose={() => setCreateOpen(false)} />}
      <UnlockPromptModal prompt={unlockPrompt} onChange={(value) => setUnlockPrompt((current) => current ? { ...current, value } : current)} onCancel={() => { unlockPrompt?.resolve(null); setUnlockPrompt(null); }} onSubmit={() => { if (unlockPrompt) { unlockPrompt.resolve(unlockPrompt.value); setUnlockPrompt(null); } }} />
    </div>
  );
}

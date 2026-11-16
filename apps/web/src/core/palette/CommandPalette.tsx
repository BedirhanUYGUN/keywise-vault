import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Eye, EyeOff, Loader2, Plus, Search, Sparkles } from "lucide-react";
import { createProjectSecret, searchSecrets } from "@core/api/client";
import { useAuth } from "@core/auth/AuthContext";
import { encryptSecretValue } from "@core/crypto/vaultCrypto";
import { assertVaultGeneration, getVaultGeneration, subscribeVaultLock } from "@core/crypto/vaultLifecycle";
import { getProjectVaultKey } from "@core/crypto/vaultSession";
import { useProjectData } from "@core/projects/ProjectDataContext";
import { humanizeKeyName, suggestFromInput } from "@core/secrets/detectProvider";
import { normalizeSecretMetadata } from "@core/secrets/normalize";
import { normalizeSecretContext } from "@core/secrets/secretContext";
import { SECRETS_CHANGED_EVENT } from "@core/secrets/secretEvents";
import { readQuickAddDefaults, writeQuickAddDefaults } from "@core/secrets/quickAddDefaults";
import type { Environment, Secret, SecretContext } from "@core/types";
import { useAppUi } from "@core/ui/AppUiContext";
import { Badge } from "@core/ui/Badge";
import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { Modal } from "@core/ui/Modal";
import { Select } from "@core/ui/Select";
import { cn } from "@core/ui/cn";
import { SecretContextFields } from "@features/projects/components/SecretContextFields";
import { useSecretClipboard } from "./useSecretClipboard";

type Mode = "search" | "add";
const ENVIRONMENTS: Environment[] = ["local", "dev", "prod"];
const TYPE_OPTIONS = ["key", "token", "endpoint", "url", "credential", "certificate"];
const envBadge: Record<Environment, "secondary" | "warning" | "destructive"> = {
  local: "secondary",
  dev: "warning",
  prod: "destructive",
};

type AddForm = {
  name: string;
  provider: string;
  type: string;
  keyName: string;
  tags: string;
  notes: string;
  context?: SecretContext;
};

/**
 * Ctrl+K paleti (plan Faz 2b/2c). Tek kutu, iki mod:
 * - yazarsan ARAR (ad, key adi, provider, etiket) -> Enter degeri kopyalar,
 *   Shift+Enter kaydi Projeler'de acar;
 * - yapistirirsan daima EKLE'ye gecer: provider/tip/ad
 *   otomatik onerilir, proje/ortam son kullanilan, Enter kaydeder.
 */
export function CommandPalette({ open, onClose, initialMode = null }: { open: boolean; onClose: () => void; initialMode?: Mode | null }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { projects, refreshProjects } = useProjectData();
  const { showToast } = useAppUi();

  const [input, setInput] = useState("");
  const [forcedMode, setForcedMode] = useState<Mode | null>(initialMode);
  const [results, setResults] = useState<Secret[]>([]);
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showValue, setShowValue] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [form, setForm] = useState<AddForm>({ name: "", provider: "", type: "key", keyName: "", tags: "", notes: "" });
  const [projectId, setProjectId] = useState<string>("");
  const [environment, setEnvironment] = useState<Environment>("dev");
  const [unlockPrompt, setUnlockPrompt] = useState<{ value: string; resolve: (password: string | null) => void } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastSuggestionKey = useRef<string>("");
  const editedFields = useRef({ name: false, keyName: false });
  const createMode = initialMode === "add";
  const writableProjects = projects.filter((project) => project.editEnvironments?.length !== 0);
  const targetProject = writableProjects.find((project) => project.id === projectId) ?? writableProjects[0];
  const writableEnvironments = targetProject ? targetProject.editEnvironments ?? ENVIRONMENTS : [];
  const targetEnvironment = writableEnvironments.includes(environment) ? environment : writableEnvironments[0];

  const suggestion = useMemo(() => suggestFromInput(input), [input]);
  // Kaydetmeden once formun standarda cekilmis hali (alan altindaki on izleme).
  const normalizedPreview = useMemo(
    () => normalizeSecretMetadata({ keyName: form.keyName, name: form.name, provider: form.provider }),
    [form.keyName, form.name, form.provider],
  );
  const looksLikeSecret = useMemo(() => {
    const value = suggestion.value;
    if (!value) return false;
    if (suggestion.guess || suggestion.keyNameFromInput) return true;
    // Bosluksuz, uzun ve karisik bir dize: muhtemelen yapistirilmis bir deger.
    return value.length >= 24 && !/\s/.test(value) && /[0-9]/.test(value) && /[A-Za-z]/.test(value);
  }, [suggestion]);
  const mode: Mode = forcedMode ?? (looksLikeSecret ? "add" : "search");

  const promptUnlockPassword = useCallback(
    () => new Promise<string | null>((resolve) => setUnlockPrompt({ value: "", resolve })),
    [],
  );
  const { copyValue } = useSecretClipboard(promptUnlockPassword);
  useEffect(() => subscribeVaultLock(() => {
    setInput("");
    setForcedMode(null);
    setForm({ name: "", provider: "", type: "key", keyName: "", tags: "", notes: "" });
    setShowValue(false);
    setShowDetails(false);
    setUnlockPrompt(current => { current?.resolve(null); return null; });
    lastSuggestionKey.current = "";
    onClose();
  }), [onClose]);

  // Acilista sifirla ve son kullanilan proje/ortami yukle.
  useEffect(() => {
    if (!open) return;
    setInput("");
    setForcedMode(initialMode);
    setResults([]);
    setActiveIndex(0);
    setError("");
    setShowValue(false);
    setShowDetails(false);
    setUnlockPrompt(null);
    lastSuggestionKey.current = "";
    editedFields.current = { name: false, keyName: false };
    setForm({ name: "", provider: "", type: "key", keyName: "", tags: "", notes: "" });
    const defaults = readQuickAddDefaults();
    setProjectId(defaults.projectId ?? "");
    setEnvironment(defaults.environment);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open, initialMode]);

  // Oneriyi forma yaz (kullanici elle degistirmisse ezme: sadece girdi degisince).
  useEffect(() => {
    if (mode !== "add") return;
    const key = `${suggestion.value}|${suggestion.keyNameFromInput ?? ""}`;
    if (key === lastSuggestionKey.current) return;
    lastSuggestionKey.current = key;
    const guess = suggestion.guess;
    const keyName = suggestion.keyNameFromInput ?? guess?.keyName ?? "";
    setForm((current) => ({
      ...current,
      name: editedFields.current.name ? current.name : suggestion.keyNameFromInput && !guess ? humanizeKeyName(suggestion.keyNameFromInput) : guess?.name ?? (keyName ? humanizeKeyName(keyName) : ""),
      provider: guess?.provider ?? "",
      type: guess?.type ?? "key",
      keyName: editedFields.current.keyName ? current.keyName : keyName,
    }));
  }, [mode, suggestion]);

  // Arama: 250ms debounce.
  useEffect(() => {
    if (!open || mode !== "search") return;
    const query = input.trim();
    if (!query) {
      setResults([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const page = await searchSecrets({ query, limit: 8, signal: controller.signal });
        setResults(page.items);
        setActiveIndex(0);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Arama başarısız.");
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [input, mode, open]);

  const projectName = useCallback(
    (id: string) => projects.find((project) => project.id === id)?.name ?? "—",
    [projects],
  );

  const handleCopy = async (secret: Secret) => {
    setBusy(true);
    setError("");
    try {
      await copyValue(secret);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kopyalanamadı.");
    } finally {
      setBusy(false);
    }
  };

  const openInProjects = (secret: Secret) => {
    onClose();
    navigate(`/projects?project=${encodeURIComponent(secret.projectId)}&env=${secret.environment}&secret=${encodeURIComponent(secret.id)}`);
  };

  const handleSave = async () => {
    if (!user) return;
    const generation = getVaultGeneration();
    const project = targetProject;
    const value = suggestion.value;
    // Ad/saglayici normalizasyonu (Temizlik plani Adim 2): kayit tek forma girer.
    const normalized = normalizeSecretMetadata({
      keyName: form.keyName || (createMode ? form.name : ""),
      name: form.name,
      provider: form.provider,
    });
    const name = normalized.name;
    const keyName = normalized.keyName;
    if (!project || !targetEnvironment) {
      setError("Kayıt ekleyebileceğin bir proje ortamı yok.");
      return;
    }
    if (!value || !name || !keyName) {
      setError("Değer, ad ve ortam değişken adı zorunludur.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const projectKey = await getProjectVaultKey(
        { projectId: project.id, userId: user.id, allowCreate: (project.keyCount ?? 0) === 0 },
        promptUnlockPassword,
      );
      assertVaultGeneration(generation);
      const encryptedValue = await encryptSecretValue(value, projectKey);
      assertVaultGeneration(generation);
      await createProjectSecret({
        projectId: project.id,
        payload: {
          name,
          provider: normalized.provider,
          type: form.type || "key",
          environment: targetEnvironment,
          keyName,
          encryptedValue,
          tags: form.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
          notes: form.notes,
          context: normalizeSecretContext(form.context) ?? {},
        },
      });
      writeQuickAddDefaults({ projectId: project.id, environment: targetEnvironment });
      showToast(`${keyName} kaydedildi · ${project.name} · ${targetEnvironment}`, "success");
      window.dispatchEvent(new Event(SECRETS_CHANGED_EVENT));
      void refreshProjects();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    // Kisa yollar yalnizca ana girise aittir. Diger kontroller kendi Enter
    // davranisini korur; IME onay tusu ise kaydetme/kopyalama yapmamalidir.
    if (
      unlockPrompt || event.defaultPrevented || event.target !== inputRef.current ||
      event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
    ) return;
    if (mode === "search") {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((index) => Math.min(index + 1, Math.max(results.length - 1, 0)));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((index) => Math.max(index - 1, 0));
      } else if (event.key === "Enter" && results[activeIndex]) {
        event.preventDefault();
        if (event.shiftKey) openInProjects(results[activeIndex]);
        else void handleCopy(results[activeIndex]);
      }
    } else if (event.key === "Enter" && !event.shiftKey && !busy) {
      event.preventDefault();
      void handleSave();
    }
  };

  const submitUnlock = () => {
    if (!unlockPrompt) return;
    unlockPrompt.resolve(unlockPrompt.value || null);
    setUnlockPrompt(null);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={createMode ? "Yeni kayıt" : mode === "add" ? "Hızlı ekle" : "Ara veya yapıştır"}
      className={createMode ? "max-w-lg overflow-y-auto" : "max-w-2xl"}
      busy={busy}
    >
      <div className="flex flex-col gap-3" onKeyDown={onKeyDown}>
        {createMode && (
          <>
            <p className="mb-2 text-sm text-[var(--muted-foreground)]">Bir ad ver, değeri yapıştır ve kaydet.</p>
            <div className="space-y-2">
              <Label htmlFor="palette-new-name">Kaydın adı</Label>
              <Input id="palette-new-name" value={form.name} placeholder="Örn. Mağaza ödeme anahtarı" disabled={busy}
                onChange={(event) => { editedFields.current.name = true; setForm((current) => ({ ...current, name: event.target.value })); }} />
            </div>
            <Label htmlFor="palette-value">Gizli değer</Label>
          </>
        )}
        <div className="relative">
          {mode === "add" ? (
            <Plus className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
          ) : (
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
          )}
          <Input
            ref={inputRef}
            id="palette-value"
            aria-label={createMode ? "Gizli değer" : "Ara veya secret yapıştır"}
            placeholder={createMode ? "API anahtarını veya KEY=value yapıştır…" : "Anahtar ara… ya da bir API key / KEY=value yapıştır"}
            value={input}
            type={mode === "add" && !showValue ? "password" : "text"}
            onChange={(event) => {
              setInput(event.target.value);
              setError("");
            }}
            onPaste={() => {
              // Pano degeri taninmasa bile arama URL'sine gitmemeli.
              // Varsayilan yapistirma davranisini koru; yalnizca modu degistir.
              setForcedMode("add");
              setShowValue(false);
              setResults([]);
              setSearching(false);
              setError("");
            }}
            autoComplete="off"
            spellCheck={false}
            className="pl-9 pr-24 font-mono text-sm"
            disabled={busy}
          />
          <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
            {mode === "add" && (
              <button
                type="button"
                className="rounded p-1 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                onClick={() => setShowValue((v) => !v)}
                aria-label={showValue ? "Değeri gizle" : "Değeri göster"}
              >
                {showValue ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            )}
            {!createMode && <button
              type="button"
              className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[11px] uppercase tracking-wide text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              onClick={() => {
                setInput("");
                setResults([]);
                setSearching(false);
                setShowValue(false);
                setError("");
                setForcedMode(mode === "add" ? "search" : "add");
                inputRef.current?.focus();
              }}
              title="Ara / Ekle modunu değiştir"
            >
              {mode === "add" ? "Ekle" : "Ara"}
            </button>}
          </div>
        </div>

        {error && (
          <div className="rounded-md border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-3 py-2 text-sm text-[var(--destructive-text)]">
            {error}
          </div>
        )}

        {unlockPrompt && (
          <form
            className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--muted)] p-3"
            onSubmit={(event) => {
              event.preventDefault();
              submitUnlock();
            }}
          >
            <Label htmlFor="palette-unlock">Vault kilitli — giriş şifreniz</Label>
            <div className="flex gap-2">
              <Input
                id="palette-unlock"
                type="password"
                autoFocus
                autoComplete="current-password"
                value={unlockPrompt.value}
                onChange={(event) => setUnlockPrompt((current) => (current ? { ...current, value: event.target.value } : current))}
              />
              <Button type="submit" disabled={!unlockPrompt.value}>Aç</Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  unlockPrompt.resolve(null);
                  setUnlockPrompt(null);
                }}
              >
                Vazgeç
              </Button>
            </div>
          </form>
        )}

        {mode === "search" && (
          <div className="min-h-[6rem]">
            {!input.trim() && (
              <p className="px-1 py-6 text-center text-sm text-[var(--muted-foreground)]">
                Ad, ortam değişkeni, sağlayıcı veya etiket yaz. <kbd className="rounded border border-[var(--border)] px-1">Enter</kbd> kopyalar,{" "}
                <kbd className="rounded border border-[var(--border)] px-1">Shift</kbd>+<kbd className="rounded border border-[var(--border)] px-1">Enter</kbd> kaydı açar.
                Bir değer yapıştırırsan ekleme moduna geçer.
              </p>
            )}
            {searching && <p className="px-1 py-2 text-xs text-[var(--muted-foreground)]">Aranıyor…</p>}
            {!searching && input.trim() && results.length === 0 && (
              <p className="px-1 py-6 text-center text-sm text-[var(--muted-foreground)]">Sonuç yok.</p>
            )}
            <ul role="listbox" aria-label="Arama sonuçları" className="divide-y divide-[var(--border)]">
              {results.map((secret, index) => (
                <li
                  key={secret.id}
                  role="option"
                  aria-selected={index === activeIndex}
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-3 px-2 py-2 text-sm",
                    index === activeIndex ? "bg-[var(--accent)]" : "hover:bg-[var(--accent)]/60",
                  )}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => void handleCopy(secret)}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{secret.name}</span>
                      <code className="truncate text-xs text-[var(--muted-foreground)]">{secret.keyName}</code>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                      <span>{projectName(secret.projectId)}</span>
                      <Badge variant={envBadge[secret.environment]} className="text-[11px]">{secret.environment}</Badge>
                      {secret.provider && <span>{secret.provider}</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="shrink-0 rounded p-1 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                    title="Projeler'de aç"
                    onClick={(event) => {
                      event.stopPropagation();
                      openInProjects(secret);
                    }}
                  >
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {mode === "add" && (
          <div className="space-y-3">
            {suggestion.guess && (
              <p className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                <Sparkles className="h-3.5 w-3.5 text-brand-400" />
                {suggestion.guess.provider} olarak tanındı
                {suggestion.guess.confidence === "medium" ? " (kontrol et)" : ""}; alanları düzenleyebilirsin.
              </p>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {!createMode && <div className="space-y-1">
                <Label htmlFor="qa-keyname">Ortam değişken adı</Label>
                <Input
                  id="qa-keyname"
                  value={form.keyName}
                  onChange={(event) => { editedFields.current.keyName = true; setForm((f) => ({ ...f, keyName: event.target.value })); }}
                  placeholder="STRIPE_SECRET_KEY"
                  className="font-mono text-sm uppercase"
                />
                {normalizedPreview.keyName && normalizedPreview.keyName !== form.keyName.trim() && (
                  <p className="text-xs text-[var(--muted-foreground)]">
                    → <code className="font-mono">{normalizedPreview.keyName}</code> olarak kaydedilecek
                  </p>
                )}
              </div>}
              {!createMode && <div className="space-y-1">
                <Label htmlFor="qa-name">Ad</Label>
                <Input
                  id="qa-name"
                  value={form.name}
                  onChange={(event) => { editedFields.current.name = true; setForm((f) => ({ ...f, name: event.target.value })); }}
                  placeholder="Stripe Secret Key"
                />
              </div>}
              <div className="space-y-1">
                <Label htmlFor="qa-project">Proje</Label>
                <Select id="qa-project" value={targetProject?.id ?? ""} disabled={!targetProject} onChange={(event) => setProjectId(event.target.value)}>
                  {!targetProject && <option value="">Kayıt eklenebilecek proje yok</option>}
                  {writableProjects.map((project) => (
                    <option key={project.id} value={project.id}>{project.name}</option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="qa-env">Ortam</Label>
                <Select id="qa-env" value={targetEnvironment ?? ""} disabled={!targetEnvironment} onChange={(event) => setEnvironment(event.target.value as Environment)}>
                  {!targetEnvironment && <option value="">Ortam yok</option>}
                  {writableEnvironments.map((env) => (
                    <option key={env} value={env}>{createMode ? ({ local: "Yerel", dev: "Geliştirme", prod: "Üretim" }[env]) : env}</option>
                  ))}
                </Select>
              </div>
            </div>

            <button
              type="button"
              className="text-xs font-medium text-[var(--primary-text)] hover:underline"
              onClick={() => setShowDetails((v) => !v)}
            >
              {showDetails ? "Detayları gizle" : "Detaylar (sağlayıcı, tip, etiket, not)"}
            </button>

            {showDetails && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {createMode && <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="qa-keyname">Ortam değişken adı (isteğe bağlı)</Label>
                  <Input id="qa-keyname" value={form.keyName} placeholder="Boşsa kayıt adından oluşturulur" disabled={busy}
                    onChange={(event) => { editedFields.current.keyName = true; setForm((current) => ({ ...current, keyName: event.target.value })); }} />
                </div>}
                <div className="space-y-1">
                  <Label htmlFor="qa-provider">Sağlayıcı</Label>
                  <Input id="qa-provider" value={form.provider} onChange={(event) => setForm((f) => ({ ...f, provider: event.target.value }))} placeholder="Stripe" />
                  {normalizedPreview.provider && normalizedPreview.provider !== form.provider.trim() && (
                    <p className="text-xs text-[var(--muted-foreground)]">
                      → <code className="font-mono">{normalizedPreview.provider}</code> olarak kaydedilecek
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="qa-type">Tip</Label>
                  <Select id="qa-type" value={form.type} onChange={(event) => setForm((f) => ({ ...f, type: event.target.value }))}>
                    {Array.from(new Set([...TYPE_OPTIONS, form.type].filter(Boolean))).map((type) => (
                      <option key={type} value={type}>{type.toUpperCase()}</option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="qa-tags">Etiketler</Label>
                  <Input id="qa-tags" value={form.tags} onChange={(event) => setForm((f) => ({ ...f, tags: event.target.value }))} placeholder="backend, prod" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="qa-notes">Not</Label>
                  <Input id="qa-notes" value={form.notes} onChange={(event) => setForm((f) => ({ ...f, notes: event.target.value }))} placeholder="İsteğe bağlı" />
                </div>
                <div className="sm:col-span-2">
                  <SecretContextFields context={form.context} isServer={form.type === "ssh"}
                    onChange={(context) => setForm((current) => ({ ...current, context }))}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-between border-t border-[var(--border)] pt-3">
              <span className="text-xs text-[var(--muted-foreground)]">
                <kbd className="rounded border border-[var(--border)] px-1">Enter</kbd> kaydeder · değer bu cihazda şifrelenir
              </span>
              <Button onClick={() => void handleSave()} disabled={busy || !suggestion.value || !targetEnvironment}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {busy ? "Kaydediliyor…" : createMode ? "Kaydı ekle" : "Kaydet"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

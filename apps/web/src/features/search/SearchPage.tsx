import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Search, X } from "lucide-react";
import { searchSecrets } from "@core/api/client";
import { useAuth } from "@core/auth/AuthContext";
import { useProjectData } from "@core/projects/ProjectDataContext";
import type { Environment, Secret, SecretType } from "@core/types";
import { Badge } from "@core/ui/Badge";
import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Select } from "@core/ui/Select";
import { Spinner } from "@core/ui/Spinner";

const environments: Array<Environment | "all"> = ["all", "local", "dev", "prod"];
const secretTypes: Array<SecretType | "all"> = [
  "all",
  "key",
  "token",
  "endpoint",
  // Cok alanli tipler (Kapsam genisletme plani Adim 1).
  "ssh",
  "database",
  "login",
  // Dosya sirlari (Adim 3).
  "file",
];
const SEARCH_PAGE_SIZE = 20;

type SearchCriteria = {
  query: string;
  providerFilter: string;
  tagFilter: string;
  environmentFilter: Environment | "all";
  typeFilter: SecretType | "all";
};

const envBadgeVariant: Record<string, "default" | "success" | "warning" | "destructive" | "secondary" | "outline"> = {
  local: "secondary",
  dev: "warning",
  prod: "destructive",
};

export function SearchPage() {
  const { user } = useAuth();
  const { projects } = useProjectData();
  const [query, setQuery] = useState("");
  const [providerFilter, setProviderFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [environmentFilter, setEnvironmentFilter] = useState<Environment | "all">("all");
  const [typeFilter, setTypeFilter] = useState<SecretType | "all">("all");
  const [results, setResults] = useState<Secret[]>([]);
  const [resultPage, setResultPage] = useState({
    total: 0,
    limit: SEARCH_PAGE_SIZE,
    offset: 0,
    hasMore: false,
  });
  const [pageOffset, setPageOffset] = useState(0);
  const [appliedCriteria, setAppliedCriteria] = useState<SearchCriteria | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const providers = useMemo(() => Array.from(new Set(results.map((item) => item.provider))), [results]);
  const tags = useMemo(() => Array.from(new Set(results.flatMap((item) => item.tags))), [results]);

  const hasCriteria = useMemo(
    () => Boolean(query.trim()) ||
      providerFilter !== "all" ||
      tagFilter !== "all" ||
      environmentFilter !== "all" ||
      typeFilter !== "all",
    [query, providerFilter, tagFilter, environmentFilter, typeFilter],
  );

  useEffect(() => {
    if (!user?.id || !appliedCriteria) return;

    const controller = new AbortController();

    const runSearch = async () => {
      setHasSearched(true);
      setErrorMessage("");
      setLoading(true);

      try {
        const page = await searchSecrets({
          query: appliedCriteria.query,
          provider: appliedCriteria.providerFilter === "all" ? undefined : appliedCriteria.providerFilter,
          tag: appliedCriteria.tagFilter === "all" ? undefined : appliedCriteria.tagFilter,
          environment: appliedCriteria.environmentFilter === "all" ? undefined : appliedCriteria.environmentFilter,
          type: appliedCriteria.typeFilter === "all" ? undefined : appliedCriteria.typeFilter,
          limit: SEARCH_PAGE_SIZE,
          offset: pageOffset,
          signal: controller.signal,
        });
        setResults(page.items);
        setResultPage({
          total: page.total,
          limit: page.limit,
          offset: page.offset,
          hasMore: page.hasMore,
        });
      } catch (error) {
        if (controller.signal.aborted) return;
        setResults([]);
        setResultPage({ total: 0, limit: SEARCH_PAGE_SIZE, offset: pageOffset, hasMore: false });
        if (error instanceof Error) {
          setErrorMessage(error.message || "Arama başarısız.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    void runSearch();

    return () => {
      controller.abort();
    };
  }, [appliedCriteria, pageOffset, user?.id]);

  const applySearch = () => {
    if (!hasCriteria) {
      setAppliedCriteria(null);
      setResults([]);
      setResultPage({ total: 0, limit: SEARCH_PAGE_SIZE, offset: 0, hasMore: false });
      setPageOffset(0);
      setErrorMessage("");
      // Hic kriter yokken arama yapilmadi: "Sonuç bulunamadı" yaniltici olur.
      // hasSearched=false -> "Arama kriteri girin" istemi gosterilir.
      setHasSearched(false);
      setLoading(false);
      return;
    }

    setPageOffset(0);
    setAppliedCriteria({
      query: query.trim(),
      providerFilter,
      tagFilter,
      environmentFilter,
      typeFilter,
    });
  };

  const clearFilters = () => {
    setQuery("");
    setProviderFilter("all");
    setTagFilter("all");
    setEnvironmentFilter("all");
    setTypeFilter("all");
    setResults([]);
    setResultPage({ total: 0, limit: SEARCH_PAGE_SIZE, offset: 0, hasMore: false });
    setPageOffset(0);
    setAppliedCriteria(null);
    setErrorMessage("");
    setHasSearched(false);
  };

  if (!user) return null;

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <Search className="h-6 w-6 text-[var(--muted-foreground)]" />
        <h1 className="text-2xl font-semibold text-[var(--foreground)]">Genel Arama</h1>
      </div>

      <form
        className="flex flex-wrap gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          applySearch();
        }}
      >
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--muted-foreground)]" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Ad, sağlayıcı veya anahtar ile ara..."
            className="pl-8"
            aria-label="Arama sorgusu"
          />
        </div>
        <Select
          value={providerFilter}
          onChange={(event) => setProviderFilter(event.target.value)}
          className="w-auto min-w-[150px]"
          aria-label="Sağlayıcı filtresi"
        >
          <option value="all">Tüm sağlayıcılar</option>
          {providers.map((provider) => (
            <option key={provider} value={provider}>
              {provider}
            </option>
          ))}
        </Select>
        <Select
          value={tagFilter}
          onChange={(event) => setTagFilter(event.target.value)}
          className="w-auto min-w-[130px]"
          aria-label="Etiket filtresi"
        >
          <option value="all">Tüm etiketler</option>
          {tags.map((tag) => (
            <option key={tag} value={tag}>
              {tag}
            </option>
          ))}
        </Select>
        <Select
          value={environmentFilter}
          onChange={(event) => setEnvironmentFilter(event.target.value as Environment | "all")}
          className="w-auto min-w-[130px]"
          aria-label="Ortam filtresi"
        >
          {environments.map((env) => (
            <option key={env} value={env}>
              {env === "all" ? "Tüm ortamlar" : env.toUpperCase()}
            </option>
          ))}
        </Select>
        <Select
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value as SecretType | "all")}
          className="w-auto min-w-[120px]"
          aria-label="Tip filtresi"
        >
          {secretTypes.map((type) => (
            <option key={type} value={type}>
              {type === "all" ? "Tüm tipler" : type.toUpperCase()}
            </option>
          ))}
        </Select>
        <Button type="submit" disabled={loading}>
          <Search className="h-4 w-4" />
          Ara
        </Button>
        <Button type="button" variant="outline" onClick={clearFilters} disabled={loading}>
          <X className="h-4 w-4" />
          Temizle
        </Button>
      </form>

      {errorMessage && (
        <div className="rounded-md border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive-text)]">
          {errorMessage}
        </div>
      )}
      {loading && <Spinner text="Arama yapılıyor..." />}

      <div className="space-y-2">
        {results.map((item) => {
          const projectName = projects.find((project) => project.id === item.projectId)?.name ?? item.projectId;
          return (
            <Link
              key={item.id}
              to={`/projects?project=${item.projectId}&env=${item.environment}&secret=${item.id}`}
              className="block group"
            >
              <div className="flex items-center gap-4 rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-3 hover:border-[var(--primary)]/50 hover:bg-[var(--accent)] transition-colors">
                <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-[1fr_auto_auto_auto_auto] gap-x-4 gap-y-1 items-center">
                  <span className="font-medium text-sm text-[var(--foreground)] truncate">
                    {item.name}
                  </span>
                  <span className="text-xs text-[var(--muted-foreground)] truncate hidden sm:block">
                    {projectName}
                  </span>
                  <span className="text-xs text-[var(--muted-foreground)] hidden sm:block">
                    {item.provider}
                  </span>
                  <Badge
                    variant={envBadgeVariant[item.environment] ?? "outline"}
                    className="w-fit hidden sm:flex"
                  >
                    {item.environment.toUpperCase()}
                  </Badge>
                  <code className="text-xs text-[var(--muted-foreground)] font-mono truncate hidden sm:block max-w-[160px]">
                    {item.valueMasked}
                  </code>
                </div>
                <ExternalLink className="h-4 w-4 text-[var(--muted-foreground)] shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
            </Link>
          );
        })}

        {results.length === 0 && !loading && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Search className="h-12 w-12 text-[var(--muted-foreground)]/40 mb-4" />
            <h3 className="text-base font-medium text-[var(--foreground)] mb-1">
              {hasSearched ? "Sonuç bulunamadı" : "Arama kriteri girin"}
            </h3>
            <p className="text-sm text-[var(--muted-foreground)] max-w-sm">
              {hasSearched
                ? "Mevcut filtrelerle eşleşen anahtar bulunamadı. Filtrelerinizi değiştirmeyi deneyin."
                : "Sorgu yazın veya filtre seçin; sonuçları görmek için Ara butonuna basın."}
            </p>
          </div>
        )}
      </div>

      {results.length > 0 && !loading && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--muted-foreground)]">
          <span>
            {resultPage.offset + 1}-{Math.min(resultPage.offset + resultPage.limit, resultPage.total)} / {resultPage.total} sonuç
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPageOffset((current) => Math.max(0, current - SEARCH_PAGE_SIZE))}
              disabled={resultPage.offset === 0}
            >
              Önceki
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPageOffset((current) => current + SEARCH_PAGE_SIZE)}
              disabled={!resultPage.hasMore}
            >
              Sonraki
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

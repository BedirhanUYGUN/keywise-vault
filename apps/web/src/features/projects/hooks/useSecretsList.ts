import { useCallback, useEffect, useRef, useState } from "react";

import { fetchProjectSecrets, searchSecrets } from "@core/api/client";
import { SECRETS_CHANGED_EVENT } from "@core/secrets/secretEvents";
import type { Environment, Secret } from "@core/types";

const SECRET_PAGE_SIZE = 20;

type SecretPageState = {
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
};

const EMPTY_PAGE: SecretPageState = {
  total: 0,
  limit: SECRET_PAGE_SIZE,
  offset: 0,
  hasMore: false,
};

type UseSecretsListParams = {
  userId: string | undefined;
  projectId: string | undefined;
  env: Environment | "all";
  query?: string;
  providerFilter: string;
  tagFilter: string;
  typeFilter: string;
  onError?: (message: string) => void;
};

/**
 * ProjectsPage secret listesi icin liste/sayfalama/yukleme state'ini yonetir.
 *
 * Filtre veya proje degistiginde otomatik olarak ilk sayfayi (offset=0) yeniden
 * yukler; manuel `reload(offset)` ile guncel sayfa veya farkli offset'ler
 * yenilenebilir.
 */
export function useSecretsList(params: UseSecretsListParams) {
  const { userId, projectId, env, query = "", providerFilter, tagFilter, typeFilter, onError } =
    params;

  const [visibleSecrets, setVisibleSecrets] = useState<Secret[]>([]);
  const [secretPage, setSecretPage] = useState<SecretPageState>(EMPTY_PAGE);
  const [pageOffset, setPageOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  // Son yuklemenin hata ile mi bittigini ayri tut: bos liste ile basarisiz
  // yukleme ayni "0 kayit" gorunmesin (hata + "anahtar yok" celiskili mesaj).
  const [loadError, setLoadError] = useState(false);
  const latestRequest = useRef(0);

  const reload = useCallback(
    async (nextOffset = pageOffset) => {
      if (!userId || !projectId) return;
      const requestId = ++latestRequest.current;
      setLoading(true);
      try {
        const filters = {
          provider: providerFilter === "all" ? undefined : providerFilter,
          tag: tagFilter === "all" ? undefined : tagFilter,
          type: typeFilter === "all" ? undefined : typeFilter,
          limit: SECRET_PAGE_SIZE,
          offset: nextOffset,
        };
        const environment = env === "all" ? undefined : env;
        const page = query.trim()
          ? await searchSecrets({ ...filters, query: query.trim(), project: projectId, environment })
          : await fetchProjectSecrets({ ...filters, projectId, env: environment });
        if (requestId !== latestRequest.current) return;
        setLoadError(false);
        setVisibleSecrets(page.items);
        setSecretPage({
          total: page.total,
          limit: page.limit,
          offset: page.offset,
          hasMore: page.hasMore,
        });
      } catch (error) {
        if (requestId !== latestRequest.current) return;
        if (error instanceof Error && onError) onError(error.message || "Anahtarlar yüklenemedi.");
        setLoadError(true);
        setVisibleSecrets([]);
        setSecretPage({
          total: 0,
          limit: SECRET_PAGE_SIZE,
          offset: nextOffset,
          hasMore: false,
        });
      } finally {
        if (requestId === latestRequest.current) setLoading(false);
      }
    },
    [userId, projectId, env, query, providerFilter, tagFilter, typeFilter, pageOffset, onError],
  );

  // Filtre veya proje degistiginde sayfayi sifirla.
  useEffect(() => {
    setPageOffset(0);
  }, [projectId, env, query, providerFilter, tagFilter, typeFilter]);

  // pageOffset veya bagimliliklar degistiginde yeniden yukle.
  useEffect(() => {
    const handleChanged = () => { void reload(); };
    window.addEventListener(SECRETS_CHANGED_EVENT, handleChanged);
    void reload();
    return () => {
      window.removeEventListener(SECRETS_CHANGED_EVENT, handleChanged);
      // Onceki proje/filtre istegi veya eski bir yanit yeni listeyi ezmesin.
      latestRequest.current += 1;
    };
  }, [reload]);

  return {
    visibleSecrets,
    secretPage,
    pageOffset,
    setPageOffset,
    loading,
    loadError,
    reload,
    PAGE_SIZE: SECRET_PAGE_SIZE,
  };
}

import { useMemo, useState } from "react";

import type { Secret } from "@core/types";

import type { SortDir, SortKey } from "../secretShared";

const DEFAULT_TYPE_OPTIONS = [
  "key",
  "token",
  "endpoint",
  "url",
  "credential",
  "certificate",
  // Cok alanli tipler (Kapsam genisletme plani Adim 1).
  "ssh",
  "database",
  "login",
  // Dosya sirlari (Adim 3).
  "file",
];

/**
 * Tablo siralamasi ve filtre acilir listelerinin kaynaklari.
 *
 * Siralama yalnizca yuklu sayfaya uygulanir (sunucu tarafi siralama yok);
 * ProjectsPage'den ayrildi (Temizlik plani Adim 4).
 */
export function useSecretSorting(secrets: Secret[]) {
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortDir("asc");
  };

  const sortedSecrets = useMemo(() => {
    return [...secrets].sort((a, b) => {
      if (sortKey === "updatedAt") {
        const result = new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
        return sortDir === "asc" ? result : -result;
      }
      const result = a[sortKey].localeCompare(b[sortKey], "tr");
      return sortDir === "asc" ? result : -result;
    });
  }, [secrets, sortDir, sortKey]);

  const providers = useMemo(
    () => Array.from(new Set(secrets.map((item) => item.provider))),
    [secrets],
  );
  const tags = useMemo(
    () => Array.from(new Set(secrets.flatMap((item) => item.tags))),
    [secrets],
  );
  const secretTypes = useMemo(
    () => Array.from(new Set([...DEFAULT_TYPE_OPTIONS, ...secrets.map((s) => s.type)])).sort(),
    [secrets],
  );

  return { sortKey, sortDir, toggleSort, sortedSecrets, providers, tags, secretTypes };
}

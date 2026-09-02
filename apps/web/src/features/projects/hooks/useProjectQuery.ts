import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

import { toEnvironment } from "../projectHelpers";

/**
 * Projeler ekraninin URL durumu (`?project=&env=&secret=`).
 *
 * Deep-link paylasilabilir olsun diye secim URL'de tutulur; `updateQuery` bos
 * veya null degerleri parametreden siler.
 */
export function useProjectQuery() {
  const [searchParams, setSearchParams] = useSearchParams();

  const updateQuery = useCallback(
    (updates: Record<string, string | null>) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        Object.entries(updates).forEach(([key, value]) => {
          if (value === null || value === "") {
            next.delete(key);
          } else {
            next.set(key, value);
          }
        });
        return next;
      });
    },
    [setSearchParams],
  );

  return {
    queryProject: searchParams.get("project"),
    querySecret: searchParams.get("secret"),
    queryEnv: toEnvironment(searchParams.get("env")),
    updateQuery,
  };
}

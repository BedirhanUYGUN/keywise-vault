import { useCallback, useState } from "react";
import type { FormEvent } from "react";

import { createProject } from "@core/api/client";

import { emptyProjectForm, type ProjectCreateFormState } from "../components/ProjectCreateModal";

function slugifyProjectInput(value: string) {
  return value
    .trim()
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

type UseProjectCreateParams = {
  canCreateProject: boolean;
  refreshUser: () => Promise<void>;
  refreshProjects: () => Promise<boolean | void> | boolean | void;
  showToast: (message: string, tone?: "success" | "error" | "info" | "warning") => void;
  /** Olusturma basarili olunca yeni projeye gecmek icin cagirilir. */
  onCreated: (slug: string) => void;
};

/** "Yeni Proje" modalinin form state'i ve gonderimi (ProjectsPage'den ayrildi). */
export function useProjectCreate({
  canCreateProject,
  refreshUser,
  refreshProjects,
  showToast,
  onCreated,
}: UseProjectCreateParams) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ProjectCreateFormState>(emptyProjectForm);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const openModal = useCallback(() => {
    if (!canCreateProject) return;
    setError("");
    setOpen(true);
  }, [canCreateProject]);

  const closeModal = useCallback(() => {
    if (submitting) return;
    setOpen(false);
    setError("");
    setForm(emptyProjectForm);
  }, [submitting]);

  const changeForm = useCallback((updates: Partial<ProjectCreateFormState>) => {
    setForm((prev) => ({ ...prev, ...updates }));
  }, []);

  const submit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canCreateProject || submitting) return;

      const name = form.name.trim();
      const slug = slugifyProjectInput(form.slug || form.name);
      if (!name) {
        setError("Proje adı zorunludur.");
        return;
      }
      if (!slug) {
        setError("Slug için en az bir harf veya rakam kullanın.");
        return;
      }

      setSubmitting(true);
      setError("");
      try {
        const created = await createProject({
          name,
          slug,
          description: form.description.trim(),
          tags: form.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
        });
        setOpen(false);
        setForm(emptyProjectForm);
        const refreshResults = await Promise.allSettled([refreshUser(), refreshProjects()]);
        if (refreshResults.some((result) => result.status === "rejected" || result.value === false)) {
          showToast(
            "Proje oluşturuldu, ancak yetkiler veya proje listesi yenilenemedi. Sayfayı yenileyin; projeyi tekrar oluşturmayın.",
            "warning",
          );
          return;
        }
        onCreated(created.slug);
        showToast("Proje oluşturuldu", "success");
      } catch (err) {
        if (err instanceof Error) setError(err.message);
      } finally {
        setSubmitting(false);
      }
    },
    [canCreateProject, submitting, form, refreshUser, refreshProjects, showToast, onCreated],
  );

  return { open, form, error, submitting, openModal, closeModal, changeForm, submit };
}

import { useState, type FormEvent } from "react";
import { deleteProject, updateProject, type ProjectSummary } from "@core/api/client";
import type { useAppUi } from "@core/ui/AppUiContext";
import { emptyProjectForm, type ProjectCreateFormState } from "../components/ProjectCreateModal";

export function useProjectEdit({ refreshProjects, refreshUser, showToast, confirm, canTrash, onTrashed }: {
  refreshProjects: () => Promise<boolean | void>;
  refreshUser: () => Promise<unknown>;
  showToast: ReturnType<typeof useAppUi>["showToast"];
  confirm: ReturnType<typeof useAppUi>["confirm"];
  canTrash: (project: ProjectSummary) => boolean;
  onTrashed: (slug: string) => void;
}) {
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [form, setForm] = useState<ProjectCreateFormState>(emptyProjectForm);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const openModal = (target: ProjectSummary) => {
    setProject(target);
    setForm({ name: target.name, description: target.description ?? "", tags: target.tags.join(", "), slug: "" });
    setError("");
  };
  const closeModal = () => { if (!submitting) setProject(null); };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!project || submitting) return;
    const name = form.name.trim();
    if (!name) { setError("Proje adı zorunludur."); return; }
    setSubmitting(true); setError("");
    try {
      if (!project.managementId) throw new Error("Proje bilgilerini düzenlemek için API güncellemesi gerekiyor.");
      await updateProject({ projectId: project.managementId, name, description: form.description.trim(), tags: form.tags.split(",").map(tag => tag.trim()).filter(Boolean) });
      setProject(null);
      const refreshed = await refreshProjects().catch(() => false);
      showToast(refreshed === false ? "Proje güncellendi. Listeyi yenilemek için sayfayı yenileyin." : "Proje bilgileri güncellendi", refreshed === false ? "warning" : "success");
    } catch (err) { setError(err instanceof Error ? err.message : "Proje güncellenemedi."); }
    finally { setSubmitting(false); }
  };
  const moveToTrash = async (target: ProjectSummary) => {
    if (!canTrash(target) || !target.managementId || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      if (!await confirm({
        title: "Proje Çöp Kutusu’na taşınsın mı?",
        message: `“${target.name}” ve içindeki kayıtlar aktif listelerden kaldırılır. Kalıcı silme için yönetici onayı gerekir.`,
        confirmLabel: "Çöp Kutusu’na taşı",
        variant: "danger",
      })) return;
      await deleteProject(target.managementId);
      onTrashed(target.id);
      await Promise.allSettled([refreshProjects(), refreshUser()]);
      showToast("Proje Çöp Kutusu’na taşındı.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Proje Çöp Kutusu’na taşınamadı.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return { open: Boolean(project), form, error, submitting, openModal, closeModal, submit, moveToTrash, changeForm: (updates: Partial<ProjectCreateFormState>) => setForm(previous => ({ ...previous, ...updates })) };
}

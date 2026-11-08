import { useState, type FormEvent } from "react";
import { updateProject, type ProjectSummary } from "@core/api/client";
import { emptyProjectForm, type ProjectCreateFormState } from "../components/ProjectCreateModal";

export function useProjectEdit({ refreshProjects, showToast }: {
  refreshProjects: () => Promise<boolean | void>;
  showToast: (message: string, tone: "success" | "warning") => void;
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
  return { open: Boolean(project), form, error, submitting, openModal, closeModal, submit, changeForm: (updates: Partial<ProjectCreateFormState>) => setForm(previous => ({ ...previous, ...updates })) };
}

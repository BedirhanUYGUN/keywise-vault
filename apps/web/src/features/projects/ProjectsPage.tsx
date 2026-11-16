import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Search, ShieldCheck, Upload } from "lucide-react";

import { useAuth } from "@core/auth/AuthContext";
import { subscribeVaultLock } from "@core/crypto/vaultLifecycle";
import { useProjectData } from "@core/projects/ProjectDataContext";
import { readCopyFormat, writeCopyFormat } from "@core/secrets/copyFormatPreference";
import { projectRoleOf, type Environment, type Secret } from "@core/types";
import { ExportModal } from "@core/ui/ExportModal";
import { ImportModal } from "@core/ui/ImportModal";
import { useAppUi } from "@core/ui/AppUiContext";
import { Spinner } from "@core/ui/Spinner";
import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Modal } from "@core/ui/Modal";
import { Select } from "@core/ui/Select";
import { UnlockPromptModal } from "@core/vault/UnlockPromptModal";

import { NoProjectView } from "./components/NoProjectView";
import { ProjectCreateModal } from "./components/ProjectCreateModal";
import {
  ProjectSecretsHeader,
  SecretFilters,
  SecretPagination,
} from "./components/ProjectSecretsToolbar";
import { SecretCreateForm } from "./components/SecretCreateForm";
import { VaultAccessNotice } from "./components/VaultAccessNotice";
import { SecretDetailModal } from "./components/SecretDetailModal";
import { emptyForm, type SecretFormState } from "./components/SecretFormFields";
import { SecretTable } from "./components/SecretTable";
import { useProjectCreate } from "./hooks/useProjectCreate";
import { useProjectEdit } from "./hooks/useProjectEdit";
import { useProjectQuery } from "./hooks/useProjectQuery";
import { useSecretDetailState } from "./hooks/useSecretDetailState";
import { useProjectTransfer } from "./hooks/useProjectTransfer";
import { useSecretMutations } from "./hooks/useSecretMutations";
import { useSecretReveal } from "./hooks/useSecretReveal";
import { useSecretSorting } from "./hooks/useSecretSorting";
import { useSecretsList } from "./hooks/useSecretsList";
import type { CopyMode, SecretModalMode } from "./secretShared";
import "./ProjectsPage.css";

export { getSecretReadErrorMessage } from "./secretShared";

const environmentOptions = { dev: "Geliştirme", prod: "Üretim", local: "Yerel" } as const;

/**
 * Projeler ekrani: proje/ortam secimi, filtreler ve anahtar listesi.
 *
 * Tablo, modallar, iceri/disari aktarma ve mutasyon/okuma akislari ayri
 * dosyalardadir (`components/`, `hooks/`); burasi yalnizca orkestrasyon yapar.
 */
export function ProjectsPage() {
  const { user, refreshUser } = useAuth();
  const { copyWithTimer, showToast, confirm } = useAppUi();
  const { projects, loading: projectsLoading, error: projectsError, refreshProjects } = useProjectData();
  const { queryProject, querySecret, queryEnv, updateQuery } = useProjectQuery();

  const [activeEnv, setActiveEnv] = useState<Environment | "all">(queryEnv ?? "all");
  const [recordQuery, setRecordQuery] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  // Son secilen kopyalama formati hatirlanir (Temizlik plani Adim 5).
  const [snippetFormat, setSnippetFormat] = useState<CopyMode>(readCopyFormat);
  const [selectedSecretId, setSelectedSecretId] = useState<string>(querySecret ?? "");
  const [errorMessage, setErrorMessage] = useState("");

  const [providerFilter, setProviderFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createForm, setCreateForm] = useState<SecretFormState>(emptyForm);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showSecretModal, setShowSecretModal] = useState(Boolean(querySecret));
  useEffect(() => subscribeVaultLock(() => {
    setCreateForm(emptyForm);
    setShowCreateForm(false);
    setShowSecretModal(false);
    setShowExportModal(false);
    setShowImportModal(false);
  }), []);
  useEffect(() => {
    setActiveEnv(queryEnv ?? "all");
  }, [queryEnv]);
  useEffect(() => {
    if (recordQuery === searchQuery) return;
    const timer = window.setTimeout(() => setSearchQuery(recordQuery), 250);
    return () => window.clearTimeout(timer);
  }, [recordQuery, searchQuery]);

  const activeProject = queryProject
    ? (projects.find((p) => p.id === queryProject) ?? null)
    : null;
  const canAccessProd = activeProject?.prodAccess ?? false;
  const hasRecordAccess = activeProject?.readEnvironments?.length !== 0;
  // Yetki artik global rolden degil, AKTIF PROJEDEKI rolden gelir. Davetle
  // katilan kullanici bir projede member yapildiginda burasi da acilir.
  const activeProjectRole = user && activeProject ? projectRoleOf(user, activeProject.id) : undefined;
  const companyAccount = user?.accountType === "company";
  const canCreateProject = companyAccount || Boolean(user?.isOwner);
  const canWriteByRole = activeProjectRole === "admin" || activeProjectRole === "member";
  const canEditEnv = (env: Environment) => activeProject?.editEnvironments?.includes(env)
    ?? (canWriteByRole && (env !== "prod" || canAccessProd));
  const defaultWriteEnv = activeProject?.editEnvironments?.find(env => env === "dev")
    ?? activeProject?.editEnvironments?.[0] ?? "dev";
  const writeEnv = activeEnv === "all" ? defaultWriteEnv : activeEnv;
  const canDeleteSecret = (secret: Secret) => companyAccount ? canEditEnv(secret.environment) : activeProjectRole === "admin";
  const canExport = activeProject?.exportEnvironments?.length !== undefined
    ? activeEnv === "all" ? activeProject.exportEnvironments.length > 0 : activeProject.exportEnvironments.includes(activeEnv)
    : canWriteByRole;
  const canEditProject = (project: NonNullable<typeof activeProject>) => {
    if (!user || !project.managementId) return false;
    const role = projectRoleOf(user, project.id);
    return project.canEditProject ?? (role === "admin" || (companyAccount && role === "member"));
  };
  const canTrashProject = (project: NonNullable<typeof activeProject>) => Boolean(
    companyAccount && project.managementId && (project.canTrashProject ?? canEditProject(project))
  );

  useEffect(() => {
    if (activeProject && activeEnv !== "all" &&
      (activeProject.readEnvironments ? !activeProject.readEnvironments.includes(activeEnv) : activeEnv === "prod" && !canAccessProd)) {
      const available = activeProject.readEnvironments?.[0] ?? (hasRecordAccess ? "dev" : "all");
      setActiveEnv(available);
      updateQuery({ env: available === "all" ? null : available, secret: null });
      if (hasRecordAccess) showToast(activeProject.readEnvironments
        ? "Bu ortama erişimin yok. Erişebildiğin ortam gösteriliyor."
        : "Bu projede prod erişiminiz yok; dev ortamı gösteriliyor.", "info");
    }
  }, [activeProject, activeEnv, canAccessProd, hasRecordAccess, updateQuery, showToast]);

  const handleListError = useCallback((message: string) => {
    setErrorMessage(message);
  }, []);

  const {
    visibleSecrets,
    secretPage,
    pageOffset,
    setPageOffset,
    loading,
    loadError,
    reload: reloadSecrets,
    PAGE_SIZE: SECRET_PAGE_SIZE,
  } = useSecretsList({
    userId: user?.id,
    projectId: hasRecordAccess ? activeProject?.id : undefined,
    env: activeEnv,
    query: searchQuery,
    providerFilter,
    tagFilter,
    typeFilter,
    onError: handleListError,
  });

  useEffect(() => {
    if (!querySecret) return;
    setSelectedSecretId(querySecret);
  }, [querySecret]);

  const selectedSecret = useMemo(
    () => visibleSecrets.find((item) => item.id === selectedSecretId) ?? null,
    [selectedSecretId, visibleSecrets],
  );

  const { sortKey, sortDir, toggleSort, sortedSecrets, providers, tags, secretTypes } =
    useSecretSorting(visibleSecrets);

  const projectCreate = useProjectCreate({
    canCreateProject,
    refreshUser,
    refreshProjects,
    showToast,
    onCreated: (slug) => updateQuery({ project: slug, env: null, secret: null }),
  });
  const projectEdit = useProjectEdit({ refreshProjects, refreshUser, showToast, confirm,
    canTrash: canTrashProject, onTrashed: slug => {
      if (queryProject === slug) updateQuery({ project: null, env: null, secret: null });
    },
  });

  const reveal = useSecretReveal({
    userId: user?.id,
    selectedSecret,
    modalOpen: showSecretModal,
    maskValues: user?.preferences.maskValues ?? true,
    onError: setErrorMessage,
    copyWithTimer,
  });

  const detail = useSecretDetailState({
    userId: user?.id,
    selectedSecret,
    open: showSecretModal,
    requestVaultPassword: reveal.requestVaultPassword,
    showToast,
    onError: setErrorMessage,
    onReload: async () => {
      await reloadSecrets(pageOffset);
    },
  });

  const { submitting, createSecret, editSecret, deleteSecret, restoreVersion } = useSecretMutations({
    userId: user?.id,
    useTrash: companyAccount,
    activeProject,
    activeEnv: writeEnv,
    existingSecretCount: secretPage.total,
    requestVaultPassword: reveal.requestVaultPassword,
    showToast,
    confirm,
    onError: setErrorMessage,
  });

  const { importEncryptedPairs, buildClientSideExport } = useProjectTransfer({
    userId: user?.id,
    activeProject,
    existingSecretCount: secretPage.total,
    requestVaultPassword: reveal.requestVaultPassword,
    readSecretValue: reveal.readSecretValue,
    showToast,
  });

  const submitCreate = async () => {
    if (!(await createSecret(createForm))) return;
    setShowCreateForm(false);
    setCreateForm(emptyForm);
    setPageOffset(0);
    const refreshed = await Promise.allSettled([reloadSecrets(0), refreshProjects()]);
    if (refreshed.some((result) => result.status === "rejected" || result.value === false)) {
      showToast("Anahtar kaydedildi, ancak proje bilgileri yenilenemedi. Sayfayı yenileyin; anahtarı tekrar eklemeyin.", "warning");
    }
  };

  const submitEdit = async () => {
    if (!selectedSecret) return;
    if (!(await editSecret(selectedSecret, detail.editForm))) return;
    detail.setMode("detail");
    await Promise.all([reloadSecrets(pageOffset), refreshProjects()]);
  };

  const removeSecret = async (target?: Secret) => {
    const secretToDelete = target ?? selectedSecret;
    if (!secretToDelete) return;
    if (!(await deleteSecret(secretToDelete))) return;
    setShowSecretModal(false);
    setSelectedSecretId("");
    updateQuery({ secret: null });
    await Promise.all([reloadSecrets(pageOffset), refreshProjects()]);
  };

  const handleRestoreVersion = async (version: number) => {
    if (!selectedSecret) return;
    const restored = await restoreVersion(selectedSecret, version);
    if (!restored) return;
    setSelectedSecretId(restored.id);
    await reloadSecrets(pageOffset);
    await detail.loadVersions(restored.id);
    detail.setMode("detail");
    reveal.setShowPlainValue(false);
  };

  const handleRowSelect = (secret: Secret) => {
    if (!activeProject) return;
    setSelectedSecretId(secret.id);
    updateQuery({ project: activeProject.id, env: activeEnv === "all" ? null : activeEnv, secret: secret.id });
  };

  const openSecretModal = (secret: Secret, mode: SecretModalMode) => {
    handleRowSelect(secret);
    detail.setMode(mode);
    setErrorMessage("");
    setShowSecretModal(true);
  };

  const closeSecretModal = () => {
    setShowSecretModal(false);
    detail.setMode("detail");
    reveal.setShowPlainValue(false);
    updateQuery({ secret: null });
  };
  const openCreateForm = () => {
    if (!canEditEnv(writeEnv)) return;
    setErrorMessage("");
    if (activeEnv === "all") {
      setActiveEnv(writeEnv);
      updateQuery({ env: writeEnv, secret: null });
    }
    setShowCreateForm(true);
  };

  const projectCreateModal = (
    <><ProjectCreateModal
      open={projectCreate.open}
      form={projectCreate.form}
      error={projectCreate.error}
      submitting={projectCreate.submitting}
      onChange={projectCreate.changeForm}
      onClose={projectCreate.closeModal}
      onSubmit={(event) => void projectCreate.submit(event)}
    /><ProjectCreateModal editing open={projectEdit.open} form={projectEdit.form} error={projectEdit.error} submitting={projectEdit.submitting} onChange={projectEdit.changeForm} onClose={projectEdit.closeModal} onSubmit={event => void projectEdit.submit(event)} /></>
  );

  if (!user) return null;

  if (!activeProject) {
    return (
      <NoProjectView
        projects={projects}
        loading={projectsLoading}
        error={projectsError}
        canCreateProject={canCreateProject}
        onSelectProject={(id) => {
          setProviderFilter("all"); setTagFilter("all"); setTypeFilter("all"); setRecordQuery(""); setSearchQuery(""); setShowCreateForm(false); setShowSecretModal(false); setErrorMessage("");
          updateQuery({ project: id, env: null, secret: null });
        }}
        onEditProject={projectEdit.openModal}
        canEditProject={canEditProject}
        onCreateProject={projectCreate.openModal}
        projectCreateModal={projectCreateModal}
      />
    );
  }

  // Aktif projede member/admin degilse salt okunur. Proje secili degilse
  // (liste gorunumu) yazma butonlari zaten gosterilmez.
  const isViewer = !canEditEnv(writeEnv);

  const projectHeader = <ProjectSecretsHeader
        projectName={activeProject.name}
        description={activeProject.description}
        counts={activeProject.environmentCounts}
        secretCount={activeProject.keyCount}
        activeEnv={activeEnv}
        canAccessProd={canAccessProd}
        readEnvironments={activeProject.readEnvironments}
        isViewer={isViewer}
        onBack={() => { setShowCreateForm(false); setShowSecretModal(false); updateQuery({ project: null, env: null, secret: null }); }}
        onEnvChange={(env) => {
          setActiveEnv(env);
          updateQuery({ env: env === "all" ? null : env, secret: null });
          setShowCreateForm(false); setShowSecretModal(false); setErrorMessage("");
        }}
        onEdit={canEditProject(activeProject) ? () => projectEdit.openModal(activeProject) : undefined}
        onTrash={canTrashProject(activeProject) ? () => void projectEdit.moveToTrash(activeProject) : undefined}
        trashPending={projectEdit.submitting}
        onToggleCreateForm={openCreateForm}
      />;

  if (!hasRecordAccess) return (
    <div className="projects-page projects-detail">
      {projectHeader}
      <p className="text-sm text-[var(--muted-foreground)]">Kayıtları görmek için ortam erişimi gerekiyor.</p>
      {projectCreateModal}
    </div>
  );

  return (
    <div className="projects-page projects-detail">
      <VaultAccessNotice
        vaultKeyReady={activeProject.vaultKeyReady !== false}
        pendingVaultKeys={activeProject.pendingVaultKeys ?? 0}
        canInitializeVault={(activeProjectRole === "admin" || (companyAccount && activeProjectRole === "member")) && activeProject.keyCount === 0 && activeProject.prodAccess === true}
        accountType={user.accountType ?? "personal"}
        companyAdmin={user.companyRole === "admin"}
      />
      {projectHeader}

      <Modal open={showCreateForm} onClose={() => { if (!submitting) setShowCreateForm(false); }} title="Yeni kayıt" busy={submitting} className="max-w-2xl">
        {errorMessage && <div role="alert" className="projects-error mb-4">{errorMessage}</div>}
        <div className="mb-5 space-y-2"><p className="text-sm text-[var(--muted-foreground)]">{activeProject.name} projesine ekle.</p><label className="text-sm font-medium" htmlFor="project-record-environment">Ortam</label><Select id="project-record-environment" value={writeEnv} disabled={submitting} onChange={event => { const env = event.target.value as Environment; setActiveEnv(env); updateQuery({ env, secret: null }); }}>{Object.entries(environmentOptions).map(([env, label]) => <option key={env} value={env} disabled={!canEditEnv(env as Environment)}>{label}</option>)}</Select></div>
        <SecretCreateForm
          form={createForm}
          onChange={(updates) => setCreateForm((prev) => ({ ...prev, ...updates }))}
          secretTypes={secretTypes}
          submitting={submitting}
          onSubmit={() => void submitCreate()}
          onCancel={() => setShowCreateForm(false)}
        />
      </Modal>

      <label className="projects-search"><Search aria-hidden="true" /><span className="sr-only">Projedeki kayıtlarda ara</span><Input type="search" value={recordQuery} onChange={event => setRecordQuery(event.target.value)} placeholder="Kayıt adı, sağlayıcı veya açıklama ara…" /></label>
      <SecretFilters
        providers={providers}
        tags={tags}
        secretTypes={secretTypes}
        providerFilter={providerFilter}
        tagFilter={tagFilter}
        typeFilter={typeFilter}
        onProviderChange={setProviderFilter}
        onTagChange={setTagFilter}
        onTypeChange={setTypeFilter}
      />
      <div className="projects-transfer"><span aria-live="polite">{loading ? "Kayıtlar yükleniyor…" : `${secretPage.total} kayıt`}</span><div><Button variant="ghost" size="sm" onClick={() => setShowImportModal(true)} disabled={isViewer}><Upload aria-hidden="true" />İçeri aktar</Button><Button variant="ghost" size="sm" onClick={() => setShowExportModal(true)} disabled={!canExport}><Download aria-hidden="true" />Dışarı aktar</Button></div></div>

      {errorMessage && !showCreateForm && (
        <div className="rounded-md border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive-text)]">
          {errorMessage}
        </div>
      )}

      {loading && <Spinner text="Anahtarlar yükleniyor..." variant="skeleton-table" />}

      {!loading && (
        <SecretTable
          secrets={sortedSecrets}
          selectedSecretId={selectedSecret?.id ?? null}
          isViewer={isViewer}
          canEdit={(secret) => canEditEnv(secret.environment)}
          canDelete={canDeleteSecret}
          sortKey={sortKey}
          sortDir={sortDir}
          onToggleSort={toggleSort}
          showSortNotice={secretPage.total > secretPage.limit}
          loadError={loadError}
          onRetry={() => void reloadSecrets(pageOffset)}
          hasFilters={Boolean(searchQuery.trim() || providerFilter !== "all" || tagFilter !== "all" || typeFilter !== "all")}
          onCreate={openCreateForm}
          onOpenDetail={(secret) => openSecretModal(secret, "detail")}
          onOpenEdit={(secret) => openSecretModal(secret, "edit")}
          onCopy={(secret, mode) => void reveal.copySecret(secret, mode)}
          onDelete={(secret) => void removeSecret(secret)}
        />
      )}
      <p className="projects-footnote"><ShieldCheck aria-hidden="true" />Gizli değerler listede gösterilmez.</p>
      {projectCreateModal}

      {!loading && secretPage.total > 0 && (
        <SecretPagination
          offset={secretPage.offset}
          limit={secretPage.limit}
          total={secretPage.total}
          hasMore={secretPage.hasMore}
          onPrevious={() => setPageOffset((current) => Math.max(0, current - SECRET_PAGE_SIZE))}
          onNext={() => setPageOffset((current) => current + SECRET_PAGE_SIZE)}
        />
      )}

      <SecretDetailModal
        open={showSecretModal}
        secret={selectedSecret}
        mode={detail.mode}
        isViewer={selectedSecret ? !canEditEnv(selectedSecret.environment) : isViewer}
        canDelete={Boolean(selectedSecret && canDeleteSecret(selectedSecret))}
        errorMessage={errorMessage}
        submitting={submitting}
        editForm={detail.editForm}
        onEditFormChange={detail.changeEditForm}
        secretTypes={secretTypes}
        snippetFormat={snippetFormat}
        onSnippetFormatChange={(format) => {
          setSnippetFormat(format);
          writeCopyFormat(format);
        }}
        revealedValue={reveal.revealedValue}
        showPlainValue={reveal.showPlainValue}
        isRevealing={reveal.isRevealing}
        copyingSecret={reveal.copyingSecret}
        upgradingSecret={detail.upgrading}
        secretVersions={detail.versions}
        loadingVersions={detail.loadingVersions}
        onClose={closeSecretModal}
        onModeChange={detail.setMode}
        onToggleReveal={() => void reveal.toggleReveal()}
        onCopy={() => {
          if (selectedSecret) void reveal.copySecret(selectedSecret, snippetFormat);
        }}
        // Cok alanli kayitta deger zaten acilmis durumda; tek alan dogrudan panoya gider.
        onCopyField={(label, value) => {
          void copyWithTimer({ value, successMessage: `${label} panoya kopyalandı` });
        }}
        onUpgrade={() => void detail.upgradeSelected()}
        onSubmitEdit={() => void submitEdit()}
        onDelete={() => void removeSecret()}
        onRestoreVersion={(version) => void handleRestoreVersion(version)}
      />

      <UnlockPromptModal
        prompt={reveal.unlockPrompt}
        onChange={reveal.changeUnlockPrompt}
        onCancel={reveal.cancelUnlockPrompt}
        onSubmit={reveal.submitUnlockPrompt}
      />

      <ExportModal
        key={`${activeProject.id}:${activeEnv}`}
        initialScope={activeEnv === "all" ? "all" : "current"}
        open={showExportModal}
        onClose={() => setShowExportModal(false)}
        projectId={activeProject.id}
        projectName={activeProject.name}
        activeEnv={activeEnv === "all" ? "dev" : activeEnv}
        exportEnvironments={activeProject.exportEnvironments}
        availableTags={tags}
        onBuildExport={buildClientSideExport}
      />

      <ImportModal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        projectId={activeProject.id}
        projectName={activeProject.name}
        activeEnv={writeEnv}
        editEnvironments={activeProject.editEnvironments}
        onImportPairs={importEncryptedPairs}
        onImported={() => {
          setPageOffset(0);
          void reloadSecrets(0);
          void refreshProjects();
        }}
      />
    </div>
  );
}

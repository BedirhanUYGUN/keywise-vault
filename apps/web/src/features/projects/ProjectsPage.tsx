import { useCallback, useEffect, useMemo, useState } from "react";

import { useAuth } from "@core/auth/AuthContext";
import { useProjectData } from "@core/projects/ProjectDataContext";
import { readCopyFormat, writeCopyFormat } from "@core/secrets/copyFormatPreference";
import { projectRoleOf, type Environment, type Secret } from "@core/types";
import { ExportModal } from "@core/ui/ExportModal";
import { ImportModal } from "@core/ui/ImportModal";
import { useAppUi } from "@core/ui/AppUiContext";
import { Spinner } from "@core/ui/Spinner";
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
import { useProjectQuery } from "./hooks/useProjectQuery";
import { useSecretDetailState } from "./hooks/useSecretDetailState";
import { useProjectTransfer } from "./hooks/useProjectTransfer";
import { useSecretMutations } from "./hooks/useSecretMutations";
import { useSecretReveal } from "./hooks/useSecretReveal";
import { useSecretSorting } from "./hooks/useSecretSorting";
import { useSecretsList } from "./hooks/useSecretsList";
import type { CopyMode, SecretModalMode } from "./secretShared";

export { getSecretReadErrorMessage } from "./secretShared";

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

  const [activeEnv, setActiveEnv] = useState<Environment>(queryEnv ?? "dev");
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
  const [showSecretModal, setShowSecretModal] = useState(false);
  useEffect(() => {
    if (queryEnv) setActiveEnv(queryEnv);
  }, [queryEnv]);

  const activeProject = queryProject
    ? (projects.find((p) => p.id === queryProject) ?? null)
    : null;
  const canAccessProd = activeProject?.prodAccess ?? false;
  // Yetki artik global rolden degil, AKTIF PROJEDEKI rolden gelir. Davetle
  // katilan kullanici bir projede member yapildiginda burasi da acilir.
  const activeProjectRole = user && activeProject ? projectRoleOf(user, activeProject.id) : undefined;
  const canCreateProject = Boolean(user?.isOwner);

  useEffect(() => {
    if (activeEnv === "prod" && !canAccessProd) {
      setActiveEnv("dev");
      updateQuery({ env: "dev", secret: null });
      // Sessiz yonlendirme yerine kullaniciyi bilgilendir (ornegin paylasilan
      // bir prod deep-link'i): aksi halde link bozuk/silinmis gibi gorunur.
      showToast("Bu projede prod erişiminiz yok; dev ortamı gösteriliyor.", "info");
    }
  }, [activeEnv, canAccessProd, updateQuery, showToast]);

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
    projectId: activeProject?.id,
    env: activeEnv,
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
    activeProject,
    activeEnv,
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
    await reloadSecrets(pageOffset);
  };

  const removeSecret = async (target?: Secret) => {
    const secretToDelete = target ?? selectedSecret;
    if (!secretToDelete) return;
    if (!(await deleteSecret(secretToDelete))) return;
    setShowSecretModal(false);
    setSelectedSecretId("");
    updateQuery({ secret: null });
    await reloadSecrets(pageOffset);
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
    updateQuery({ project: activeProject.id, env: activeEnv, secret: secret.id });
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
  };

  const projectCreateModal = (
    <ProjectCreateModal
      open={projectCreate.open}
      form={projectCreate.form}
      error={projectCreate.error}
      submitting={projectCreate.submitting}
      onChange={projectCreate.changeForm}
      onClose={projectCreate.closeModal}
      onSubmit={(event) => void projectCreate.submit(event)}
    />
  );

  if (!user) return null;

  if (!activeProject) {
    return (
      <NoProjectView
        projects={projects}
        loading={projectsLoading}
        error={projectsError}
        canCreateProject={canCreateProject}
        onSelectProject={(id) => updateQuery({ project: id })}
        onCreateProject={projectCreate.openModal}
        projectCreateModal={projectCreateModal}
      />
    );
  }

  // Aktif projede member/admin degilse salt okunur. Proje secili degilse
  // (liste gorunumu) yazma butonlari zaten gosterilmez.
  const isViewer = activeProjectRole !== "admin" && activeProjectRole !== "member";

  return (
    <div className="flex flex-col gap-6 p-6">
      <VaultAccessNotice
        vaultKeyReady={activeProject.vaultKeyReady !== false}
        pendingVaultKeys={activeProject.pendingVaultKeys ?? 0}
        canInitializeVault={activeProjectRole === "admin" && activeProject.keyCount === 0 && activeProject.prodAccess === true}
        accountType={user.accountType ?? "personal"}
      />

      <ProjectSecretsHeader
        projectName={activeProject.name}
        secretCount={secretPage.total}
        activeEnv={activeEnv}
        canAccessProd={canAccessProd}
        isViewer={isViewer}
        onBack={() => updateQuery({ project: null, env: null, secret: null })}
        onEnvChange={(env) => {
          setActiveEnv(env);
          updateQuery({ env, secret: null });
        }}
        onImport={() => setShowImportModal(true)}
        onExport={() => setShowExportModal(true)}
        onToggleCreateForm={() => setShowCreateForm((prev) => !prev)}
      />

      {showCreateForm && (
        <SecretCreateForm
          form={createForm}
          onChange={(updates) => setCreateForm((prev) => ({ ...prev, ...updates }))}
          secretTypes={secretTypes}
          submitting={submitting}
          onSubmit={() => void submitCreate()}
          onCancel={() => setShowCreateForm(false)}
        />
      )}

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

      {errorMessage && (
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
          sortKey={sortKey}
          sortDir={sortDir}
          onToggleSort={toggleSort}
          showSortNotice={secretPage.total > secretPage.limit}
          loadError={loadError}
          onRetry={() => void reloadSecrets(pageOffset)}
          onSelect={handleRowSelect}
          onOpenDetail={(secret) => openSecretModal(secret, "detail")}
          onOpenEdit={(secret) => openSecretModal(secret, "edit")}
          onCopy={(secret, mode) => void reveal.copySecret(secret, mode)}
          onDelete={(secret) => void removeSecret(secret)}
        />
      )}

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
        isViewer={isViewer}
        canDelete={activeProjectRole === "admin"}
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
        open={showExportModal}
        onClose={() => setShowExportModal(false)}
        projectId={activeProject.id}
        projectName={activeProject.name}
        activeEnv={activeEnv}
        availableTags={tags}
        onBuildExport={buildClientSideExport}
      />

      <ImportModal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        projectId={activeProject.id}
        projectName={activeProject.name}
        activeEnv={activeEnv}
        onImportPairs={importEncryptedPairs}
        onImported={() => {
          setPageOffset(0);
          void reloadSecrets(0);
        }}
      />
    </div>
  );
}

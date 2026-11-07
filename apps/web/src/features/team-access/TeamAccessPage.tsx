import { useEffect, useState } from "react";
import { AlertCircle, Check, Copy, ExternalLink, FolderOpen, Key, Mail, Plus, RefreshCw, Save, Trash2, Users, X } from "lucide-react";
import {
  addProjectMember,
  createServiceToken,
  createOrganizationInvite,
  sendOrganizationInviteEmail,
  createProject,
  deleteProject,
  fetchOrganizationInvites,
  fetchProjectVaultMembers,
  fetchServiceTokens,
  fetchProjectDetails,
  fetchUsers,
  revokeOrganizationInvite,
  removeProjectMember,
  revokeServiceToken,
  rotateOrganizationInvite,
  updateEnvironmentAccess,
  updateProjectMemberRole,
  updateProject,
  saveProjectVaultKey,
  type ProjectVaultMemberStatus,
} from "@core/api/client";
import { useAuth } from "@core/auth/AuthContext";
import { getProjectVaultKey } from "@core/crypto/vaultSession";
import { wrapProjectVaultKey } from "@core/crypto/vaultIdentity";
import { formatDateTimeTr } from "@core/format";
import { useProjectData } from "@core/projects/ProjectDataContext";
import {
  managesAnyProject,
  type Environment,
  type Invite,
  type ManagedUser,
  type ProjectDetail,
  type Role,
  type ServiceTokenInfo,
} from "@core/types";
import { useAppUi } from "@core/ui/AppUiContext";
import { Badge } from "@core/ui/Badge";
import { Button } from "@core/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@core/ui/Card";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { Modal } from "@core/ui/Modal";
import { Select } from "@core/ui/Select";
import { Spinner } from "@core/ui/Spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@core/ui/Tabs";
import { cn } from "@core/ui/cn";

const roleOptions: Role[] = ["admin", "member", "viewer"];
const roleLabels: Record<Role, string> = { admin: "Yönetici", member: "Üye", viewer: "İzleyici" };
const envOptions: Environment[] = ["local", "dev", "prod"];

type TeamAccessTab = "projects" | "members" | "vault" | "invites" | "tokens";

type VaultPromptState = {
  value: string;
  resolve: (value: string | null) => void;
};

export function TeamAccessPage() {
  const { user } = useAuth();
  const { showToast, confirm } = useAppUi();
  const { refreshProjects } = useProjectData();

  const [projects, setProjects] = useState<ProjectDetail[]>([]);
  const [allUsers, setAllUsers] = useState<ManagedUser[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({ name: "", slug: "", description: "", tags: "" });

  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState({ name: "", description: "", tags: "" });

  const [addMemberUserId, setAddMemberUserId] = useState("");
  const [addMemberRole, setAddMemberRole] = useState<Role>("member");
  const [memberRoleDrafts, setMemberRoleDrafts] = useState<Record<string, Role>>({});

  const [accessUserId, setAccessUserId] = useState("");
  const [accessEnv, setAccessEnv] = useState<Environment>("prod");
  const [accessRead, setAccessRead] = useState(true);
  const [accessExport, setAccessExport] = useState(false);
  const [serviceTokens, setServiceTokens] = useState<ServiceTokenInfo[]>([]);
  const [serviceTokenName, setServiceTokenName] = useState("");
  const [latestServiceToken, setLatestServiceToken] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TeamAccessTab>("projects");
  const [invites, setInvites] = useState<Invite[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [sendingInvite, setSendingInvite] = useState(false);
  const [expiresInHours, setExpiresInHours] = useState(720);
  const [maxUses, setMaxUses] = useState(0);
  const [latestInviteCode, setLatestInviteCode] = useState<string | null>(null);
  const [vaultMembers, setVaultMembers] = useState<ProjectVaultMemberStatus[]>([]);
  const [loadingVaultMembers, setLoadingVaultMembers] = useState(false);
  const [vaultPrompt, setVaultPrompt] = useState<VaultPromptState | null>(null);

  const parseErrorMessage = (message: string) => {
    if (message.includes("Forbidden") || message.includes("403")) {
      return "Bu sayfayı kullanmak için en az bir projede yönetici olmanız gerekiyor.";
    }
    return message;
  };

  const loadData = async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const p = await fetchProjectDetails();
      setProjects(p);
      // Kullanici listesi artik org kapsamli; en az bir projeyi yoneten
      // herkes uye ekleyebilmek icin ekip arkadaslarini gormeli.
      if (user && managesAnyProject(user)) {
        const u = await fetchUsers();
        setAllUsers(u);
      } else {
        setAllUsers([]);
      }
      setSelectedId((prev) => {
        if (prev && p.some((project) => project.id === prev)) return prev;
        return p[0]?.id ?? null;
      });
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
      setProjects([]);
      setAllUsers([]);
      setSelectedId(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    void loadData();
  }, [user]);

  const selected = projects.find((p) => p.id === selectedId) ?? null;

  useEffect(() => {
    if (selected) {
      setEditForm({ name: selected.name, description: selected.description, tags: selected.tags.join(", ") });
      setMemberRoleDrafts(
        Object.fromEntries(selected.members.map((m) => [m.userId, m.role])) as Record<string, Role>,
      );
    }
  }, [selected]);

  const loadVaultMembers = async (projectId: string) => {
    setLoadingVaultMembers(true);
    try {
      setVaultMembers(await fetchProjectVaultMembers(projectId));
    } catch (error) {
      setVaultMembers([]);
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    } finally {
      setLoadingVaultMembers(false);
    }
  };

  useEffect(() => {
    if (!selected) {
      setServiceTokens([]);
      setInvites([]);
      setVaultMembers([]);
      return;
    }
    void fetchServiceTokens(selected.id)
      .then((rows) => setServiceTokens(rows))
      .catch((error: Error) => setErrorMessage(parseErrorMessage(error.message)));
    void fetchOrganizationInvites(selected.id)
      .then((rows) => setInvites(rows))
      .catch((error: Error) => setErrorMessage(parseErrorMessage(error.message)));
    void loadVaultMembers(selected.id);
  }, [selectedId]);

  const requestVaultPassword = () =>
    new Promise<string | null>((resolve) => {
      setVaultPrompt({ value: "", resolve });
    });

  const closeVaultPrompt = () => {
    vaultPrompt?.resolve(null);
    setVaultPrompt(null);
  };

  const submitVaultPrompt = () => {
    if (!vaultPrompt) return;
    vaultPrompt.resolve(vaultPrompt.value);
    setVaultPrompt(null);
  };

  const handleCreate = async () => {
    if (!createForm.name.trim() || !createForm.slug.trim()) {
      setErrorMessage("Proje adı ve slug zorunludur.");
      return;
    }
    try {
      setErrorMessage("");
      await createProject({
        name: createForm.name.trim(),
        slug: createForm.slug.trim().toLowerCase().replace(/\s+/g, "-"),
        description: createForm.description.trim(),
        tags: createForm.tags.split(",").map((t) => t.trim()).filter(Boolean),
      });
      setShowCreate(false);
      setCreateForm({ name: "", slug: "", description: "", tags: "" });
      showToast("Proje oluşturuldu", "success");
      await loadData();
      await refreshProjects();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleUpdate = async () => {
    if (!selected) return;
    try {
      setErrorMessage("");
      await updateProject({
        projectId: selected.id,
        name: editForm.name.trim() || undefined,
        description: editForm.description.trim(),
        tags: editForm.tags.split(",").map((t) => t.trim()).filter(Boolean),
      });
      setEditMode(false);
      showToast("Proje güncellendi", "success");
      await loadData();
      await refreshProjects();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleDelete = async () => {
    if (!selected) return;
    const confirmed = await confirm({
      title: "Projeyi Sil",
      message: `"${selected.name}" projesi silinsin mi? Bu işlem geri alınamaz.`,
      confirmLabel: "Sil",
      cancelLabel: "Vazgeç",
      variant: "danger",
    });
    if (!confirmed) return;
    try {
      setErrorMessage("");
      await deleteProject(selected.id);
      setSelectedId(null);
      showToast("Proje silindi", "success");
      await loadData();
      await refreshProjects();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleAddMember = async () => {
    if (!selected || !addMemberUserId) return;
    try {
      setErrorMessage("");
      await addProjectMember({ projectId: selected.id, userId: addMemberUserId, role: addMemberRole });
      setAddMemberUserId("");
      // Once listeyi yenile; basarisiz olursa catch'e duser ve "Üye eklendi"
      // bildirimi + vault sekmesine gecis YAPILMAZ (yaniltici basari onlenir).
      await loadData();
      await refreshProjects();
      // Zero-knowledge constraint: the new member cannot decrypt any secret
      // until an admin wraps the project vault key for them. Send the admin
      // straight to the vault tab and tell them what's needed.
      showToast(
        "Üye eklendi. Vault sekmesinden bu üye için key paylaşmanız gerekiyor.",
        "info",
      );
      setActiveTab("vault");
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!selected) return;
    const confirmed = await confirm({
      title: "Üyeyi Çıkar",
      message: "Bu üye projeden çıkarılsın mı?",
      confirmLabel: "Çıkar",
      cancelLabel: "Vazgeç",
      variant: "danger",
    });
    if (!confirmed) return;
    try {
      setErrorMessage("");
      await removeProjectMember({ projectId: selected.id, userId });
      showToast("Üye çıkarıldı", "success");
      await loadData();
      await refreshProjects();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleUpdateMemberRole = async (userId: string) => {
    if (!selected) return;
    try {
      setErrorMessage("");
      await updateProjectMemberRole({
        projectId: selected.id,
        userId,
        role: memberRoleDrafts[userId] ?? "member",
      });
      showToast("Üye rolü güncellendi", "success");
      await loadData();
      await refreshProjects();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleSetAccess = async () => {
    if (!selected || !accessUserId) return;
    try {
      setErrorMessage("");
      await updateEnvironmentAccess({
        projectId: selected.id,
        userId: accessUserId,
        environment: accessEnv,
        canRead: accessRead,
        canExport: accessExport,
      });
      // Her iki yetki de kapaliysa bu aslinda bir erisim KALDIRMA islemidir;
      // "guncellendi" demek yaniltici olur (admin yetki vermek isterken
      // kazara kaldirmis olabilir). Toast sonucu durustce yansitsin.
      showToast(
        !accessRead && !accessExport
          ? "Ortam erişimi kaldırıldı"
          : "Ortam erişimi güncellendi",
        !accessRead && !accessExport ? "warning" : "success",
      );
      await refreshProjects();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleWrapProjectVaultKey = async (member: ProjectVaultMemberStatus) => {
    if (!selected || !user) return;
    if (!member.publicKey) {
      showToast("Üye önce kendi vault kurulumunu tamamlamalı", "error");
      return;
    }

    try {
      setErrorMessage("");
      const projectKey = await getProjectVaultKey({
        projectId: selected.id,
        userId: user.id,
        allowCreate: false,
      }, requestVaultPassword);
      const encryptedProjectKey = await wrapProjectVaultKey(projectKey, member.publicKey);
      await saveProjectVaultKey({
        projectId: selected.id,
        userId: member.userId,
        encryptedProjectKey,
      });
      showToast("Project vault key üye için paylaşıldı", "success");
      await loadVaultMembers(selected.id);
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleCreateServiceToken = async () => {
    if (!selected || !serviceTokenName.trim()) return;
    try {
      setErrorMessage("");
      const created = await createServiceToken({ projectId: selected.id, name: serviceTokenName.trim() });
      setLatestServiceToken(created.token);
      setServiceTokenName("");
      showToast("Servis token oluşturuldu", "success");
      // Liste yenilemesini AYRI ele al: token "yalnizca bir kez" gosterilir;
      // bir refresh hatasi token panelini bir hata banner'iyla ortup
      // kullanicinin tek kopyasini kaybetmesine yol acmamali.
      try {
        setServiceTokens(await fetchServiceTokens(selected.id));
      } catch {
        // Token olusturuldu ve gosteriliyor; liste yenileme hatasi yutulur.
      }
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleRevokeServiceToken = async (tokenId: string) => {
    if (!selected) return;
    const confirmed = await confirm({
      title: "Servis Tokenını İptal Et",
      message: "Bu token artık CI/CD veya script erişimi için kullanılamayacak.",
      confirmLabel: "İptal Et",
      cancelLabel: "Vazgeç",
      variant: "danger",
    });
    if (!confirmed) return;
    try {
      await revokeServiceToken({ projectId: selected.id, tokenId });
      showToast("Servis tokenı iptal edildi", "success");
      setServiceTokens(await fetchServiceTokens(selected.id));
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const refreshInvites = async () => {
    if (!selected) return;
    setInvites(await fetchOrganizationInvites(selected.id));
  };

  // Davet ayarlarini dogrula: bos/gecersiz girdi sessizce 1 saat / 0 kullanima
  // dusmek yerine net bir mesajla reddedilir.
  const validateInviteSettings = (): boolean => {
    if (!Number.isFinite(expiresInHours) || expiresInHours < 1) {
      setErrorMessage("Geçerlilik süresi en az 1 saat olmalıdır.");
      return false;
    }
    if (!Number.isFinite(maxUses) || maxUses < 0) {
      setErrorMessage("Kullanım limiti 0 veya daha büyük olmalıdır.");
      return false;
    }
    return true;
  };

  const handleCreateInvite = async () => {
    if (!selected) return;
    setErrorMessage("");
    if (!validateInviteSettings()) return;
    try {
      const created = await createOrganizationInvite({ projectId: selected.id, expiresInHours, maxUses });
      setLatestInviteCode(created.code);
      showToast("Yeni davet anahtarı oluşturuldu", "success");
      await refreshInvites();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleRotateInvite = async () => {
    if (!selected) return;
    setErrorMessage("");
    if (!validateInviteSettings()) return;
    try {
      const created = await rotateOrganizationInvite({ projectId: selected.id, expiresInHours, maxUses });
      setLatestInviteCode(created.code);
      showToast("Aktif davet anahtarı yenilendi", "success");
      await refreshInvites();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleSendInviteEmail = async () => {
    if (!selected || !inviteEmail.trim()) return;
    setSendingInvite(true);
    try {
      setErrorMessage("");
      const sonuc = await sendOrganizationInviteEmail({
        projectId: selected.id,
        email: inviteEmail.trim(),
        expiresInHours: Number.isNaN(expiresInHours) ? 72 : expiresInHours,
      });
      setInviteEmail("");
      showToast(`Davet ${sonuc.email} adresine gönderildi`, "success");
      // Liste yenilemesi basarisiz olsa bile davet gonderildi; hata bastirilmaz
      // ama gonderim bilgisini de gizlemesin.
      try {
        setInvites(await fetchOrganizationInvites(selected.id));
      } catch {
        // Liste yenilenemedi; davet yine de gonderildi.
      }
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    } finally {
      setSendingInvite(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (!selected) return;
    const approved = await confirm({
      title: "Daveti İptal Et",
      message: "Bu davet anahtarı pasif edilsin mi?",
      confirmLabel: "Pasif Et",
      cancelLabel: "Vazgeç",
      variant: "danger",
    });
    if (!approved) return;

    try {
      setErrorMessage("");
      await revokeOrganizationInvite({ projectId: selected.id, inviteId });
      showToast("Davet anahtarı pasif edildi", "success");
      await refreshInvites();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const copyLatestInviteCode = async () => {
    if (!latestInviteCode) return;
    try {
      await navigator.clipboard.writeText(latestInviteCode);
      showToast("Davet anahtarı panoya kopyalandı", "success");
    } catch {
      showToast("Kopyalama başarısız oldu", "error");
    }
  };

  const copyLatestInviteLink = async () => {
    if (!latestInviteCode) return;
    const inviteLink = `${window.location.origin}/register?inviteCode=${encodeURIComponent(latestInviteCode)}`;
    try {
      await navigator.clipboard.writeText(inviteLink);
      showToast("Davet bağlantısı panoya kopyalandı", "success");
    } catch {
      showToast("Bağlantı kopyalanamadı", "error");
    }
  };

  if (!user) return null;

  const availableUsers = selected
    ? allUsers.filter((u) => u.isActive && !selected.members.some((m) => m.userId === u.id))
    : [];

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left panel: project list */}
      <div className="w-72 shrink-0 border-r border-[var(--border)] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-4 py-4 border-b border-[var(--border)]">
          <h1 className="text-base font-semibold text-[var(--foreground)]">Ekip & Erişim</h1>
          <Button
            size="sm"
            variant={showCreate ? "outline" : "default"}
            onClick={() => setShowCreate((prev) => !prev)}
          >
            {showCreate ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {showCreate ? "İptal" : "Yeni"}
          </Button>
        </div>

        {showCreate && (
          <div className="px-4 py-3 border-b border-[var(--border)] space-y-2 bg-[var(--muted)]/30">
            <Input
              placeholder="Proje Adı"
              value={createForm.name}
              onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))}
              className="h-8 text-sm"
            />
            <Input
              placeholder="Slug (örn: my-project)"
              value={createForm.slug}
              onChange={(e) => setCreateForm((p) => ({ ...p, slug: e.target.value }))}
              className="h-8 text-sm"
            />
            <Input
              placeholder="Açıklama"
              value={createForm.description}
              onChange={(e) => setCreateForm((p) => ({ ...p, description: e.target.value }))}
              className="h-8 text-sm"
            />
            <Input
              placeholder="Etiketler (virgül ile)"
              value={createForm.tags}
              onChange={(e) => setCreateForm((p) => ({ ...p, tags: e.target.value }))}
              className="h-8 text-sm"
            />
            <Button size="sm" className="w-full" onClick={() => void handleCreate()}>
              <Check className="h-3.5 w-3.5" />
              Oluştur
            </Button>
          </div>
        )}

        {errorMessage && (
          <div className="px-4 py-2 text-xs text-[var(--destructive-text)] flex items-center gap-1">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            {errorMessage}
          </div>
        )}

        {loading && <div className="px-4 py-3"><Spinner /></div>}

        <div className="flex-1 overflow-y-auto">
          {projects.map((p) => (
            <button
              key={p.id}
              type="button"
              className={cn(
                "w-full text-left px-4 py-3 border-b border-[var(--border)] hover:bg-[var(--accent)] transition-colors",
                p.id === selectedId && "bg-[var(--accent)] border-l-2 border-l-[var(--primary)]",
              )}
              onClick={() => setSelectedId(p.id)}
            >
              <div className="font-medium text-sm text-[var(--foreground)] truncate">{p.name}</div>
              <div className="text-xs text-[var(--muted-foreground)] mt-0.5 truncate">
                {p.slug} · {p.members.length} üye
                {p.tags.length > 0 && ` · ${p.tags.join(", ")}`}
              </div>
            </button>
          ))}
          {projects.length === 0 && !loading && (
            <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
              <FolderOpen className="h-10 w-10 text-[var(--muted-foreground)]/40 mb-3" />
              <p className="text-sm font-medium text-[var(--foreground)]">Henüz proje yok</p>
              <p className="text-xs text-[var(--muted-foreground)] mt-1">
                "Yeni" butonuna tıklayarak başlayın.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Right panel: project detail */}
      <div className="flex-1 overflow-y-auto">
        {selected ? (
          <div className="p-6 space-y-6">
            {/* Project header */}
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-xl font-semibold text-[var(--foreground)]">{selected.name}</h2>
                <p className="text-sm text-[var(--muted-foreground)] mt-0.5">
                  {selected.slug}
                  {selected.description && ` · ${selected.description}`}
                </p>
                {selected.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {selected.tags.map((tag) => (
                      <Badge key={tag} variant="secondary">{tag}</Badge>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex gap-2 shrink-0">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setEditMode((prev) => !prev)}
                >
                  {editMode ? "İptal" : "Düzenle"}
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => void handleDelete()}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Sil
                </Button>
              </div>
            </div>

            <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as TeamAccessTab)} className="space-y-4">
              <TabsList className="flex w-full justify-start overflow-x-auto">
                <TabsTrigger value="projects">Projeler</TabsTrigger>
                <TabsTrigger value="members">Üyeler</TabsTrigger>
                <TabsTrigger value="vault">Vault</TabsTrigger>
                <TabsTrigger value="invites">Davetler</TabsTrigger>
                <TabsTrigger value="tokens">Servis Tokenları</TabsTrigger>
              </TabsList>

              <TabsContent value="projects" className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">Proje Özeti</CardTitle>
                  </CardHeader>
                  <CardContent className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
                    <div>
                      <span className="text-xs text-[var(--muted-foreground)]">Slug</span>
                      <p className="font-medium text-[var(--foreground)]">{selected.slug}</p>
                    </div>
                    <div>
                      <span className="text-xs text-[var(--muted-foreground)]">Üye</span>
                      <p className="font-medium text-[var(--foreground)]">{selected.members.length}</p>
                    </div>
                    <div>
                      <span className="text-xs text-[var(--muted-foreground)]">Etiket</span>
                      <p className="font-medium text-[var(--foreground)]">{selected.tags.length || "-"}</p>
                    </div>
                  </CardContent>
                </Card>

            {/* Edit form */}
            {editMode && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Proje Bilgilerini Düzenle</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Proje Adı</Label>
                      <Input
                        value={editForm.name}
                        onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                        placeholder="Proje Adı"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Açıklama</Label>
                      <Input
                        value={editForm.description}
                        onChange={(e) => setEditForm((p) => ({ ...p, description: e.target.value }))}
                        placeholder="Açıklama"
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label>Etiketler (virgül ile ayırın)</Label>
                      <Input
                        value={editForm.tags}
                        onChange={(e) => setEditForm((p) => ({ ...p, tags: e.target.value }))}
                        placeholder="backend, web"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <Button size="sm" onClick={() => void handleUpdate()}>
                      <Save className="h-3.5 w-3.5" />
                      Kaydet
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}
              </TabsContent>

            {/* Members */}
              <TabsContent value="members" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Users className="h-4 w-4" />
                  Proje Üyeleri
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {selected.members.length === 0 && (
                  <p className="text-sm text-[var(--muted-foreground)] text-center py-4">
                    Henüz üye yok. Aşağıdan üye ekleyin.
                  </p>
                )}
                {selected.members.map((m) => (
                  <div
                    key={m.userId}
                    className="flex flex-wrap items-center gap-3 rounded-md border border-[var(--border)] px-3 py-2"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-[var(--foreground)] truncate">{m.displayName}</div>
                      <div className="text-xs text-[var(--muted-foreground)] truncate">{m.email}</div>
                    </div>
                    <Select
                      value={memberRoleDrafts[m.userId] ?? m.role}
                      onChange={(e) => setMemberRoleDrafts((prev) => ({ ...prev, [m.userId]: e.target.value as Role }))}
                      className="w-auto h-8 text-xs"
                    >
                      {roleOptions.map((role) => (
                        <option key={role} value={role}>{roleLabels[role]}</option>
                      ))}
                    </Select>
                    <Button size="sm" variant="outline" onClick={() => void handleUpdateMemberRole(m.userId)}>
                      <Check className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => void handleRemoveMember(m.userId)}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}

                {/* Add member */}
                <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border)]">
                  <Select
                    value={addMemberUserId}
                    onChange={(e) => setAddMemberUserId(e.target.value)}
                    className="flex-1 min-w-[160px] h-8 text-sm"
                  >
                    <option value="">Kullanıcı seç...</option>
                    {availableUsers.map((u) => (
                      <option key={u.id} value={u.id}>{u.displayName} ({u.email})</option>
                    ))}
                  </Select>
                  <Select
                    value={addMemberRole}
                    onChange={(e) => setAddMemberRole(e.target.value as Role)}
                    className="w-auto h-8 text-sm"
                  >
                    {roleOptions.map((r) => (
                      <option key={r} value={r}>{roleLabels[r]}</option>
                    ))}
                  </Select>
                  <Button
                    size="sm"
                    onClick={() => void handleAddMember()}
                    disabled={!addMemberUserId}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Üye Ekle
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Environment access */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Ortam Erişim Yönetimi</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-[var(--muted-foreground)]">
                  Özellikle prod ortamı için kullanıcı bazlı erişim ayarla.
                </p>
                <div className="flex flex-wrap gap-3 items-end">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Kullanıcı</Label>
                    <Select
                      value={accessUserId}
                      onChange={(e) => setAccessUserId(e.target.value)}
                      className="h-8 text-sm"
                    >
                      <option value="">Kullanıcı seç...</option>
                      {selected.members.map((m) => (
                        <option key={m.userId} value={m.userId}>{m.displayName}</option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Ortam</Label>
                    <Select
                      value={accessEnv}
                      onChange={(e) => setAccessEnv(e.target.value as Environment)}
                      className="h-8 text-sm"
                    >
                      {envOptions.map((env) => (
                        <option key={env} value={env}>{env.toUpperCase()}</option>
                      ))}
                    </Select>
                  </div>
                  <label className="flex items-center gap-1.5 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={accessRead}
                      onChange={(e) => setAccessRead(e.target.checked)}
                      className="rounded"
                    />
                    Okuma
                  </label>
                  <label className="flex items-center gap-1.5 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={accessExport}
                      onChange={(e) => setAccessExport(e.target.checked)}
                      className="rounded"
                    />
                    Dışarı Aktarım
                  </label>
                  <Button
                    size="sm"
                    onClick={() => void handleSetAccess()}
                    disabled={!accessUserId}
                  >
                    <Save className="h-3.5 w-3.5" />
                    Erişimi Kaydet
                  </Button>
                </div>
              </CardContent>
            </Card>
              </TabsContent>

              <TabsContent value="vault" className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Key className="h-4 w-4" />
                      Vault Key Paylasimi
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {loadingVaultMembers && <Spinner text="Vault durumları yükleniyor…" />}
                    {!loadingVaultMembers && vaultMembers.length === 0 && (
                      <p className="text-sm text-[var(--muted-foreground)]">
                        Vault durumu bulunamadı.
                      </p>
                    )}
                    {vaultMembers.map((member) => {
                      const isSelf = member.userId === user.id;
                      const canWrap = Boolean(member.publicKey && !member.hasProjectKey && !isSelf);
                      return (
                        <div
                          key={member.userId}
                          className="flex flex-wrap items-center gap-3 rounded-md border border-[var(--border)] px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium text-[var(--foreground)] truncate">
                              {member.displayName}
                            </div>
                            <div className="text-xs text-[var(--muted-foreground)] truncate">
                              {member.email}
                            </div>
                          </div>
                          <Badge variant={member.vaultConfigured ? "success" : "secondary"}>
                            {member.vaultConfigured ? "Vault aktif" : "Vault yok"}
                          </Badge>
                          <Badge variant={member.hasProjectKey ? "success" : "secondary"}>
                            {member.hasProjectKey ? "Key paylasildi" : "Key eksik"}
                          </Badge>
                          <div className="text-xs text-[var(--muted-foreground)] min-w-[130px]">
                            {formatDateTimeTr(member.projectKeyUpdatedAt ?? null, "Güncelleme yok")}
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleWrapProjectVaultKey(member)}
                            disabled={!canWrap}
                          >
                            <Key className="h-3.5 w-3.5" />
                            Key Paylas
                          </Button>
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="invites" className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Mail className="h-4 w-4" />
                      E-posta ile Davet Et
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-sm text-[var(--muted-foreground)]">
                      Davet bağlantısı doğrudan kişiye gider; kod paylaşmanız gerekmez.
                      Bağlantı tek kullanımlıktır.
                    </p>
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="min-w-[220px] flex-1 space-y-1.5">
                        <Label htmlFor="invite-email">E-posta adresi</Label>
                        <Input
                          id="invite-email"
                          type="email"
                          placeholder="ornek@sirket.com"
                          value={inviteEmail}
                          onChange={(event) => setInviteEmail(event.target.value)}
                        />
                      </div>
                      <Button
                        size="sm"
                        disabled={!inviteEmail.trim() || sendingInvite}
                        onClick={() => void handleSendInviteEmail()}
                      >
                        <Mail className="h-3.5 w-3.5" />
                        {sendingInvite ? "Gönderiliyor…" : "Davet Gönder"}
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Key className="h-4 w-4" />
                      Davet Anahtarı Ayarları
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="invite-expires-hours">Geçerlilik (saat)</Label>
                        <Input
                          id="invite-expires-hours"
                          type="number"
                          min={1}
                          max={8760}
                          value={Number.isNaN(expiresInHours) ? "" : expiresInHours}
                          onChange={(event) =>
                            setExpiresInHours(event.target.value === "" ? NaN : Number(event.target.value))
                          }
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="invite-max-uses">Kullanım Limiti (0 = sınırsız)</Label>
                        <Input
                          id="invite-max-uses"
                          type="number"
                          min={0}
                          max={10000}
                          value={Number.isNaN(maxUses) ? "" : maxUses}
                          onChange={(event) =>
                            setMaxUses(event.target.value === "" ? NaN : Number(event.target.value))
                          }
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => void handleCreateInvite()}>
                        <Plus className="h-3.5 w-3.5" />
                        Anahtar Üret
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void handleRotateInvite()}>
                        <RefreshCw className="h-3.5 w-3.5" />
                        Anahtar Yenile
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                {latestInviteCode && (
                  <Card className="border-[var(--primary)]/30">
                    <CardHeader>
                      <CardTitle className="text-sm">Son Üretilen Davet Anahtarı</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <code className="block rounded bg-[var(--muted)] px-3 py-2 font-mono text-sm break-all">
                        {latestInviteCode}
                      </code>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => void copyLatestInviteCode()}>
                          <Copy className="h-3.5 w-3.5" />
                          Kopyala
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => void copyLatestInviteLink()}>
                          <ExternalLink className="h-3.5 w-3.5" />
                          Davet Linki Kopyala
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )}

                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">Mevcut Davet Anahtarları</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {invites.length === 0 && (
                      <p className="text-sm text-[var(--muted-foreground)]">Davet anahtarı bulunmuyor.</p>
                    )}
                    {invites.map((invite) => (
                      <div
                        key={invite.id}
                        className="flex flex-wrap items-center gap-3 rounded-md border border-[var(--border)] px-3 py-2"
                      >
                        <Badge variant={invite.isActive ? "success" : "secondary"}>
                          {invite.isActive ? "Aktif" : "Pasif"}
                        </Badge>
                        <span className="text-xs text-[var(--muted-foreground)]">
                          Kullanım: {invite.usedCount}/{invite.maxUses === 0 ? "sınırsız" : invite.maxUses}
                        </span>
                        <span className="text-xs text-[var(--muted-foreground)]">
                          Bitiş: {formatDateTimeTr(invite.expiresAt, "Yok")}
                        </span>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => void handleRevokeInvite(invite.id)}
                          disabled={!invite.isActive}
                          className="ml-auto"
                        >
                          <X className="h-3.5 w-3.5" />
                          Pasif Et
                        </Button>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </TabsContent>

            {/* Service tokens */}
              <TabsContent value="tokens" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Key className="h-4 w-4" />
                  CI / Servis Tokenları
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs text-[var(--muted-foreground)]">
                  Build pipeline veya otomasyon araçları için proje bazlı dışa aktarım tokenı oluşturun.
                </p>

                <div className="flex gap-2">
                  <Input
                    value={serviceTokenName}
                    onChange={(e) => setServiceTokenName(e.target.value)}
                    placeholder="Örn: GitHub Actions Prod Export"
                    className="flex-1"
                  />
                  <Button
                    size="sm"
                    onClick={() => void handleCreateServiceToken()}
                    disabled={!serviceTokenName.trim()}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Token Oluştur
                  </Button>
                </div>

                {latestServiceToken && (
                  <div className="rounded-lg border border-[var(--primary)]/30 bg-[var(--primary)]/5 p-4 space-y-2">
                    <p className="text-sm font-medium text-[var(--foreground)]">Yeni servis tokenı</p>
                    <code className="block text-xs font-mono bg-[var(--muted)] rounded px-3 py-2 break-all">
                      {latestServiceToken}
                    </code>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Bu deger sadece bir kez gosterilir. Plaintext export gecici olarak kapali; tokeni ileride
                      şifreli otomasyon akışı için saklayın.
                    </p>
                  </div>
                )}

                {serviceTokens.length === 0 && (
                  <p className="text-xs text-[var(--muted-foreground)]">Henüz servis tokenı oluşturulmadı.</p>
                )}

                <div className="space-y-2">
                  {serviceTokens.map((token) => (
                    <div
                      key={token.id}
                      className="flex items-center gap-3 rounded-md border border-[var(--border)] px-3 py-2"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-[var(--foreground)]">{token.name}</div>
                        <div className="text-xs text-[var(--muted-foreground)] font-mono">{token.tokenPreview}</div>
                        <div className="text-xs text-[var(--muted-foreground)]">
                          Son kullanım: {formatDateTimeTr(token.lastUsedAt, "Henüz kullanılmadı")}
                        </div>
                      </div>
                      {token.revokedAt ? (
                        <Badge variant="secondary">İptal Edildi</Badge>
                      ) : (
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => void handleRevokeServiceToken(token.id)}
                        >
                          İptal Et
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
              </TabsContent>
            </Tabs>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-full py-16 text-center px-6">
            <FolderOpen className="h-16 w-16 text-[var(--muted-foreground)]/30 mb-4" />
            <h3 className="text-base font-medium text-[var(--foreground)] mb-1">Proje seçilmedi</h3>
            <p className="text-sm text-[var(--muted-foreground)]">
              Detay görmek için soldan bir proje seçin.
            </p>
          </div>
        )}
      </div>
      <Modal
        open={vaultPrompt !== null}
        onClose={closeVaultPrompt}
        title="Vault Şifresi"
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            submitVaultPrompt();
          }}
        >
          <p className="text-sm text-[var(--muted-foreground)]">
            Project key'i üye için wrap etmek üzere vault şifrenizi girin.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="team-vault-password">Vault sifresi</Label>
            <Input
              id="team-vault-password"
              type="password"
              autoFocus
              value={vaultPrompt?.value ?? ""}
              onChange={(event) =>
                setVaultPrompt((current) =>
                  current ? { ...current, value: event.target.value } : current,
                )
              }
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={closeVaultPrompt}>
              Vazgec
            </Button>
            <Button type="submit" disabled={!vaultPrompt?.value.trim()}>
              Devam Et
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

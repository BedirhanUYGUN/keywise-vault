import type { ComponentType } from "react";
import {
  ClipboardList,
  FolderKey,
  History,
  KeyRound,
  Settings,
  Users,
} from "lucide-react";
import { managesAnyProject, type User } from "../types";

export type NavItem = {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** Organizasyon sahibine ozel (kullanici yonetimi, denetim kaydi). */
  ownerOnly?: boolean;
  /** En az bir projede admin olanlara gorunur (ekip yonetimi). */
  projectAdminOnly?: boolean;
  /** Sadece company hesaplarinda gorunur; bireysel kullanici ekip yuku gormez. */
  companyOnly?: boolean;
};

export function isCompanyAccount(user: Pick<User, "accountType">): boolean {
  // accountType eski oturum payload'larinda olmayabilir; yoklugu bireysel sayilir.
  return user.accountType === "company";
}

export const navItems: NavItem[] = [
  // Ana ekran projeler-arasi duz liste + arama (plan Faz 2a); "Arama" sayfasi
  // route olarak kalir ama nav'dan cikar: Anahtarlar ve Ctrl+K onu kapsar.
  { to: "/", label: "Anahtarlar", icon: KeyRound },
  { to: "/projects", label: "Projeler", icon: FolderKey },
  { to: "/team-access", label: "Ekip & Erişim", icon: Users, projectAdminOnly: true, companyOnly: true },
  // Bireysel hesapta sidebar: Anahtarlar · Projeler · Ayarlar (plan Faz 2d);
  // Gecmisim Ayarlar > Oturumlar icinden acilir.
  { to: "/activity", label: "Geçmişim", icon: History, companyOnly: true },
  { to: "/settings", label: "Ayarlar", icon: Settings },
  { to: "/users", label: "Kullanıcılar", icon: Users, ownerOnly: true, companyOnly: true },
  { to: "/audit", label: "Denetim Kaydı", icon: ClipboardList, ownerOnly: true, companyOnly: true },
];

export function visibleNavItemsFor(user: User): NavItem[] {
  const company = isCompanyAccount(user);
  return navItems.filter((item) => {
    if (item.companyOnly && !company) return false;
    // Yetki artik global rolden degil: org sahipligi + proje uyeligi.
    if (item.ownerOnly) return Boolean(user.isOwner);
    if (item.projectAdminOnly) return managesAnyProject(user);
    return true;
  });
}

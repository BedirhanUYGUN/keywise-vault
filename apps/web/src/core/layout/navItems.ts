import type { ComponentType } from "react";
import {
  ClipboardList,
  FolderKey,
  History,
  KeyRound,
  Settings,
  Trash2,
  Users,
} from "lucide-react";
import type { User } from "../types";

export type NavItem = {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  adminOnly?: boolean;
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
  { to: "/team-access", label: "Ekip & Erişim", icon: Users, adminOnly: true, companyOnly: true },
  { to: "/trash", label: "Çöp Kutusu", icon: Trash2, companyOnly: true },
  // Bireysel hesapta sidebar: Anahtarlar · Projeler · Ayarlar (plan Faz 2d);
  // Gecmisim Ayarlar > Oturumlar icinden acilir.
  { to: "/activity", label: "Geçmişim", icon: History, companyOnly: true },
  { to: "/settings", label: "Ayarlar", icon: Settings },
  { to: "/users", label: "Kullanıcılar", icon: Users, adminOnly: true, companyOnly: true },
  { to: "/audit", label: "Denetim Kaydı", icon: ClipboardList, adminOnly: true, companyOnly: true },
];

export function visibleNavItemsFor(user: User): NavItem[] {
  const company = isCompanyAccount(user);
  const admin = user.companyRole === "admin";
  return navItems
    .filter(item => (!item.companyOnly || company) && (!item.adminOnly || admin))
    .map(item => item.to === "/trash" && !admin ? { ...item, label: "Silme taleplerim" } : item);
}

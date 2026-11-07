import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { VaultAccessNotice } from "@features/projects/components/VaultAccessNotice";

function goster(props: {
  vaultKeyReady: boolean;
  pendingVaultKeys: number;
  canInitializeVault?: boolean;
  accountType?: "personal" | "company";
}) {
  return render(
    <MemoryRouter>
      <VaultAccessNotice {...props} />
    </MemoryRouter>,
  );
}

describe("VaultAccessNotice", () => {
  it("ilk anahtari ekleyebilen proje yoneticisine otomatik kasa olusturmayi anlatir", () => {
    goster({ vaultKeyReady: false, pendingVaultKeys: 0, canInitializeVault: true });

    expect(screen.getByText("İlk anahtarı eklemeye hazırsınız")).toBeInTheDocument();
    expect(screen.getByText(/proje kasası bu cihazda otomatik oluşturulur/i)).toBeInTheDocument();
    expect(screen.queryByText(/proje yöneticisinin/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Ekip & Erişim/i)).not.toBeInTheDocument();
  });

  it("bireysel hesapta eksik kasa erisimini gizli ekip ekranina yonlendirmez", () => {
    goster({ vaultKeyReady: false, pendingVaultKeys: 0 });

    expect(screen.getByText(/anahtarlarını henüz açamıyorsunuz/i)).toBeInTheDocument();
    expect(screen.queryByText(/Ekip & Erişim/i)).not.toBeInTheDocument();
    expect(screen.getByText(/kasa erişimi geri kazanılana kadar/i)).toBeInTheDocument();
  });

  it("bireysel hesapta bekleyen erisim icin gizli ekip ekranina baglanti vermez", () => {
    goster({ vaultKeyReady: true, pendingVaultKeys: 2 });

    expect(screen.getByText("2 kişi bu projenin kasasını bekliyor")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("anahtari olmayan uyeye durumu anlatir", () => {
    // Onceden bu kullanici sessizce cozulemeyen bir liste goruyordu.
    goster({ vaultKeyReady: false, pendingVaultKeys: 0, accountType: "company" });

    expect(
      screen.getByText(/anahtarlarını henüz açamıyorsunuz/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/kasa erişimini sizin için bir kez paylaşması/i)).toBeInTheDocument();
  });

  it("kendi anahtari eksikse bekleyen uye uyarisi yerine kendi durumunu gosterir", () => {
    goster({ vaultKeyReady: false, pendingVaultKeys: 3 });

    expect(screen.getByText(/henüz açamıyorsunuz/i)).toBeInTheDocument();
    expect(screen.queryByText(/kişi bu projenin kasasını bekliyor/i)).not.toBeInTheDocument();
  });

  it("yoneticiye bekleyen uye sayisini ve nereden paylasacagini soyler", () => {
    goster({ vaultKeyReady: true, pendingVaultKeys: 2, accountType: "company" });

    expect(screen.getByText("2 kişi bu projenin kasasını bekliyor")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ekip & Erişim/i })).toHaveAttribute(
      "href",
      "/team-access",
    );
  });

  it("her sey yolundayken hicbir sey gostermez", () => {
    const { container } = goster({ vaultKeyReady: true, pendingVaultKeys: 0 });
    expect(container).toBeEmptyDOMElement();
  });
});

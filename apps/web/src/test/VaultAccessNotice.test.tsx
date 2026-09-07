import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { VaultAccessNotice } from "@features/projects/components/VaultAccessNotice";

function goster(props: { vaultKeyReady: boolean; pendingVaultKeys: number }) {
  return render(
    <MemoryRouter>
      <VaultAccessNotice {...props} />
    </MemoryRouter>,
  );
}

describe("VaultAccessNotice", () => {
  it("anahtari olmayan uyeye durumu anlatir", () => {
    // Onceden bu kullanici sessizce cozulemeyen bir liste goruyordu.
    goster({ vaultKeyReady: false, pendingVaultKeys: 0 });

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
    goster({ vaultKeyReady: true, pendingVaultKeys: 2 });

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

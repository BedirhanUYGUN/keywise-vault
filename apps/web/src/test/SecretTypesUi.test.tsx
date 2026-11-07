import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { encodeFileSecret, encodeStructuredSecret } from "@core/secrets/secretFields";
import type { Secret } from "@core/types";
import {
  emptyForm,
  SecretFormFields,
  type SecretFormState,
} from "@features/projects/components/SecretFormFields";
import { SecretDetailModal } from "@features/projects/components/SecretDetailModal";
import { SecretContextFields } from "@features/projects/components/SecretContextFields";

/** Form kontrollu bileşen; testte durumu tutan ince bir sarmalayici. */
function FormHarness({ type }: { type: string }) {
  const [form, setForm] = useState<SecretFormState>({ ...emptyForm });
  return (
    <>
      <button onClick={() => setForm((f) => ({ ...f, type }))}>tipi-sec</button>
      <SecretFormFields
        form={form}
        onChange={(updates) => setForm((prev) => ({ ...prev, ...updates }))}
        secretTypes={["key", "ssh", "database", "login", "file"]}
      />
    </>
  );
}

describe("SecretFormFields — tipe göre alanlar", () => {
  it("gives simultaneous context forms unique stable labels and help references", () => {
    const context = { description: "İlk form", hostedProjects: [{ name: "Apollo", path: "/srv/apollo" }] };
    const forms = (secondDescription: string) => <>
      <section data-testid="first-context"><SecretContextFields context={context} isServer onChange={vi.fn()} /></section>
      <section data-testid="second-context"><SecretContextFields context={{ ...context, description: secondDescription }} isServer onChange={vi.fn()} /></section>
    </>;
    const { container, rerender } = render(forms("İkinci form"));
    const ids = Array.from(container.querySelectorAll("[id]"), (node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    const first = screen.getByTestId("first-context");
    const second = screen.getByTestId("second-context");
    const firstDescription = within(first).getByLabelText("Kullanım amacı");
    const secondDescription = within(second).getByLabelText("Kullanım amacı");
    expect(firstDescription).toHaveValue("İlk form");
    expect(secondDescription).toHaveValue("İkinci form");
    for (const section of [first, second]) {
      for (const label of section.querySelectorAll("label")) {
        expect(label.control).not.toBeNull();
        expect(section.contains(label.control)).toBe(true);
      }
      for (const control of section.querySelectorAll("[aria-describedby]")) {
        const help = document.getElementById(control.getAttribute("aria-describedby")!);
        expect(section.contains(help)).toBe(true);
      }
    }
    const originalId = secondDescription.id;
    rerender(forms("Güncel ikinci form"));
    expect(within(screen.getByTestId("second-context")).getByLabelText("Kullanım amacı").id).toBe(originalId);
  });

  it("kullanım amacını ve sunucu envanterini ayrı, agentlara açık alanlarda düzenler", async () => {
    const user = userEvent.setup();
    render(<FormHarness type="ssh" />);
    await user.selectOptions(screen.getByLabelText("Tip"), "ssh");
    await user.click(screen.getByText("Kullanım amacı ve agent bilgileri"));
    expect(screen.getByText(/Bu bilgiler agentlar tarafından görülebilir/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("Kullanım amacı"), { target: { value: "Üretim uygulamalarının dağıtımı" } });
    fireEvent.change(screen.getByLabelText("İzinler"), { target: { value: "read, deploy" } });
    fireEvent.change(screen.getByLabelText("Sunucu adı"), { target: { value: "A sunucusu" } });
    fireEvent.change(screen.getByLabelText("IP / sunucu adresi"), { target: { value: "192.0.2.10" } });
    await user.click(screen.getByRole("button", { name: "Proje bilgisi ekle" }));
    fireEvent.change(screen.getByLabelText("1. proje adı"), { target: { value: "Apollo" } });
    fireEvent.change(screen.getByLabelText("1. proje yolu"), { target: { value: "/srv/apollo" } });
    expect(screen.getByLabelText("Kullanım amacı")).toHaveValue("Üretim uygulamalarının dağıtımı");
    expect(screen.getByLabelText("1. proje adı")).toHaveValue("Apollo");
  });

  it("ssh seçilince şema alanları çıkar, tek değer kutusu kaybolur", async () => {
    const user = userEvent.setup();
    render(<FormHarness type="ssh" />);

    expect(screen.getByLabelText("Gizli Anahtar Değeri")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Tip"), "ssh");

    expect(screen.queryByLabelText("Gizli Anahtar Değeri")).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Sunucu \*/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Kullanıcı/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Özel anahtar/)).toBeInTheDocument();
    // Varsayilan port sema uzerinden doldurulur.
    expect(screen.getByLabelText(/Port/)).toHaveValue(22);
  });

  it("database seçilince veritabanı alanları gelir", async () => {
    const user = userEvent.setup();
    render(<FormHarness type="database" />);
    await user.selectOptions(screen.getByLabelText("Tip"), "database");

    expect(screen.getByLabelText(/Veritabanı adı/)).toBeInTheDocument();
    expect(screen.getByLabelText(/SSL modu/)).toBeInTheDocument();
  });

  it("file seçilince dosya seçici çıkar", async () => {
    const user = userEvent.setup();
    render(<FormHarness type="file" />);
    await user.selectOptions(screen.getByLabelText("Tip"), "file");

    expect(screen.queryByLabelText("Gizli Anahtar Değeri")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Dosya")).toBeInTheDocument();
    expect(screen.getByText(/En fazla 512\.0 KB/)).toBeInTheDocument();
  });

  it("kaynak işaretçisi alanı her tipte bulunur", () => {
    render(<FormHarness type="key" />);
    expect(screen.getByLabelText(/Nerede kullanılıyor/)).toBeInTheDocument();
  });
});

const baseSecret: Secret = {
  id: "s1",
  projectId: "p1",
  name: "Prod sunucu",
  provider: "Hetzner",
  type: "ssh",
  environment: "prod",
  keyName: "PROD_SSH",
  version: 1,
  valueMasked: "********",
  encryptionMode: "client",
  updatedAt: "2026-09-03T10:00:00Z",
  tags: [],
  notes: "",
  sourceRef: "secrets/tbr-project.md#deploy",
  updatedByName: "Bedirhan",
  lastCopiedAt: null,
};

const modalProps = {
  open: true,
  mode: "detail" as const,
  isViewer: false,
  canDelete: false,
  errorMessage: "",
  submitting: false,
  editForm: { ...emptyForm },
  onEditFormChange: vi.fn(),
  secretTypes: ["ssh", "file"],
  snippetFormat: "value" as const,
  onSnippetFormatChange: vi.fn(),
  isRevealing: false,
  copyingSecret: false,
  upgradingSecret: false,
  secretVersions: [],
  loadingVersions: false,
  onClose: vi.fn(),
  onModeChange: vi.fn(),
  onToggleReveal: vi.fn(),
  onCopy: vi.fn(),
  onCopyField: vi.fn(),
  onUpgrade: vi.fn(),
  onSubmitEdit: vi.fn(),
  onDelete: vi.fn(),
  onRestoreVersion: vi.fn(),
};

describe("SecretDetailModal — çok alanlı ve dosya kayıtları", () => {
  it("gizli değeri açmadan kullanım amacı, izin ve sunucu projelerini gösterir", () => {
    render(
      <SecretDetailModal {...modalProps}
        secret={{ ...baseSecret, context: {
          description: "Üretim uygulamalarının dağıtımı", permissions: ["read", "deploy"],
          resource: "example.com", serverName: "A sunucusu", host: "192.0.2.10",
          hostedProjects: [{ name: "Apollo", path: "/srv/apollo", url: "https://example.com" }],
        } }} revealedValue={null} showPlainValue={false}
      />,
    );
    expect(screen.getByText("Üretim uygulamalarının dağıtımı")).toBeVisible();
    expect(screen.getByText("deploy")).toBeVisible();
    expect(screen.getByText("192.0.2.10")).toBeVisible();
    expect(screen.getByText("Apollo")).toBeVisible();
    expect(screen.getByText("/srv/apollo")).toBeVisible();
  });

  it("değer açılmadan alan adlarını maskeli gösterir", () => {
    render(
      <SecretDetailModal
        {...modalProps}
        secret={baseSecret}
        revealedValue={null}
        showPlainValue={false}
      />,
    );
    expect(screen.getByText("Sunucu")).toBeInTheDocument();
    expect(screen.getByText("Parola")).toBeInTheDocument();
    expect(screen.queryByText("1.2.3.4")).not.toBeInTheDocument();
  });

  it("açılınca dolu alanları listeler ve alan başına kopyalatır", async () => {
    const user = userEvent.setup();
    const onCopyField = vi.fn();
    render(
      <SecretDetailModal
        {...modalProps}
        secret={baseSecret}
        onCopyField={onCopyField}
        revealedValue={encodeStructuredSecret("ssh", {
          host: "1.2.3.4",
          user: "root",
          password: "gizli",
        })}
        showPlainValue
      />,
    );

    expect(screen.getByText("1.2.3.4")).toBeInTheDocument();
    expect(screen.getByText("root")).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: /Kopyala/ })[2]);
    expect(onCopyField).toHaveBeenCalledWith("Parola", "gizli");
  });

  it("dosya sırrında Kopyala yerine İndir gösterir", () => {
    render(
      <SecretDetailModal
        {...modalProps}
        secret={{ ...baseSecret, type: "file", name: "Servis hesabı" }}
        revealedValue={encodeFileSecret({
          name: "sa.json",
          mime: "application/json",
          size: 2048,
          data: "e30=",
        })}
        showPlainValue
      />,
    );

    expect(screen.getByText("sa.json")).toBeInTheDocument();
    expect(screen.getByText(/2\.0 KB · application\/json/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /İndir/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Kopyala/ })).not.toBeInTheDocument();
  });

  it("kaydın nerede kullanıldığını detaylarda gösterir", async () => {
    const user = userEvent.setup();
    render(
      <SecretDetailModal
        {...modalProps}
        secret={baseSecret}
        revealedValue={null}
        showPlainValue={false}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Detaylar/ }));
    expect(screen.getByText("secrets/tbr-project.md#deploy")).toBeInTheDocument();
  });
});

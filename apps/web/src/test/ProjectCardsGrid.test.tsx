import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ProjectCardsGrid } from "@features/projects/components/ProjectCardsGrid";

vi.mock("@core/ui/LiveDashboard", () => ({
  LiveDashboard: () => <section aria-label="Canlı aktivite">Yörünge ve aktivite</section>,
}));

const projects = [
  { id: "keywise", name: "Keywise", description: "E-posta ve uygulama erişimleri", tags: [], keyCount: 4, prodAccess: true, environmentCounts: { prod: 3, dev: 0, local: 1 }, updatedAt: "2026-11-08T12:00:00Z" },
  { id: "shop", name: "Mağaza", description: "Ödeme servisleri", tags: ["ticaret"], keyCount: 1, prodAccess: false, environmentCounts: { prod: 0, dev: 1, local: 0 }, updatedAt: "2026-11-07T12:00:00Z" },
];

describe("ProjectCardsGrid", () => {
  it("canlı yörünge panelini proje kartlarının altında korur", async () => {
    render(<ProjectCardsGrid projects={projects} onSelect={vi.fn()} />);
    const activity = await screen.findByRole("region", { name: "Canlı aktivite" });
    const card = screen.getByRole("button", { name: "Keywise projesi" });
    expect(card.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("kartın kendisi klavyeyle açılır, ayrıca aç yazısı göstermez", async () => {
    const user = userEvent.setup();
    const select = vi.fn();
    render(<ProjectCardsGrid projects={projects} onSelect={select} />);
    const card = screen.getByRole("button", { name: "Keywise projesi" });
    card.focus();
    await user.keyboard("{Enter}");
    expect(select).toHaveBeenCalledWith("keywise");
    expect(screen.queryByText(/projeyi aç/i)).not.toBeInTheDocument();
    expect(screen.getByText("E-posta ve uygulama erişimleri")).toBeInTheDocument();
    expect(screen.getByText("Üretim 3")).toBeInTheDocument();
  });

  it("açıklama ve etikette arar, eşleşme yoksa aramayı temizler", async () => {
    const user = userEvent.setup();
    render(<ProjectCardsGrid projects={projects} onSelect={vi.fn()} />);
    const search = screen.getByRole("searchbox", { name: "Proje ara" });
    await user.type(search, "ödeme");
    expect(screen.queryByRole("button", { name: "Keywise projesi" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mağaza projesi" })).toBeInTheDocument();
    await user.clear(search);
    await user.type(search, "bulunamayan");
    expect(screen.getByText("Bir proje bulamadık")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Aramayı temizle" }));
    expect(screen.getAllByRole("button", { name: /projesi$/ })).toHaveLength(2);
  });

  it("liste görünümü ve ad sıralaması aynı projeleri açar", async () => {
    const user = userEvent.setup();
    render(<ProjectCardsGrid projects={[...projects].reverse()} onSelect={vi.fn()} />);
    await user.selectOptions(screen.getByLabelText("Proje sıralaması"), "name");
    await user.click(screen.getByRole("button", { name: "Liste görünümü" }));
    expect(screen.getByRole("button", { name: "Liste görünümü" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("button", { name: /projesi$/ }).map(el => el.getAttribute("aria-label"))).toEqual(["Keywise projesi", "Mağaza projesi"]);
  });
});

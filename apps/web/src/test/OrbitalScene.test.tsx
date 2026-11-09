import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OrbitalScene } from "@core/ui/OrbitalScene";

vi.mock("three", () => ({
  WebGLRenderer: class {
    constructor() { throw new Error("WebGL unavailable in this browser"); }
  },
}));

describe("OrbitalScene", () => {
  it("WebGL yokken sayfayı çökertmeden alternatif yörünge görselini gösterir", () => {
    render(<OrbitalScene ariaLabel="Canlı yörüngeler" />);
    expect(screen.getByRole("img", { name: "Canlı yörüngeler" })).toBeInTheDocument();
    expect(screen.getByTestId("orbital-fallback")).toBeInTheDocument();
    expect(document.querySelector("canvas")).not.toBeInTheDocument();
  });
});

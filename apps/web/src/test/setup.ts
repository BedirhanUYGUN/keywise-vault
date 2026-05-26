import "@testing-library/jest-dom/vitest";

// localStorage mock
const store: Record<string, string> = {};

const localStorageMock: Storage = {
  getItem: (key: string) => store[key] ?? null,
  setItem: (key: string, value: string) => {
    store[key] = value;
  },
  removeItem: (key: string) => {
    delete store[key];
  },
  clear: () => {
    Object.keys(store).forEach((k) => delete store[k]);
  },
  get length() {
    return Object.keys(store).length;
  },
  key: (index: number) => Object.keys(store)[index] ?? null,
};

Object.defineProperty(window, "localStorage", { value: localStorageMock });

// window.confirm mock
window.confirm = () => true;

// navigator.clipboard mock (configurable: true for userEvent compatibility)
Object.defineProperty(navigator, "clipboard", {
  value: {
    writeText: async () => {},
    readText: async () => "",
  },
  writable: true,
  configurable: true,
});

// window.matchMedia mock (jsdom doesn't ship one; used by prefers-reduced-motion)
if (typeof window.matchMedia !== "function") {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

// ResizeObserver mock (jsdom lacks it; OrbitalScene uses it for canvas sizing)
if (typeof window.ResizeObserver === "undefined") {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportClientError } from "@core/api/client";

type Props = {
  children: ReactNode;
};

type State = {
  hasError: boolean;
};

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    void reportClientError({
      message: error.message || "Render error",
      source: "render",
      path: window.location.pathname,
      componentStack: info.componentStack ?? "",
      metadata: {
        name: error.name,
      },
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[16rem] flex-col items-center justify-center gap-2 p-6 text-center">
          <h1 className="text-base font-semibold text-[var(--foreground)]">
            Beklenmeyen bir hata olustu.
          </h1>
          <p className="max-w-md text-sm text-[var(--muted-foreground)]">
            Sayfa yuklenirken bir sorun olustu. Islem tekrarlanabilir; sorun devam ederse hata kodu loglarda izlenebilir.
          </p>
        </div>
      );
    }

    return this.props.children;
  }
}

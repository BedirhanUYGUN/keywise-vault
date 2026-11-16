import { useEffect, useRef, useState } from "react";
import type { UnlockPromptState } from "./UnlockPromptModal";

export function useVaultUnlockPrompt() {
  const [prompt, setPrompt] = useState<UnlockPromptState | null>(null);
  const resolveRef = useRef<UnlockPromptState["resolve"] | null>(null);
  useEffect(() => () => resolveRef.current?.(null), []);

  function finish(value: string | null) {
    resolveRef.current?.(value);
    resolveRef.current = null;
    setPrompt(null);
  }

  function request() {
    return new Promise<string | null>(resolve => {
      resolveRef.current?.(null);
      resolveRef.current = resolve;
      setPrompt({ value: "", resolve });
    });
  }

  return {
    request,
    modal: {
      prompt,
      onChange: (value: string) => setPrompt(current => current && { ...current, value }),
      onCancel: () => finish(null),
      onSubmit: () => finish(prompt?.value ?? null),
    },
  };
}

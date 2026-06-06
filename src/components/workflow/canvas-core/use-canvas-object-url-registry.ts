import { useCallback, useEffect, useRef } from "react";

export function useCanvasObjectUrlRegistry() {
  const objectUrlsRef = useRef<Set<string>>(new Set());

  const trackObjectUrl = useCallback((url: string) => {
    if (url.startsWith("blob:")) {
      objectUrlsRef.current.add(url);
    }

    return url;
  }, []);

  useEffect(
    () => () => {
      objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      objectUrlsRef.current.clear();
    },
    []
  );

  return { trackObjectUrl };
}

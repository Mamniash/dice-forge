import { useCallback, useEffect, useRef, useState } from "react";

type Size = { width: number; height: number };
type Resize = (value: number) => Promise<void>;

/** Coalesce resize requests and never measure a responsive iframe against its own changing width. */
export function useHostSize(setWidth: Resize, setHeight: Resize) {
  const desired = useRef<Size>();
  const applied = useRef<Partial<Size>>({ width: window.innerWidth, height: window.innerHeight });
  const running = useRef(false);
  const mounted = useRef(true);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  return useCallback((width: number, height: number) => {
    desired.current = { width, height };
    if (running.current) return;
    running.current = true;
    void (async () => {
      try {
        while (mounted.current && desired.current) {
          const next = desired.current;
          if (applied.current.width === next.width && applied.current.height === next.height) break;
          const requests: Promise<void>[] = [];
          if (applied.current.width !== next.width) requests.push(setWidth(next.width).then(() => { applied.current.width = next.width; }));
          if (applied.current.height !== next.height) requests.push(setHeight(next.height).then(() => { applied.current.height = next.height; }));
          await Promise.all(requests);
        }
      } catch (error) { console.warn("Dice Forge resize", error); }
      finally { running.current = false; }
    })();
  }, [setWidth, setHeight]);
}

export function useFrameSize(): Size {
  const read = () => ({ width: window.innerWidth, height: window.innerHeight });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const update = () => setSize(previous => {
      const current = read();
      return previous.width === current.width && previous.height === current.height ? previous : current;
    });
    window.addEventListener("resize", update);
    update();
    return () => window.removeEventListener("resize", update);
  }, []);
  return size;
}

import { type ChangeEvent, useRef, useState } from "react";

interface PendingFile {
  id: number;
  name: string;
  bytes: Uint8Array;
}

/** Chosen files waiting to be imported one by one. */
export function useFileQueue() {
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const nextId = useRef(0);

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const files = [...(input.files ?? [])];
    // Lets the same file be chosen again.
    input.value = "";
    setProblem(null);
    try {
      const read = await Promise.all(
        files.map(async (file) => ({
          id: nextId.current++,
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      );
      setPending((queue) => [...queue, ...read]);
    } catch {
      setProblem("Nie udało się odczytać pliku.");
    }
  };

  const done = () => setPending((queue) => queue.slice(1));

  return { current: pending[0], problem, choose, done };
}

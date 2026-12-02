import { isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  enqueueJob,
  getJob,
  type JobKind,
  type JobRecord,
} from "../lib/jobs";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export interface GenerationJobApi {
  job: JobRecord | null;
  error: string | null;
  busy: boolean;
  run: (
    kind: JobKind,
    payload: Record<string, unknown>,
  ) => Promise<JobRecord | null>;
}

/**
 * Enqueues a Rust-side generation job and polls until it reaches a terminal
 * state. The job queue owns retries/caching; this hook only tracks UI state.
 */
export function useGenerationJob(): GenerationJobApi {
  const [job, setJob] = useState<JobRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const run = useCallback(
    async (kind: JobKind, payload: Record<string, unknown>) => {
      setError(null);
      if (!isTauri()) {
        setError("Tauri 데스크탑 앱에서만 생성할 수 있습니다.");
        return null;
      }
      try {
        const queued = await enqueueJob(kind, payload);
        if (mountedRef.current) setJob(queued);

        let current = queued;
        while (
          mountedRef.current &&
          (current.status === "queued" || current.status === "running")
        ) {
          await sleep(400);
          current = await getJob(queued.id);
          if (!mountedRef.current) return current;
          setJob(current);
        }

        if (current.status === "failed") {
          setError(current.error ?? "생성에 실패했습니다.");
        }
        return current;
      } catch (caught) {
        if (mountedRef.current) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
        return null;
      }
    },
    [],
  );

  const busy = job?.status === "queued" || job?.status === "running";
  return { job, error, busy, run };
}

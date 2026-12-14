import type {
  Method,
  Progress,
  Request,
  Results,
  WorkerMessage,
} from "./protocol";

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

export type ProgressListener = (progress: Progress) => void;

export class EngineClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private listeners = new Set<ProgressListener>();
  private baseUrl = new URL(import.meta.env.BASE_URL, window.location.href).href;

  constructor() {
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), {
      type: "module",
    });
    this.worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const msg = event.data;
      if (msg.type === "progress") {
        for (const listener of this.listeners) listener(msg.progress);
        return;
      }
      const entry = this.pending.get(msg.id);
      if (entry === undefined) return;
      this.pending.delete(msg.id);
      if (msg.type === "result") entry.resolve(msg.data);
      else entry.reject(new Error(msg.error));
    };
    this.worker.onerror = (event: ErrorEvent) => {
      const err = new Error(event.message || "Worker runtime error");
      for (const entry of this.pending.values()) entry.reject(err);
      this.pending.clear();
    };
  }

  subscribe(listener: ProgressListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  call<M extends Method>(
    request: Request & { method: M },
    transfer: Transferable[] = [],
  ): Promise<Results[M]> {
    const id = this.nextId++;
    return new Promise<Results[M]>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.worker.postMessage({ id, request }, transfer);
    });
  }

  boot(): Promise<null> {
    return this.call({ method: "boot", baseUrl: this.baseUrl });
  }

  dispose(): void {
    this.worker.terminate();
    this.pending.clear();
    this.listeners.clear();
  }
}

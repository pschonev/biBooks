import type {
  EngineStatus,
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
export type StatusListener = (status: EngineStatus) => void;

const STOPPED_MESSAGE = "The engine was stopped";

export class EngineClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private listeners = new Set<ProgressListener>();
  private statusListeners = new Set<StatusListener>();
  private baseUrl = new URL(import.meta.env.BASE_URL, window.location.href).href;

  constructor() {
    this.worker = this.spawn();
  }

  private spawn(): Worker {
    const worker = new Worker(new URL("./worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const msg = event.data;
      if (msg.type === "progress") {
        for (const listener of this.listeners) listener(msg.progress);
        return;
      }
      if (msg.type === "status") {
        for (const listener of this.statusListeners) listener(msg.status);
        return;
      }
      const entry = this.pending.get(msg.id);
      if (entry === undefined) return;
      this.pending.delete(msg.id);
      if (msg.type === "result") entry.resolve(msg.data);
      else entry.reject(new Error(msg.error));
    };
    worker.onerror = (event: ErrorEvent) => {
      this.rejectPending(new Error(event.message || "Worker runtime error"));
    };
    return worker;
  }

  private rejectPending(err: Error): void {
    const entries = [...this.pending.values()];
    this.pending.clear();
    for (const entry of entries) entry.reject(err);
  }

  subscribe(listener: ProgressListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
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

  restart(): Promise<null> {
    this.worker.terminate();
    this.rejectPending(new Error(STOPPED_MESSAGE));
    this.worker = this.spawn();
    return this.boot();
  }

  dispose(): void {
    this.worker.terminate();
    this.rejectPending(new Error(STOPPED_MESSAGE));
    this.listeners.clear();
    this.statusListeners.clear();
  }
}

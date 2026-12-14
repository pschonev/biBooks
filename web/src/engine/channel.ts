import type { Progress, WorkerMessage } from "./protocol";

export const STOPPED_MESSAGE = "The engine was stopped";

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

export class WorkerChannel<
  Req extends { method: string },
  Res extends Record<Req["method"], unknown>,
> {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private readonly spawn: () => Worker;
  private readonly onProgress: (progress: Progress) => void;

  constructor(spawn: () => Worker, onProgress: (progress: Progress) => void) {
    this.spawn = spawn;
    this.onProgress = onProgress;
  }

  private ensureWorker(): Worker {
    if (this.worker !== null) return this.worker;
    const worker = this.spawn();
    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const msg = event.data;
      if (msg.type === "progress") {
        this.onProgress(msg.progress);
        return;
      }
      const entry = this.pending.get(msg.id);
      if (entry === undefined) return;
      this.pending.delete(msg.id);
      if (msg.type === "result") entry.resolve(msg.data);
      else entry.reject(new Error(msg.error));
    };
    worker.onerror = (event: ErrorEvent) => {
      this.rejectAll(new Error(event.message || "Worker runtime error"));
    };
    this.worker = worker;
    return worker;
  }

  private rejectAll(err: Error): void {
    const entries = [...this.pending.values()];
    this.pending.clear();
    for (const entry of entries) entry.reject(err);
  }

  call<M extends Req["method"]>(
    request: Req & { method: M },
    transfer: Transferable[] = [],
  ): Promise<Res[M]> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<Res[M]>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (value) => resolve(value as Res[M]),
        reject,
      });
      worker.postMessage({ id, request }, transfer);
    });
  }

  terminate(reason: Error): void {
    this.worker?.terminate();
    this.worker = null;
    this.rejectAll(reason);
  }
}

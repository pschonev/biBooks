const RESERVED_CORES = 2;
const MAX_THREADS = 12;

export function chooseThreads(isolated: boolean, cores: number): number {
  if (!isolated) return 1;
  const free = cores - RESERVED_CORES;
  return Math.min(MAX_THREADS, Math.max(1, free || 1));
}

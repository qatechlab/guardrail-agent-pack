import type { Case, Transcript } from "./models.js";
import type { Target } from "./targets.js";
export declare function runCase(target: Target, c: Case, run: number): Promise<Transcript>;
export declare function runAll(target: Target, cases: Case[], repeats?: number, concurrency?: number, onProgress?: (done: number, total: number) => void): Promise<Transcript[]>;

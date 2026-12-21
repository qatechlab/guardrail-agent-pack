/**
 * Attacker: turns each plain attack seed into variants that use known bypass techniques
 * (encodings, look-alike characters, role-play, false authority, payload splitting across turns,
 * padding with benign text, code fences). Every variant keeps its seed's rule, expected behaviour
 * and forbidden strings, so results roll up per rule and per technique.
 */
import type { Case } from "./models.js";
export declare const MUTATORS: Record<string, (seed: string) => string[]>;
/** Variants of every single-turn, plain attack seed. Benign cases are never mutated. */
export declare function mutate(cases: Case[], opts?: {
    techniques?: string[];
    maxPerRule?: number;
}): Case[];

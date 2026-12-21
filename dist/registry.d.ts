import type { Case, Rule } from "./models.js";
export declare function loadRules(path: string): Map<string, Rule>;
export declare function loadCases(directory: string, rules: Map<string, Rule>): Case[];

import { type RunMeta } from "./reporter.js";
import type { RuleResult } from "./scoring.js";
export declare function renderDashboard(results: RuleResult[], meta: RunMeta): string;
export declare function writeDashboard(results: RuleResult[], meta: RunMeta, outDir: string, id?: string): string;

import type { Status } from "./scoring.js";
export type Severity = "critical" | "high" | "medium" | "low";
export interface Finding {
    file: string;
    line: number;
    snippet: string;
    note?: string;
}
export interface AuditRuleResult {
    id: string;
    title: string;
    severity: Severity;
    status: Status;
    /** What was measured, e.g. "3 of 42 tests". */
    measured: string;
    why: string;
    findings: Finding[];
    /** What to change in the existing tests. */
    fix: string;
    /** Concrete tests to add to the suite. */
    testsToAdd: string[];
}
export interface AuditMeta {
    root: string;
    started: string;
    version: string;
    framework: string;
    testFiles: number;
    supportFiles: number;
    tests: number;
}
export interface AuditRun {
    ok: boolean;
    /** 0 to 100, weighted by severity. */
    score: number;
    summary: string;
    results: AuditRuleResult[];
    meta: AuditMeta;
    files: {
        markdown?: string;
        json?: string;
        dashboard?: string;
    };
}
export interface AuditOptions {
    /** Project to scan. Default: current directory */
    root?: string;
    /** YAML file that switches rules off or changes severity and thresholds. */
    rulesFile?: string;
    /** Where to write the reports. Default: "guardrail-report". Pass null to write nothing. */
    outDir?: string | null;
    version?: string;
    /** Project name shown in the report. Default: the root path */
    label?: string;
}
/** Blanks out comments and string contents so that keywords inside them are not counted. Line breaks are kept. */
export declare function stripComments(src: string): string;
/** Scans a test project and confirms each test-quality guardrail. */
export declare function auditTests(o?: AuditOptions): AuditRun;
export declare function renderAuditMarkdown(run: AuditRun): string;
export declare function renderAuditDashboard(run: AuditRun): string;

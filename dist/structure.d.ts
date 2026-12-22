export interface CodeFile {
    path: string;
    text: string;
}
/** A function, method or custom command defined in the scanned project. */
export interface Def {
    file: CodeFile;
    name: string;
    /** Owning class; "cy" for a Cypress custom command. */
    cls?: string;
    params: string[];
    /** Body range in the masked file text. */
    start: number;
    end: number;
}
interface Call {
    receiver?: string;
    chained: boolean;
    name: string;
    index: number;
}
/** Blanks comments, strings, templates and regular expressions. Length and line breaks are kept, so indexes match the source. */
export declare function mask(src: string): string;
/**
 * The given files plus the test helpers they import from elsewhere in the project, directly or through another file.
 * The product's own source is left out: a runtime check in it is not a test assertion.
 */
export declare function withImports(files: CodeFile[], all: CodeFile[]): CodeFile[];
export declare class CodeIndex {
    private masked;
    private defs;
    private parents;
    private classes;
    private imports;
    private paths;
    constructor(files: CodeFile[]);
    code(f: CodeFile): string;
    body(d: Def): string;
    private scan;
    all(): Def[];
    /** Local names under which a file imports any of `names`. */
    aliases(file: CodeFile, names: Set<string>): string[];
    private method;
    /** Every call in a range of masked code. */
    calls(code: string): Call[];
    /**
     * The definitions a call can reach. An empty list means "not defined in this project"; more than one means the
     * scanner cannot tell which of them runs.
     */
    resolve(call: Call, file: CodeFile, scope: string, cls?: string): Def[];
}
/**
 * Tells whether a piece of code makes an assertion, itself or through the helpers it calls.
 * `direct` matches an assertion in the code; `named` matches a helper call that counts by name when the helper is not in the project.
 */
export declare function assertionFinder(index: CodeIndex, direct: RegExp, named: RegExp): (code: string, file: CodeFile) => {
    ok: boolean;
    hollow: string[];
};
export type LoopVerdict = "polling" | "unbounded" | "fixed";
/**
 * Judges the sleep at `at` in masked code by the loop around it.
 * "polling": the loop re-checks a state, stops early on it, and has a limit on attempts or time.
 * "unbounded": it re-checks a state but has no limit. "fixed": anything else.
 */
export declare function sleepInLoop(code: string, at: number, duration: string): LoopVerdict;
export interface Sleep {
    file: CodeFile;
    index: number;
    verdict: LoopVerdict;
}
/** Every sleep in the project. A helper that only sleeps for its argument is reported where it is called, not where it is defined. */
export declare function findSleeps(index: CodeIndex, files: CodeFile[]): Sleep[];
export {};

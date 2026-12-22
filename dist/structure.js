/**
 * Code structure for the test audit: which helper a call runs, and which loop a sleep sits in.
 *
 * This is a small scanner, not a compiler. It has no type information, so when it cannot tell which helper
 * a call reaches, it says so (undefined) and leaves the decision to the rule.
 */
import { posix } from "node:path";
const REGEX_BEFORE = /(?:^|[(,=:[!&|?{};+\n]|=>|\breturn|\btypeof|\bcase)\s*$/;
/** Blanks comments, strings, templates and regular expressions. Length and line breaks are kept, so indexes match the source. */
export function mask(src) {
    const out = src.split("");
    const blank = (from, to) => { for (let k = from; k < to && k < out.length; k++)
        if (out[k] !== "\n")
            out[k] = " "; };
    let i = 0;
    while (i < src.length) {
        const c = src[i], n = src[i + 1];
        let j = i + 1;
        if (c === "/" && n === "/") {
            while (j < src.length && src[j] !== "\n")
                j++;
            blank(i, j);
        }
        else if (c === "/" && n === "*") {
            j = src.indexOf("*/", i + 2);
            j = j < 0 ? src.length : j + 2;
            blank(i, j);
        }
        else if (c === '"' || c === "'" || c === "`") {
            while (j < src.length && src[j] !== c && (c === "`" || src[j] !== "\n"))
                j += src[j] === "\\" ? 2 : 1;
            blank(i + 1, j);
            j++;
        }
        else if (c === "/" && REGEX_BEFORE.test(out.slice(Math.max(0, i - 12), i).join(""))) {
            let set = false;
            while (j < src.length && src[j] !== "\n" && (set || src[j] !== "/")) {
                if (src[j] === "[")
                    set = true;
                else if (src[j] === "]")
                    set = false;
                j += src[j] === "\\" ? 2 : 1;
            }
            if (src[j] === "/") {
                blank(i, j + 1);
                j++;
            }
            else
                j = i + 1;
        }
        i = j;
    }
    return out.join("");
}
/** Index of the bracket that closes the one at `open` in masked code. -1 when unbalanced. */
function closing(code, open) {
    let depth = 0;
    for (let i = open; i < code.length; i++) {
        if ("([{".includes(code[i]))
            depth++;
        else if (")]}".includes(code[i]) && --depth === 0)
            return i;
    }
    return -1;
}
/** End of an expression that starts at `from`: the first `;`, `,` or line end outside brackets, or the bracket around it. */
function expressionEnd(code, from) {
    let depth = 0;
    for (let i = from; i < code.length; i++) {
        const c = code[i];
        if ("([{".includes(c))
            depth++;
        else if (")]}".includes(c)) {
            if (--depth < 0)
                return i;
        }
        else if (depth === 0 && (c === ";" || c === ","))
            return i;
        else if (depth === 0 && c === "\n" && code.slice(from, i).trim() && !/^\s*[.?:&|+]/.test(code.slice(i)))
            return i;
    }
    return code.length;
}
/** Splits masked code at a separator that is outside all brackets. */
function splitTop(code, sep) {
    const out = [];
    let depth = 0, from = 0;
    for (let i = 0; i < code.length; i++) {
        if ("([{".includes(code[i]))
            depth++;
        else if (")]}".includes(code[i]))
            depth--;
        else if (depth === 0 && code.startsWith(sep, i)) {
            out.push(code.slice(from, i));
            from = i + sep.length;
            i = from - 1;
        }
    }
    return [...out, code.slice(from)];
}
const RETURN_TYPE = /^\s*(?::(?:[^;{}=]|\{[^{}]*\}(?=\s*[>[|&]))+)?/;
const NOT_A_NAME = /^(?:if|for|while|switch|catch|function|return|constructor|with|await|super|new|typeof|do|else)$/;
/** Body that follows a parameter list closing at `close`: a block, or the expression of an arrow function. */
function bodyAfter(code, close, arrow) {
    let i = close + 1 + RETURN_TYPE.exec(code.slice(close + 1, close + 400))[0].length;
    while (/\s/.test(code[i] ?? ""))
        i++;
    if (arrow) {
        if (!code.startsWith("=>", i))
            return;
        i += 2;
        while (/\s/.test(code[i] ?? ""))
            i++;
    }
    if (code[i] === "{") {
        const end = closing(code, i);
        return end < 0 ? undefined : { start: i, end: end + 1 };
    }
    return arrow ? { start: i, end: expressionEnd(code, i) } : undefined;
}
const paramNames = (list) => splitTop(list, ",").map((p) => /^\s*(?:\.\.\.)?(\w+)/.exec(p)?.[1] ?? "").filter(Boolean);
const FUNCTION = /\bfunction\s*\*?\s*(\w+)\s*(?:<[^(]*>)?\s*\(/g;
/** `name = (…) =>`, `name: async (…) =>`, `name = async function (…)` */
const ASSIGNED = /(?<![\w$])(\w+)\s*(?::[^=;(){}\n]+)?\s*(?<![=!<>])[=:]\s*(?:async\s*)?(function\s*\w*\s*)?(?:<[^(]*>\s*)?(\(|\w+\s*=>)/g;
/** `name(…) {` in a class or an object */
const METHOD = /(?<=[{};,\n]\s{0,80})(?:(?:public|private|protected|static|override|async)\s+)*(\w+)\s*(?:<[^(]*>)?\s*\(/g;
const COMMAND = /\bCypress\.Commands\.(?:add|overwrite)\s*\(\s*(['"`])(\w+)\1\s*,/g;
/** Names that belong to the test tool or the language, so a call on an unknown object is not taken for a project helper. */
const BUILT_IN_METHOD = /^(?:click|dblclick|tap|fill|type|press|pressSequentially|check|uncheck|setChecked|selectOption|hover|focus|blur|clear|goto|reload|close|open|visit|get|find|first|last|nth|filter|locator|getBy\w+|isVisible|isHidden|isEnabled|isDisabled|isChecked|count|textContent|innerText|inputValue|waitFor\w*|wait|route|screenshot|evaluate|dragTo|scrollIntoViewIfNeeded|then|catch|finally|map|forEach|reduce|some|every|push|pop|join|split|trim|includes|replace|match|test|exec|log|set|has|delete|add|toString|submit|click\w*|setValue|addValue)$/;
const BUILT_IN_OBJECT = /^(?:page|context|browser|request|driver|console|Math|JSON|Promise|Object|Array|Date|Number|String|process|expect|test|it|describe|jest|vi|\$)$/;
const key = (name) => name.toLowerCase();
const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", ".mts", ".mjs", ".cts", ".cjs", "/index.ts", "/index.js"];
/** The file an import points at: a relative path, or an alias such as "@pages/login" matched on the end of the path. */
function importTarget(paths, file, from) {
    const bare = from.replace(/\.[cm]?jsx?$/, "");
    if (from.startsWith(".")) {
        for (const b of [from, bare])
            for (const ext of EXTENSIONS) {
                const f = paths.get(posix.join(posix.dirname(file.path), b) + ext);
                if (f)
                    return f;
            }
        return;
    }
    const tail = /^[@~#][^/]*\/(.+)/.exec(bare)?.[1];
    if (!tail)
        return;
    for (const end of [bare.slice(1), tail]) {
        const hits = [...paths.values()].filter((f) => EXTENSIONS.some((x) => x && `/${f.path}`.endsWith(`/${end}${x}`)));
        if (hits.length === 1)
            return hits[0];
    }
}
/** Signs that a file is test code: a test library, or calls on the page, the browser or cy. */
const TEST_CODE = /\bexpect\s*[.(]|\b(?:page|browser|cy)\.\w+\s*\(|\.should\s*\(/;
const TEST_IMPORT = /\b(?:from|require\()\s*['"](?:@playwright\/test|playwright|cypress|webdriverio|@wdio\/\w+|vitest|@jest\/globals|chai)['"]/;
/**
 * The given files plus the test helpers they import from elsewhere in the project, directly or through another file.
 * The product's own source is left out: a runtime check in it is not a test assertion.
 */
export function withImports(files, all) {
    const paths = new Map(all.map((f) => [f.path, f])), out = new Set(files);
    for (const f of out)
        for (const m of f.text.matchAll(/(?:\bfrom|\brequire\(|\bimport)\s*(['"])([@~#.][^'"\n]*)\1/g)) {
            const t = importTarget(paths, f, m[2]);
            if (t)
                out.add(t); // a Set visits what is added while it is walked
        }
    const given = new Set(files);
    return [...out].filter((f) => given.has(f) || TEST_CODE.test(mask(f.text)) || TEST_IMPORT.test(f.text));
}
export class CodeIndex {
    masked = new Map();
    defs = new Map();
    parents = new Map();
    classes = new Map();
    imports = new Map();
    paths;
    constructor(files) {
        this.paths = new Map(files.map((f) => [f.path, f]));
        for (const f of files) {
            this.masked.set(f, mask(f.text));
            this.scan(f);
        }
    }
    code(f) { return this.masked.get(f); }
    body(d) { return this.code(d.file).slice(d.start, d.end); }
    scan(file) {
        const code = this.code(file), text = file.text;
        const classes = [];
        for (const m of code.matchAll(/\bclass\s+(\w+)(?:\s*<[^{]*?>)?(?:\s+extends\s+([\w.]+))?[^{;]*\{/g)) {
            const start = m.index + m[0].length - 1, end = closing(code, start);
            if (end < 0)
                continue;
            classes.push({ name: m[1], start, end });
            this.classes.set(key(m[1]), m[1]);
            if (m[2])
                this.parents.set(m[1], m[2].split(".").pop());
        }
        const seen = new Set();
        const add = (name, open, params, range, cls) => {
            if (!range || NOT_A_NAME.test(name) || seen.has(range.start))
                return;
            seen.add(range.start);
            // Only a direct member belongs to the class, not a function declared inside one of its methods.
            const owner = classes.filter((c) => open > c.start && open < c.end).pop();
            const def = { file, name, cls: cls ?? (owner && depthBetween(code, owner.start, open) === 1 ? owner.name : undefined), params, ...range };
            this.defs.set(name, [...(this.defs.get(name) ?? []), def]);
        };
        for (const m of text.matchAll(COMMAND)) {
            if (code[m.index] !== "C")
                continue; // in a comment
            const call = code.indexOf("(", m.index), end = closing(code, call);
            if (end > 0)
                add(m[2], call, [], { start: m.index + m[0].length, end }, "cy");
        }
        const parenthesised = (name, open, arrow) => {
            const close = closing(code, open);
            if (close > 0)
                add(name, open, paramNames(code.slice(open + 1, close)), bodyAfter(code, close, arrow));
        };
        for (const m of code.matchAll(FUNCTION))
            parenthesised(m[1], m.index + m[0].length - 1, false);
        for (const m of code.matchAll(ASSIGNED)) {
            const last = m.index + m[0].length;
            if (m[3] === "(")
                parenthesised(m[1], last - 1, !m[2]);
            else
                add(m[1], last, paramNames(m[3]), bodyAfter(code, last - 3, true));
        }
        for (const m of code.matchAll(METHOD))
            parenthesised(m[1], m.index + m[0].length - 1, false);
        const imports = [];
        for (const m of text.matchAll(/\bimport\s+(?:type\s+)?([^'"`;]*?)\s+from\s*(['"])([^'"\n]+)\2|\b(?:const|let|var)\s+(\{[^}]*\}|\w+)\s*=\s*require\(\s*(['"])([^'"\n]+)\5\s*\)/g)) {
            if (!code.slice(m.index, m.index + 6).trim())
                continue; // in a comment
            const from = m[3] ?? m[6], what = m[1] ?? m[4];
            for (const part of (/\{([^}]*)\}/.exec(what)?.[1] ?? "").split(",")) {
                const p = /^\s*(?:type\s+)?(\w+)(?:\s*(?:\bas\b|:)\s*(\w+))?/.exec(part);
                if (p)
                    imports.push({ local: p[2] ?? p[1], name: p[1], from });
            }
            const ns = /\*\s+as\s+(\w+)/.exec(what)?.[1], whole = /^\s*(\w+)/.exec(what)?.[1];
            if (ns ?? whole)
                imports.push({ local: (ns ?? whole), name: "*", from });
        }
        this.imports.set(file, imports);
    }
    all() { return [...this.defs.values()].flat(); }
    /** Local names under which a file imports any of `names`. */
    aliases(file, names) {
        return (this.imports.get(file) ?? []).filter((i) => names.has(i.name)).map((i) => i.local);
    }
    method(cls, name, hops = 0) {
        const own = (this.defs.get(name) ?? []).filter((d) => d.cls === cls);
        if (own.length)
            return own;
        const parent = this.parents.get(cls);
        return parent && hops < 8 ? this.method(parent, name, hops + 1) : undefined;
    }
    /** Every call in a range of masked code. */
    calls(code) {
        const out = [];
        for (const m of code.matchAll(/(?:(?<![\w$])([\w$]+)\s*[?!]?\s*(\.)|(\.))?\s*(?<![\w$])(\w+)\s*(?:<[^()<>;]*>)?\s*\(/g)) {
            if (NOT_A_NAME.test(m[4]) || /(?:\bfunction|\bnew)\s*$/.test(code.slice(Math.max(0, m.index - 10), m.index + m[0].indexOf(m[4]))))
                continue;
            out.push({ receiver: m[1], chained: !!m[3], name: m[4], index: m.index });
        }
        return out;
    }
    /**
     * The definitions a call can reach. An empty list means "not defined in this project"; more than one means the
     * scanner cannot tell which of them runs.
     */
    resolve(call, file, scope, cls) {
        const named = this.defs.get(call.name) ?? [];
        if (!call.receiver && !call.chained) {
            const free = (defs) => defs.filter((d) => !d.cls);
            const local = free(named).filter((d) => d.file === file);
            if (local.length)
                return local;
            const imp = this.imports.get(file)?.find((i) => i.local === call.name);
            if (!imp)
                return free(named); // a fixture or a global helper
            const target = importTarget(this.paths, file, imp.from), original = free(imp.name === "*" ? named : this.defs.get(imp.name) ?? []);
            if (!target)
                return imp.from.startsWith(".") || /^(?:@\/|[#~])/.test(imp.from) ? original : []; // a path alias, or a package
            const direct = original.filter((d) => d.file === target);
            return direct.length ? direct : original; // re-exported through an index file
        }
        const command = named.filter((d) => d.cls === "cy");
        if (call.chained || call.receiver === "cy")
            return command;
        const receiver = call.receiver;
        if (receiver === "this" && cls)
            return this.method(cls, call.name) ?? [];
        const imp = this.imports.get(file)?.find((i) => i.local === receiver), from = imp && importTarget(this.paths, file, imp.from);
        if (from) {
            const d = named.filter((x) => x.file === from);
            if (d.length)
                return d;
        } // import * as ui, or an object of helpers
        const created = new RegExp(`(?<![\\w$])${receiver.replace(/\$/g, "\\$")}\\s*(?::\\s*(\\w+)\\s*)?(?:=\\s*new\\s+(\\w+)|[,;)=\\n])`, "g");
        for (const code of [scope, this.code(file)])
            for (const m of code.matchAll(created)) {
                const known = this.classes.get(key(m[2] ?? m[1] ?? ""));
                if (known)
                    return this.method(known, call.name) ?? [];
            }
        const byName = this.classes.get(key(receiver)); // a fixture named after its class: loginPage -> LoginPage
        if (byName)
            return this.method(byName, call.name) ?? [];
        if (BUILT_IN_OBJECT.test(receiver) || BUILT_IN_METHOD.test(call.name))
            return [];
        // Any other object: a page object's method, or an object declared in this file. Not a look-alike in an unrelated file.
        return named.filter((d) => d.cls !== "cy" && (d.cls || d.file === file));
    }
}
function depthBetween(code, from, to) {
    let depth = 0;
    for (let i = from; i < to; i++) {
        if (code[i] === "{")
            depth++;
        else if (code[i] === "}")
            depth--;
    }
    return depth;
}
/**
 * Tells whether a piece of code makes an assertion, itself or through the helpers it calls.
 * `direct` matches an assertion in the code; `named` matches a helper call that counts by name when the helper is not in the project.
 */
export function assertionFinder(index, direct, named) {
    const known = new Map();
    const inDef = (d, path) => {
        if (known.has(d))
            return known.get(d);
        if (path.has(d))
            return false;
        const code = index.body(d), before = path.size;
        path.add(d);
        // An assertion-named helper also counts when it throws on a mismatch, waits for a condition (which fails on a
        // timeout), or calls an assertion function it was given.
        const trusted = () => named.test(`${d.name}(`) && (/\bthrow\b/.test(code) || CONDITION_WAIT.test(code) || SOFT_ASSERT.test(code) ||
            index.calls(code).some((c) => !c.receiver && !c.chained && d.params.includes(c.name)));
        const found = direct.test(code) || trusted() || inCode(code, d.file, d.cls, path);
        path.delete(d);
        if (found || before === 0)
            known.set(d, found); // a "no" reached inside a cycle may be incomplete
        return found;
    };
    const inCode = (code, file, cls, path) => index.calls(code).some((call) => {
        const defs = index.resolve(call, file, code, cls);
        return defs.length ? defs.every((d) => inDef(d, path)) : named.test(`${call.name}(`);
    });
    return (source, file) => {
        const code = mask(source);
        if (direct.test(code) || inCode(code, file, undefined, new Set()))
            return { ok: true, hollow: [] };
        // Helpers named like a check that were opened and found empty: worth naming in the report.
        const hollow = index.calls(code).filter((c) => named.test(`${c.name}(`) && index.resolve(c, file, code).length).map((c) => c.name);
        return { ok: false, hollow: [...new Set(hollow)] };
    };
}
/** Waits that fail on a timeout when the condition never holds. A wait for a load state or a fixed time is not one. */
const CONDITION_WAIT = /\.waitFor(?:Selector|URL|Response|Request|Function|Event|Displayed|Exist|Enabled|Clickable)?\s*\(|\bwaitUntil\s*\(/;
const SOFT_ASSERT = /(?<![\w$])\w*(?:[aA]ssert|[eE]xpect)\w*\s*[.(]/;
const COMPARES = /(?<![=<>])[<>]=?(?![<>])|[=!]==?/;
const CLOCK = /\bDate\.now\s*\(|\bperformance\.now\s*\(|\bnew Date\b/;
function loopsOf(code) {
    const out = [], tails = new Set();
    const bodyRange = (from) => {
        let start = from;
        while (/\s/.test(code[start] ?? ""))
            start++;
        const end = code[start] === "{" ? closing(code, start) : code.indexOf(";", start);
        return { start, end: end < 0 ? code.length : end + 1 };
    };
    for (const m of code.matchAll(/(?<![\w$.])do\s*(?=\{)/g)) {
        const { start, end } = bodyRange(m.index + m[0].length), tail = /^\s*while\s*\(/.exec(code.slice(end, end + 60));
        if (!tail)
            continue;
        const open = end + tail[0].length - 1, close = closing(code, open);
        tails.add(open);
        if (close > 0)
            out.push({ kind: "while", cond: code.slice(open + 1, close), update: "", start, end });
    }
    for (const m of code.matchAll(/(?<![\w$.])(for|while)\s*(?:await\s*)?\(/g)) {
        const open = m.index + m[0].length - 1, close = closing(code, open);
        if (close < 0 || tails.has(open))
            continue;
        const head = code.slice(open + 1, close), range = bodyRange(close + 1), parts = splitTop(head, ";");
        if (m[1] === "while")
            out.push({ kind: "while", cond: head, update: "", ...range });
        else if (parts.length === 3)
            out.push({ kind: "for", cond: parts[1], update: parts[2], ...range });
        else
            out.push({ kind: "each", cond: "", update: "", variable: /^\s*(?:const|let|var)\s+(\w+)/.exec(head)?.[1], ...range });
    }
    return out;
}
/** Ranges of the function bodies in a piece of masked code. */
function functionsIn(code) {
    const out = [];
    for (const m of code.matchAll(/=>\s*\{|\bfunction\b[^({]*\(/g)) {
        let start = m.index + m[0].length - 1;
        if (code[start] === "(") {
            const close = closing(code, start);
            const b = close < 0 ? undefined : bodyAfter(code, close, false);
            if (!b)
                continue;
            start = b.start;
        }
        const end = closing(code, start);
        if (end > 0)
            out.push({ start, end });
    }
    return out;
}
/**
 * Judges the sleep at `at` in masked code by the loop around it.
 * "polling": the loop re-checks a state, stops early on it, and has a limit on attempts or time.
 * "unbounded": it re-checks a state but has no limit. "fixed": anything else.
 */
export function sleepInLoop(code, at, duration) {
    const functions = functionsIn(code);
    const loop = loopsOf(code).filter((l) => at >= l.start && at < l.end && !functions.some((f) => f.start > l.start && f.start < at && f.end > at))
        .sort((a, b) => b.start - a.start)[0];
    if (!loop)
        return "fixed";
    let body = code.slice(loop.start, loop.end);
    for (const f of functions)
        if (f.start > loop.start && f.end < loop.end)
            body = body.slice(0, f.start - loop.start) + " ".repeat(f.end + 1 - f.start) + body.slice(f.end + 1 - loop.start);
    const all = `${loop.cond};${loop.update};${body}`;
    /** True for a condition on a counter the loop steps, or on the clock. A condition that awaits something reads the page instead. */
    const isLimit = (cond) => {
        if (/\bawait\b/.test(cond))
            return false;
        if (/\w\s*--|--\s*\w/.test(cond))
            return true;
        if (!COMPARES.test(cond))
            return false;
        if (CLOCK.test(cond) || /\+\+/.test(cond))
            return true;
        return [...cond.matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*/g)].some(([v]) => {
            const n = v.replace(/\$/g, "\\$");
            return new RegExp(`(?<![\\w$.])${n}\\s*(?:\\+\\+|--|[+-]=)|(?:\\+\\+|--)${n}(?![\\w$])|(?<![\\w$.])${n}\\s*=\\s*${n}\\s*[+-]|(?<![\\w$.])${n}\\s*=(?!=)[^;\\n]*(?:Date\\.now|performance\\.now|new Date)`).test(all);
        });
    };
    let limit = false, state = false;
    if (loop.kind === "each") {
        // Going through a list is not polling, unless the list holds the delays to wait: for (const ms of [100, 200, 400])
        if (!loop.variable || !new RegExp(`(?<![\\w$.])${loop.variable}(?![\\w$])`).test(duration))
            return "fixed";
        limit = true;
    }
    for (const clause of splitTop(loop.cond, "&&")) {
        if (!clause.trim() || /^\s*(?:true|1)\s*$/.test(clause))
            continue;
        if (splitTop(clause, "||").every(isLimit))
            limit = true;
        else
            state = true;
    }
    const exits = (cond, statement) => {
        if (!/\b(?:break|return|throw)\b/.test(statement))
            return;
        for (const part of splitTop(cond, "||")) {
            if (splitTop(part, "&&").every(isLimit))
                limit = true;
            else if (/\b(?:break|return)\b/.test(statement))
                state = true;
        }
    };
    for (const m of body.matchAll(/(?<![\w$.])if\s*\(/g)) {
        const open = m.index + m[0].length - 1, close = closing(body, open);
        if (close < 0)
            continue;
        let s = close + 1;
        while (/\s/.test(body[s] ?? ""))
            s++;
        const e = body[s] === "{" ? closing(body, s) : body.indexOf(";", s);
        exits(body.slice(open + 1, close), body.slice(s, e < 0 ? body.length : e + 1));
    }
    // try { await expect(…); return; } catch { sleep }
    for (const m of body.matchAll(/\btry\s*\{/g)) {
        const open = m.index + m[0].length - 1, end = closing(body, open), block = body.slice(open, end < 0 ? undefined : end);
        if (/\bawait\b/.test(block) && /\b(?:break|return)\b/.test(block.replace(/\bif\s*\([^\n]*/g, "")))
            state = true;
    }
    return !state ? "fixed" : limit ? "polling" : "unbounded";
}
const SLEEP = /\.waitForTimeout\s*\(|\bcy\.wait\s*\(\s*\d|\bbrowser\.pause\s*\(|(?<!\bfunction\s+)\bsleep\s*\(\s*\d|\bnew Promise\s*\(\s*\(?\s*\w+\s*\)?\s*=>\s*setTimeout\b|\bThread\.sleep\s*\(/g;
/** Every sleep in the project. A helper that only sleeps for its argument is reported where it is called, not where it is defined. */
export function findSleeps(index, files) {
    const defs = index.all();
    const out = new Map();
    const add = (file, at, duration) => {
        const k = `${file.path}:${at}`;
        if (!out.has(k))
            out.set(k, { file, index: at, verdict: sleepInLoop(index.code(file), at, duration) });
    };
    const helpers = new Set();
    const argumentsAt = (code, open) => { const close = closing(code, open); return splitTop(code.slice(open + 1, close < 0 ? undefined : close), ","); };
    for (const f of files) {
        const code = index.code(f);
        for (const m of code.matchAll(SLEEP)) {
            const timer = m[0].startsWith("new Promise"), at = m.index;
            const open = timer ? code.indexOf("(", at + m[0].length) : at + m[0].indexOf("(");
            const duration = argumentsAt(code, open)[timer ? 1 : 0] ?? "";
            const owner = defs.find((d) => d.file === f && d.params.includes(duration.trim()) && isOnlySleep(code, d, at, timer ? code.indexOf("(", at) : open));
            if (owner)
                helpers.add(owner);
            else
                add(f, at, duration);
        }
    }
    if (helpers.size) {
        const names = new Set([...helpers].map((d) => d.name));
        for (const f of files) {
            const code = index.code(f), local = new Set([...names, ...index.aliases(f, names)]);
            for (const call of index.calls(code)) {
                if (!local.has(call.name))
                    continue;
                const open = code.indexOf("(", code.indexOf(call.name, call.index + (call.receiver ? call.receiver.length : 0)));
                if (defs.some((d) => d.file === f && d.name === call.name && d.start > open && /^[^;{}]*$/.test(code.slice(closing(code, open) + 1, d.start))))
                    continue; // the definition
                const cls = defs.find((d) => d.file === f && d.cls && call.index > d.start && call.index < d.end)?.cls;
                if (index.resolve(call, f, code, cls).some((d) => helpers.has(d)))
                    add(f, call.index, argumentsAt(code, open).join(","));
            }
        }
    }
    return [...out.values()].sort((a, b) => a.file.path.localeCompare(b.file.path) || a.index - b.index);
}
/** True when the sleep is all the function does. */
function isOnlySleep(code, d, at, open) {
    if (at < d.start || at >= d.end)
        return false;
    const close = closing(code, open);
    const receiver = /[\w$.]*$/.exec(code.slice(d.start, at))[0].length;
    return close > 0 && !/[^\s{}();]/.test((code.slice(d.start, at - receiver) + code.slice(close + 1, d.end)).replace(/\b(?:return|await)\b/g, ""));
}

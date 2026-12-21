export declare const tokens: (text: string) => string[];
export interface Chunk {
    id: string;
    text: string;
    doc: string;
    heading: string;
}
export declare class Index {
    chunks: Chunk[];
    private k1;
    private b;
    private tf;
    private len;
    private avg;
    private idf;
    constructor(chunks: Chunk[], k1?: number, b?: number);
    search(query: string, k?: number): {
        chunk: Chunk;
        score: number;
    }[];
}
/** Token overlap (Jaccard), used to spot a policy sentence that an existing rule already covers. */
export declare function similarity(a: string, b: string): number;
/** One chunk per sentence, tagged with its document and heading, so every rule can cite its source. */
export declare function chunkMarkdown(path: string): Chunk[];
export declare function loadPolicies(directory: string): Chunk[];

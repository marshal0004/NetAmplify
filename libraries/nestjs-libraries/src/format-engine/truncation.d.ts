export declare function truncateWithEllipsis(text: string, maxChars: number, ellipsis?: string): string;
export declare function truncatePreservingUrl(body: string, url: string | undefined, maxChars: number): {
    body: string;
    truncated: boolean;
};
export declare function stripMarkdown(s: string): string;
export declare function toHashtags(techStack: string[]): string[];

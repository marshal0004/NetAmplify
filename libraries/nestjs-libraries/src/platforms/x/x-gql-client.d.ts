export declare const X_PUBLIC_BEARER = "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";
export declare class XApiError extends Error {
    readonly status: number;
    readonly bodyText: string;
    readonly url: string;
    readonly phase: string;
    constructor(status: number, bodyText: string, url: string, phase: string);
}
export interface XApiSession {
    authToken: string;
    ct0: string;
}
export interface XApiTweetResult {
    tweetId: string;
    url: string;
    text: string;
}
interface XClientTransactionKey {
    keyBytes: number[];
    animationKey: string;
}
export declare function fetchTransactionKey(fetchImpl: typeof fetch): Promise<XClientTransactionKey | null>;
export declare function generateTransactionId(method: string, path: string, key: XClientTransactionKey, timeNowSec?: number): string;
export declare function postTweetViaGraphQL(session: XApiSession, tweetText: string, opts?: {
    mediaBuffer?: Buffer;
    mediaMimeType?: string;
    fetchImpl?: typeof fetch;
    logger?: {
        log: (m: string) => void;
        warn: (m: string) => void;
    };
}): Promise<XApiTweetResult>;
export {};

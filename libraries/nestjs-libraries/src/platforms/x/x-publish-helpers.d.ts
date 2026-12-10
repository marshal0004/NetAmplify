export declare const MAX_TWEET_LENGTH = 280;
export declare function headfulUserAgent(binaryVersion: string): string;
export declare const CREATE_TWEET_RE: RegExp;
export declare const DEDUPE_SUFFIX = "\n\u200B";
export declare function buildTweetText(body: string, url?: string, hashtags?: string[]): {
    text: string;
    length: number;
};
export declare function appendDedupeSuffix(text: string, attempt: number, maxLen?: number): string;
export declare function resolveMediaExtension(url: string, contentType: string | null | undefined, isVideo: boolean): string;
export interface CreateTweetClassification {
    accepted: boolean;
    restId?: string;
    screenName?: string;
    error?: string;
}
export declare function classifyCreateTweetResponse(status: number, body: string | null): CreateTweetClassification;
export interface ComposeDiagnostics {
    url: string;
    editorChars: number;
    attachmentCount: number;
    alerts: string[];
    hasToast?: boolean;
    bodyTail?: string;
}
export type SubmitState = 'submitted' | 'rejected-duplicate' | 'pending';
export declare function classifySubmitState(diag: ComposeDiagnostics): SubmitState;
export declare const MEDIA_UPLOAD_RE: RegExp;
export interface MediaUploadEvent {
    ts: number;
    kind: 'request' | 'response';
    method?: string;
    url: string;
    status?: number;
    body?: string;
}
export type MediaUploadState = {
    state: 'not-started';
} | {
    state: 'in-flight';
    requests: number;
} | {
    state: 'failed';
    reason: string;
    requests: number;
    responses: number;
} | {
    state: 'done';
    mediaId?: string;
    requests: number;
};
export declare function classifyMediaUpload(events: MediaUploadEvent[]): MediaUploadState;
export declare const UPLOAD_WINDOW_MIN_MS = 20000;
export declare const UPLOAD_WINDOW_MAX_MS = 120000;
export declare const UPLOAD_WINDOW_BYTES_PER_SEC = 25000;
export declare function sizeAwareUploadWindowMs(bytes: number): number;
export declare function summarizeMediaPipeline(events: MediaUploadEvent[], maxEvents?: number): string;

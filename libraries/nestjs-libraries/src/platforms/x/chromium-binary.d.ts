export interface ChromiumLogger {
    log?: (message: string) => void;
    warn?: (message: string) => void;
    error?: (message: string) => void;
}
export declare function findChromiumBinary(): string | undefined;
export declare function ensureChromiumAvailable(logger?: ChromiumLogger): string | undefined;

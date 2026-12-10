export interface PlaywrightPublishRequest {
    cookies: Record<string, string>;
    formatted: {
        title: string;
        body: string;
        url?: string;
        hashtags?: string[];
        options?: Record<string, unknown>;
    };
}
export interface PlaywrightPublishResult {
    id: string;
    url: string;
    success: boolean;
    error?: string;
}
export declare class PlaywrightPublishService {
    private readonly _logger;
    publishToX(req: PlaywrightPublishRequest): Promise<PlaywrightPublishResult>;
}

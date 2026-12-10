export interface TwitterCaptureResult {
    authToken: string;
    ct0: string;
    username: string;
}
export declare class TwitterCaptureService {
    private readonly _logger;
    captureSession(): Promise<TwitterCaptureResult>;
    private _verifySessionAlive;
    private _pollCookies;
    private _pageShowsSignedIn;
    private _logDiagnosticState;
    private _logFinalState;
}

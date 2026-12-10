export declare const UPLOADS_DIR: string;
export declare function isVideoMedia(url: string): boolean;
export declare function resolveLocalUploadPath(url: string): string | null;
export declare function readLocalUploadFile(url: string): Buffer | null;
export declare function resolvePublicMediaUrl(url: string): string | null;
export declare function ensurePublicMediaUrl(url: string): Promise<string>;

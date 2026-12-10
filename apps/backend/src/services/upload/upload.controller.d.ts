import type { Request } from 'express';
import { type IStorageProvider } from "../../../../../libraries/nestjs-libraries/src/upload/storage.interface";
export declare const ALLOWED_EXTENSIONS: string[];
export declare const MAX_FILE_SIZE: number;
export declare function uploadStorageDestination(_req: Request, _file: Express.Multer.File, cb: (error: Error | null, destination: string) => void): void;
export declare function uploadStorageFilename(req: Request, file: Express.Multer.File, cb: (error: Error | null, filename: string) => void): void;
export declare const uploadStorage: import("multer").StorageEngine;
export declare function uploadFileFilter(_req: Request, file: Express.Multer.File, cb: (error: Error | null, acceptFile: boolean) => void): void;
export declare const uploadLimits: {
    fileSize: number;
};
export interface UploadResponse {
    url: string;
    filename: string;
    size: number;
    mimeType: string;
}
export declare class UploadController {
    private readonly storage;
    constructor(storage: IStorageProvider);
    upload(file: Express.Multer.File | undefined, req: Request): Promise<UploadResponse>;
}

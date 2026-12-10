import type { Request } from 'express';
import { type IStorageProvider, type MediaListItem } from "../../../../../libraries/nestjs-libraries/src/upload/storage.interface";
export type MediaItem = MediaListItem;
export declare class MediaController {
    private readonly storage;
    constructor(storage: IStorageProvider);
    list(req: Request): Promise<MediaItem[]>;
    delete(filename: string, req: Request): Promise<void>;
}

import { IStorageProvider, StoredFile, MediaListItem } from './storage.interface';
export declare class S3StorageProvider implements IStorageProvider {
    private readonly logger;
    private readonly client;
    private readonly bucket;
    private readonly publicUrl;
    constructor();
    isCloud(): boolean;
    uploadFile(file: Express.Multer.File, userId: string): Promise<StoredFile>;
    uploadBuffer(data: Buffer, mimeType: string, ext: string): Promise<StoredFile>;
    listUserMedia(userId: string): Promise<MediaListItem[]>;
    deleteUserFile(userId: string, filename: string): Promise<void>;
}

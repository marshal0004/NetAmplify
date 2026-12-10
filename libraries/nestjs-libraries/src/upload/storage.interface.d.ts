export interface StoredFile {
    url: string;
    filename: string;
    size: number;
    mimeType: string;
}
export interface MediaListItem {
    filename: string;
    url: string;
    mimeType: string;
    size: number;
    isVideo: boolean;
    uploadedAt: string;
}
export interface IStorageProvider {
    uploadFile(file: Express.Multer.File, userId: string): Promise<StoredFile>;
    listUserMedia(userId: string): Promise<MediaListItem[]>;
    deleteUserFile(userId: string, filename: string): Promise<void>;
    isCloud(): boolean;
    uploadBuffer(data: Buffer, mimeType: string, ext: string): Promise<StoredFile>;
}
export declare const STORAGE_PROVIDER: unique symbol;

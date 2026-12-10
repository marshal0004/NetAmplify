import { IStorageProvider, StoredFile, MediaListItem } from './storage.interface';
export declare class LocalStorageProvider implements IStorageProvider {
    isCloud(): boolean;
    uploadFile(file: Express.Multer.File, _userId: string): Promise<StoredFile>;
    uploadBuffer(data: Buffer, mimeType: string, ext: string): Promise<StoredFile>;
    listUserMedia(userId: string): Promise<MediaListItem[]>;
    deleteUserFile(userId: string, filename: string): Promise<void>;
}

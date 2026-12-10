export declare class VaultKeyMissingError extends Error {
    constructor(details: string);
}
export declare class VaultTamperError extends Error {
    constructor(reason: string);
}
export declare class TokenVault {
    private readonly key;
    constructor();
    static withKey(key: Buffer): TokenVault;
    encrypt(plaintext: unknown): string;
    decrypt(ciphertext: string): unknown;
    roundTrip(value: unknown): boolean;
}

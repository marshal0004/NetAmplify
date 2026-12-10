export declare function generateState(length?: number): string;
export declare function generatePkcePair(): {
    code_verifier: string;
    code_challenge: string;
    code_challenge_method: 'S256';
};
export declare function verifyState(returnedState: string, storedState: string): boolean;

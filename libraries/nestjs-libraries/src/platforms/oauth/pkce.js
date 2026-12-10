"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateState = generateState;
exports.generatePkcePair = generatePkcePair;
exports.verifyState = verifyState;
const crypto_1 = require("crypto");
function generateState(length = 16) {
    return (0, crypto_1.randomBytes)(length).toString('base64url');
}
function generatePkcePair() {
    const code_verifier = (0, crypto_1.randomBytes)(32).toString('base64url');
    const code_challenge = (0, crypto_1.createHash)('sha256')
        .update(code_verifier)
        .digest('base64url');
    return {
        code_verifier,
        code_challenge,
        code_challenge_method: 'S256',
    };
}
function verifyState(returnedState, storedState) {
    if (returnedState.length !== storedState.length)
        return false;
    let diff = 0;
    for (let i = 0; i < returnedState.length; i++) {
        diff |= returnedState.charCodeAt(i) ^ storedState.charCodeAt(i);
    }
    return diff === 0;
}
//# sourceMappingURL=pkce.js.map
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.makeId = makeId;
exports.makeSecret = makeSecret;
exports.sha256 = sha256;
exports.safeEqual = safeEqual;
const crypto_1 = require("crypto");
function makeId(length = 12) {
    const bytes = Math.ceil((length * 3) / 4);
    return (0, crypto_1.randomBytes)(bytes).toString('base64url').slice(0, length);
}
function makeSecret(length = 43) {
    const bytes = Math.ceil((length * 3) / 4);
    return (0, crypto_1.randomBytes)(bytes).toString('base64url').slice(0, length);
}
function sha256(input) {
    return (0, crypto_1.createHash)('sha256').update(input).digest('base64url');
}
function safeEqual(a, b) {
    if (a.length !== b.length)
        return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
        diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
}
//# sourceMappingURL=make.is.js.map
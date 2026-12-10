"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UPLOAD_WINDOW_BYTES_PER_SEC = exports.UPLOAD_WINDOW_MAX_MS = exports.UPLOAD_WINDOW_MIN_MS = exports.MEDIA_UPLOAD_RE = exports.DEDUPE_SUFFIX = exports.CREATE_TWEET_RE = exports.MAX_TWEET_LENGTH = void 0;
exports.headfulUserAgent = headfulUserAgent;
exports.buildTweetText = buildTweetText;
exports.appendDedupeSuffix = appendDedupeSuffix;
exports.resolveMediaExtension = resolveMediaExtension;
exports.classifyCreateTweetResponse = classifyCreateTweetResponse;
exports.classifySubmitState = classifySubmitState;
exports.classifyMediaUpload = classifyMediaUpload;
exports.sizeAwareUploadWindowMs = sizeAwareUploadWindowMs;
exports.summarizeMediaPipeline = summarizeMediaPipeline;
exports.MAX_TWEET_LENGTH = 280;
function headfulUserAgent(binaryVersion) {
    if (typeof binaryVersion !== 'string' || binaryVersion.length === 0) {
        throw new TypeError(`headfulUserAgent: binaryVersion must be a non-empty string (got ${String(binaryVersion)}). ` +
            'Pass browser.version() from the launched Chromium.');
    }
    return ('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 ' +
        `(KHTML, like Gecko) Chrome/${binaryVersion} Safari/537.36`);
}
exports.CREATE_TWEET_RE = /\/(?:CreateTweet|CreateNote|CreatePost)(?:\?|$)/;
exports.DEDUPE_SUFFIX = '\n\u200b';
const DEDUPE_SUFFIX_RESERVE = 2;
function buildTweetText(body, url, hashtags) {
    if (typeof body !== 'string') {
        throw new TypeError('buildTweetText: body must be a string');
    }
    const tagsLine = Array.isArray(hashtags) && hashtags.length > 0
        ? `\n${hashtags.map((t) => `#${t}`).join(' ')}`
        : '';
    const urlLine = url ? `\n${url}` : '';
    const text = `${body}${urlLine}${tagsLine}`.trim();
    return { text, length: text.length };
}
function appendDedupeSuffix(text, attempt, maxLen = exports.MAX_TWEET_LENGTH) {
    if (typeof text !== 'string') {
        throw new TypeError('appendDedupeSuffix: text must be a string');
    }
    if (!Number.isInteger(attempt) || attempt < 0) {
        throw new TypeError('appendDedupeSuffix: attempt must be a non-negative integer');
    }
    if (!Number.isInteger(maxLen) || maxLen < DEDUPE_SUFFIX_RESERVE) {
        throw new TypeError('appendDedupeSuffix: maxLen must be >= DEDUPE_SUFFIX_RESERVE');
    }
    if (attempt === 0) {
        return text;
    }
    if (text.endsWith(exports.DEDUPE_SUFFIX)) {
        return text;
    }
    const budget = maxLen - DEDUPE_SUFFIX_RESERVE;
    let trimmed = text;
    if (trimmed.length > budget) {
        const tokens = trimmed.split(/(\s+)/);
        trimmed = '';
        for (const tok of tokens) {
            if ((trimmed + tok).length <= budget) {
                trimmed += tok;
            }
            else {
                break;
            }
        }
        trimmed = trimmed.trimEnd();
        if (trimmed.length > budget) {
            trimmed = trimmed.slice(0, budget);
        }
        if (trimmed.length === 0) {
            trimmed = text.slice(0, budget);
        }
    }
    return `${trimmed}${exports.DEDUPE_SUFFIX}`;
}
function resolveMediaExtension(url, contentType, isVideo) {
    var _a;
    if (typeof url !== 'string') {
        throw new TypeError('resolveMediaExtension: url must be a string');
    }
    if (isVideo) {
        return 'mp4';
    }
    const ct = (contentType || '').toLowerCase();
    if (ct.includes('png'))
        return 'png';
    if (ct.includes('gif'))
        return 'gif';
    if (ct.includes('webp'))
        return 'webp';
    const fromUrl = (_a = url.match(/\.(png|gif|webp)$/i)) === null || _a === void 0 ? void 0 : _a[1];
    if (fromUrl)
        return fromUrl.toLowerCase();
    return 'jpg';
}
function classifyCreateTweetResponse(status, body) {
    var _a, _b;
    if (!Number.isInteger(status)) {
        throw new TypeError('classifyCreateTweetResponse: status must be an integer');
    }
    if (status !== 200) {
        let err;
        if (body) {
            err = extractErrorMessage(body);
        }
        return {
            accepted: false,
            error: err
                ? `X CreateTweet rejected (HTTP ${status}): ${err}`
                : `X CreateTweet rejected (HTTP ${status})`,
        };
    }
    if (!body) {
        return {
            accepted: false,
            error: 'X CreateTweet returned HTTP 200 with an empty body — tweet not created',
        };
    }
    let parsed;
    try {
        parsed = JSON.parse(body);
    }
    catch (_c) {
        return {
            accepted: false,
            error: 'X CreateTweet returned HTTP 200 with a non-JSON body — tweet not created',
        };
    }
    const errors = extractErrorsArray(parsed);
    if (errors && errors.length > 0) {
        const first = errors[0];
        const msg = (first && (first.message || first.code)) || 'unknown error';
        return {
            accepted: false,
            error: `X CreateTweet returned HTTP 200 but rejected the tweet: ${msg}`,
        };
    }
    const restId = (_a = body.match(/"rest_id":"(\d{10,})"/)) === null || _a === void 0 ? void 0 : _a[1];
    const screenName = (_b = body.match(/"screen_name":"([^"]+)"/)) === null || _b === void 0 ? void 0 : _b[1];
    if (!restId) {
        return {
            accepted: false,
            error: 'X CreateTweet returned HTTP 200 with no rest_id — tweet not created',
        };
    }
    return { accepted: true, restId, screenName };
}
function classifySubmitState(diag) {
    if (!diag || typeof diag !== 'object')
        return 'pending';
    const url = typeof diag.url === 'string' ? diag.url : '';
    const dupToast = (Array.isArray(diag.alerts) && diag.alerts.some((a) => /already said that/i.test(a || ''))) ||
        /already said that/i.test(diag.bodyTail || '');
    if (dupToast)
        return 'rejected-duplicate';
    if (diag.hasToast)
        return 'submitted';
    if (/\/status\/\d+/.test(url) && !url.includes('/compose/post')) {
        return 'submitted';
    }
    if (!url.includes('/compose/post') && !url.includes('/flow/login')) {
        return 'submitted';
    }
    return 'pending';
}
exports.MEDIA_UPLOAD_RE = /(^https?:\/\/(?:upload\.x\.com|upload\.twitter\.com)\b)|\/i\/media\/upload|\/media\/upload/i;
function classifyMediaUpload(events) {
    if (!Array.isArray(events) || events.length === 0) {
        return { state: 'not-started' };
    }
    const requests = events.filter((e) => e && e.kind === 'request');
    const responses = events.filter((e) => e && e.kind === 'response');
    for (const r of responses) {
        const doneMediaId = uploadResponseCompleted(r);
        if (doneMediaId !== null) {
            return { state: 'done', mediaId: doneMediaId || undefined, requests: requests.length };
        }
    }
    for (const r of responses) {
        if (typeof r.status === 'number' && r.status >= 400) {
            return {
                state: 'failed',
                reason: `HTTP ${r.status} on ${r.method || 'GET'} ${stripUrlQuery(r.url)}`,
                requests: requests.length,
                responses: responses.length,
            };
        }
    }
    for (const r of responses) {
        const processingFailure = uploadProcessingFailed(r);
        if (processingFailure) {
            return {
                state: 'failed',
                reason: processingFailure,
                requests: requests.length,
                responses: responses.length,
            };
        }
    }
    if (requests.length > 0) {
        return { state: 'in-flight', requests: requests.length };
    }
    return { state: 'not-started' };
}
exports.UPLOAD_WINDOW_MIN_MS = 20000;
exports.UPLOAD_WINDOW_MAX_MS = 120000;
exports.UPLOAD_WINDOW_BYTES_PER_SEC = 25000;
function sizeAwareUploadWindowMs(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) {
        return exports.UPLOAD_WINDOW_MIN_MS;
    }
    const extraSeconds = Math.max(0, Math.ceil(bytes / exports.UPLOAD_WINDOW_BYTES_PER_SEC) - 1);
    const windowMs = exports.UPLOAD_WINDOW_MIN_MS + extraSeconds * 1000;
    return Math.min(exports.UPLOAD_WINDOW_MAX_MS, Math.max(exports.UPLOAD_WINDOW_MIN_MS, windowMs));
}
function summarizeMediaPipeline(events, maxEvents = 8) {
    if (!Array.isArray(events) || events.length === 0) {
        return 'no media upload traffic observed (0 events)';
    }
    const lines = events.slice(0, maxEvents).map((e) => {
        var _a;
        const at = `[+${typeof e.ts === 'number' ? e.ts : 0}ms]`;
        const who = `${e.method || 'GET'} ${stripUrlQuery(e.url)}`;
        if (e.kind === 'request')
            return `${at} → ${who}`;
        const bodyNote = e.body ? compressBody(e.body) : '(no body)';
        return `${at} ← ${who} ${(_a = e.status) !== null && _a !== void 0 ? _a : '?'} ${bodyNote}`;
    });
    const extra = events.length > maxEvents ? ` (+${events.length - maxEvents} more)` : '';
    return `${events.length} events: ${lines.join(' | ')}${extra}`;
}
function stripUrlQuery(url) {
    try {
        return url.split(/[?#]/)[0];
    }
    catch (_a) {
        return String(url);
    }
}
function uploadResponseCompleted(r) {
    var _a, _b;
    if (r.kind !== 'response' || !r.body)
        return null;
    let parsed;
    try {
        parsed = JSON.parse(r.body);
    }
    catch (_c) {
        return null;
    }
    const mediaId = (_b = (_a = parsed === null || parsed === void 0 ? void 0 : parsed.media_id_string) !== null && _a !== void 0 ? _a : parsed === null || parsed === void 0 ? void 0 : parsed.media_id) !== null && _b !== void 0 ? _b : null;
    if (!mediaId)
        return null;
    const processingInfo = parsed === null || parsed === void 0 ? void 0 : parsed.processing_info;
    if (processingInfo && processingInfo.state === 'failed')
        return null;
    if (processingInfo && processingInfo.state !== 'succeeded')
        return null;
    return String(mediaId);
}
function uploadProcessingFailed(r) {
    var _a;
    if (r.kind !== 'response' || !r.body)
        return null;
    let parsed;
    try {
        parsed = JSON.parse(r.body);
    }
    catch (_b) {
        return null;
    }
    const processingInfo = parsed === null || parsed === void 0 ? void 0 : parsed.processing_info;
    if (processingInfo && processingInfo.state === 'failed') {
        const errName = ((_a = processingInfo.error) === null || _a === void 0 ? void 0 : _a.name) || 'processing failed';
        return `X media processing_info.state=failed (${errName}) on ${stripUrlQuery(r.url)}`;
    }
    return null;
}
function compressBody(body) {
    const compact = String(body).replace(/\s+/g, ' ').trim();
    return compact.length > 200 ? compact.slice(0, 197) + '...' : compact || '(empty)';
}
function extractErrorsArray(parsed) {
    if (!parsed || typeof parsed !== 'object')
        return null;
    const rec = parsed;
    if (Array.isArray(rec.errors)) {
        return rec.errors;
    }
    const data = rec.data;
    if (data && typeof data === 'object') {
        const dataRec = data;
        if (Array.isArray(dataRec.errors)) {
            return dataRec.errors;
        }
        const tweetResults = dataRec.tweet_results;
        if (tweetResults && typeof tweetResults === 'object') {
            const trRec = tweetResults;
            const result = trRec.result;
            if (result && typeof result === 'object') {
                const rRec = result;
                if (Array.isArray(rRec.errors)) {
                    return rRec.errors;
                }
            }
        }
    }
    return null;
}
function extractErrorMessage(body) {
    try {
        const parsed = JSON.parse(body);
        const errs = extractErrorsArray(parsed);
        if (errs && errs.length > 0) {
            const first = errs[0];
            if (first && (first.message || first.code !== undefined)) {
                return String(first.message || first.code);
            }
        }
    }
    catch (_a) {
        const snippet = body.slice(0, 120).replace(/\s+/g, ' ').trim();
        return snippet ? `body: ${snippet}` : undefined;
    }
    return undefined;
}
//# sourceMappingURL=x-publish-helpers.js.map
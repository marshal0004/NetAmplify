"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.XApiError = exports.X_PUBLIC_BEARER = void 0;
exports.fetchTransactionKey = fetchTransactionKey;
exports.generateTransactionId = generateTransactionId;
exports.postTweetViaGraphQL = postTweetViaGraphQL;
const tslib_1 = require("tslib");
const crypto = tslib_1.__importStar(require("crypto"));
exports.X_PUBLIC_BEARER = 'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
const CREATE_TWEET_QUERY_ID = 'SiM_cAu83R0wnrpmKQQSEw';
const CREATE_TWEET_FEATURES = {
    creator_subscriptions_tweet_preview_api_enabled: true,
    c9s_tweet_anatomy_moderator_badge_enabled: true,
    tweetypie_unmention_optimization_enabled: true,
    responsive_web_edit_tweet_api_enabled: true,
    graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
    view_counts_everywhere_api_enabled: true,
    longform_notetweets_consumption_enabled: true,
    responsive_web_twitter_article_tweet_consumption_enabled: true,
    tweet_awards_web_tipping_enabled: false,
    longform_notetweets_rich_text_read_enabled: true,
    longform_notetweets_inline_media_enabled: true,
    rweb_video_timestamps_enabled: true,
    responsive_web_graphql_exclude_directive_enabled: true,
    verified_phone_label_enabled: false,
    freedom_of_speech_not_reach_fetch_enabled: true,
    standardized_nudges_misinfo: true,
    tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
    responsive_web_media_download_video_enabled: false,
    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
    responsive_web_graphql_timeline_navigation_enabled: true,
    responsive_web_enhance_cards_enabled: false,
};
const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.7499.4 Safari/537.36';
class XApiError extends Error {
    constructor(status, bodyText, url, phase) {
        super(`X API ${phase} failed: HTTP ${status} from ${url} — verbatim body: ${bodyText.slice(0, 300) || '(empty)'}`);
        this.status = status;
        this.bodyText = bodyText;
        this.url = url;
        this.phase = phase;
        this.name = 'XApiError';
    }
}
exports.XApiError = XApiError;
const TRANSACTION_KEYWORD = 'obfiowerehiring';
const TRANSACTION_EPOCH = 1682924400;
async function fetchTransactionKey(fetchImpl) {
    const home = await fetchImpl('https://x.com/', {
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
    });
    if (!home.ok)
        return null;
    const html = await home.text();
    const keyMatch = html.match(/<meta[^>]*name=["']twitter-site-verification["'][^>]*content=["']([^"']+)["']/);
    if (!keyMatch)
        return null;
    const keyBytes = Array.from(Buffer.from(keyMatch[1], 'base64'));
    if (keyBytes.length < 16)
        return null;
    const frames = [];
    const frameRegex = /<path[^>]*\sid=["']loading-x-anim-\d+["'][^>]*\sd=["']([^"']+)["']/g;
    let m;
    while ((m = frameRegex.exec(html))) {
        const d = m[1];
        const pathStart = d.indexOf('M');
        if (pathStart < 0)
            continue;
        const rest = d.slice(pathStart);
        const curves = rest.slice(9).split('C');
        const nums = [];
        for (const c of curves) {
            const values = (c.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
            if (values.length >= 8)
                nums.push(values);
        }
        if (nums.length > 0)
            frames.push(...nums);
    }
    if (frames.length === 0)
        return null;
    const animationKey = computeAnimationKey(keyBytes, frames);
    if (!animationKey)
        return null;
    return { keyBytes, animationKey };
}
function computeAnimationKey(keyBytes, frames) {
    var _a, _b, _c;
    const row = keyBytes[2] % 16;
    const frameTime = (((_a = keyBytes[42]) !== null && _a !== void 0 ? _a : 0) % 16) * (((_b = keyBytes[45]) !== null && _b !== void 0 ? _b : 0) % 16) * (((_c = keyBytes[7]) !== null && _c !== void 0 ? _c : 0) % 16);
    if (frames.length <= row)
        return null;
    const fr = frames[row];
    if (!fr || fr.length < 10)
        return null;
    const solve = (v, min, max, floor) => {
        const r = (v * (max - min)) / 255 + min;
        return floor ? Math.floor(r) : Math.round(r * 100) / 100;
    };
    const curves = fr.slice(7).map((v, i) => solve(v, i % 2 ? -1 : 0, 1, false));
    const t = frameTime / 4096;
    const fromColor = [...fr.slice(0, 3), 1].map(Number);
    const toColor = [...fr.slice(3, 6), 1].map(Number);
    const rotationDeg = solve(fr[6], 60, 360, true);
    const yAt = (time) => {
        var _a, _b, _c, _d;
        let start = 0, end = 1, mid = 0.5;
        const [p1x, p1y, p2x, p2y] = [(_a = curves[0]) !== null && _a !== void 0 ? _a : 0, (_b = curves[1]) !== null && _b !== void 0 ? _b : 0, (_c = curves[2]) !== null && _c !== void 0 ? _c : 0, (_d = curves[3]) !== null && _d !== void 0 ? _d : 0];
        const xAt = (mm) => 3 * p1x * (1 - mm) * (1 - mm) * mm + 3 * p2x * (1 - mm) * mm * mm + mm * mm * mm;
        for (let it = 0; it < 20; it++) {
            mid = (start + end) / 2;
            const xe = xAt(mid);
            if (Math.abs(time - xe) < 0.00001)
                break;
            if (xe < time)
                start = mid;
            else
                end = mid;
        }
        return 3 * p1y * (1 - mid) * (1 - mid) * mid + 3 * p2y * (1 - mid) * mid * mid + mid * mid * mid;
    };
    const val = yAt(Math.max(0, Math.min(1, t)));
    const color = fromColor.map((c, i) => Math.max(0, c + (toColor[i] - c) * val));
    const rad = (rotationDeg * Math.PI) / 180;
    const matrix = [Math.cos(rad), -Math.sin(rad), Math.sin(rad), Math.cos(rad)];
    const floatToHex = (x) => {
        let s = Math.abs(x).toString(16);
        if (!s.includes('.'))
            s += '.0';
        return s.replace('.', '');
    };
    const strArr = color.slice(0, 3).map((c) => Math.round(c).toString(16).padStart(2, '0'));
    for (const v of matrix) {
        const rounded = Math.round(v * 100) / 100;
        const hex = rounded < 0 ? floatToHex(-rounded) : floatToHex(rounded);
        strArr.push(hex.startsWith('.') ? '0' + hex : hex || '0');
    }
    strArr.push('0', '0');
    return strArr.join('').replace(/[.-]/g, '');
}
function generateTransactionId(method, path, key, timeNowSec) {
    const timeNow = timeNowSec !== null && timeNowSec !== void 0 ? timeNowSec : Math.floor(Date.now() / 1000 - TRANSACTION_EPOCH);
    const timeBytes = [0, 1, 2, 3].map((i) => (timeNow >> (i * 8)) & 0xff);
    const hashInput = `${method}!${path}!${timeNow}${TRANSACTION_KEYWORD}${key.animationKey}`;
    const hashBytes = Array.from(crypto.createHash('sha256').update(hashInput).digest()).slice(0, 16);
    const bytesArr = [...key.keyBytes, ...timeBytes, ...hashBytes, 3];
    const randomNum = Math.floor(Math.random() * 256);
    const out = [randomNum, ...bytesArr.map((b) => b ^ randomNum)];
    return Buffer.from(out).toString('base64').replace(/=+$/, '');
}
async function postTweetViaGraphQL(session, tweetText, opts = {}) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r;
    const f = (_a = opts.fetchImpl) !== null && _a !== void 0 ? _a : globalThis.fetch.bind(globalThis);
    const log = opts.logger;
    const headers = {
        authorization: `Bearer ${exports.X_PUBLIC_BEARER}`,
        'content-type': 'application/json',
        'X-Twitter-Auth-Type': 'OAuth2Session',
        'X-Twitter-Active-User': 'yes',
        'X-Csrf-Token': session.ct0,
        Referer: 'https://x.com/',
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        Cookie: `auth_token=${session.authToken}; ct0=${session.ct0}`,
    };
    try {
        const key = await fetchTransactionKey(f);
        if (key) {
            const path = `/i/api/graphql/${CREATE_TWEET_QUERY_ID}/CreateTweet`;
            headers['X-Client-Transaction-Id'] =
                generateTransactionId('POST', path, key);
        }
    }
    catch (e) {
        log === null || log === void 0 ? void 0 : log.warn(`Transaction-ID derivation failed (proceeding without): ${e instanceof Error ? e.message : String(e)}`);
    }
    let mediaEntities = [];
    if (opts.mediaBuffer && opts.mediaMimeType) {
        const mediaId = await uploadMediaViaV11(session, opts.mediaBuffer, opts.mediaMimeType, f, log);
        mediaEntities = [{ media_id_string: mediaId, tagged_user_ids: [] }];
    }
    const body = {
        variables: {
            tweet_text: tweetText,
            dark_request: false,
            media: { media_entities: mediaEntities, possibly_sensitive: false },
            semantic_annotation_ids: [],
        },
        queryId: CREATE_TWEET_QUERY_ID,
        features: CREATE_TWEET_FEATURES,
    };
    const url = `https://x.com/i/api/graphql/${CREATE_TWEET_QUERY_ID}/CreateTweet`;
    const res = await f(url, { method: 'POST', headers, body: JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok)
        throw new XApiError(res.status, text, url, 'CreateTweet');
    let json;
    try {
        json = JSON.parse(text);
    }
    catch (_s) {
        throw new XApiError(res.status, text, url, 'CreateTweet (unparseable)');
    }
    const tweetResult = (_d = (_c = (_b = json === null || json === void 0 ? void 0 : json.data) === null || _b === void 0 ? void 0 : _b.create_tweet) === null || _c === void 0 ? void 0 : _c.tweet_results) === null || _d === void 0 ? void 0 : _d.result;
    const tweetId = (_e = tweetResult === null || tweetResult === void 0 ? void 0 : tweetResult.rest_id) !== null && _e !== void 0 ? _e : (_k = (_j = (_h = (_g = (_f = json === null || json === void 0 ? void 0 : json.data) === null || _f === void 0 ? void 0 : _f.create_tweet) === null || _g === void 0 ? void 0 : _g.tweet_results) === null || _h === void 0 ? void 0 : _h.result) === null || _j === void 0 ? void 0 : _j.legacy) === null || _k === void 0 ? void 0 : _k.id_str;
    if (!tweetId) {
        throw new XApiError(res.status, text, url, 'CreateTweet (no tweet id in response)');
    }
    const handle = (_p = (_o = (_m = (_l = tweetResult === null || tweetResult === void 0 ? void 0 : tweetResult.core) === null || _l === void 0 ? void 0 : _l.user_results) === null || _m === void 0 ? void 0 : _m.result) === null || _o === void 0 ? void 0 : _o.legacy) === null || _p === void 0 ? void 0 : _p.screen_name;
    const permalink = handle ? `https://x.com/${handle}/status/${tweetId}` : `https://x.com/i/web/status/${tweetId}`;
    return { tweetId, url: permalink, text: (_r = (_q = tweetResult === null || tweetResult === void 0 ? void 0 : tweetResult.legacy) === null || _q === void 0 ? void 0 : _q.full_text) !== null && _r !== void 0 ? _r : tweetText };
}
async function uploadMediaViaV11(session, buffer, mimeType, f, log) {
    var _a, _b, _c, _d;
    const baseHeaders = {
        authorization: `Bearer ${exports.X_PUBLIC_BEARER}`,
        'X-Twitter-Auth-Type': 'OAuth2Session',
        'X-Twitter-Active-User': 'yes',
        'X-Csrf-Token': session.ct0,
        Referer: 'https://x.com/',
        'User-Agent': USER_AGENT,
        Cookie: `auth_token=${session.authToken}; ct0=${session.ct0}`,
    };
    const isVideo = mimeType.startsWith('video');
    const isGif = mimeType === 'image/gif';
    const mediaCategory = isVideo
        ? 'tweet_video'
        : isGif
            ? 'tweet_gif'
            : 'tweet_image';
    const endpoint = 'https://upload.x.com/i/media/upload.json';
    const initParams = new URLSearchParams({
        command: 'INIT',
        total_bytes: String(buffer.length),
        media_type: mimeType,
        media_category: mediaCategory,
    });
    const initRes = await f(`${endpoint}?${initParams}`, { method: 'POST', headers: baseHeaders });
    const initText = await initRes.text();
    if (!initRes.ok)
        throw new XApiError(initRes.status, initText, endpoint, 'media INIT');
    const mediaId = JSON.parse(initText).media_id;
    if (!mediaId)
        throw new XApiError(initRes.status, initText, endpoint, 'media INIT (no media_id)');
    log === null || log === void 0 ? void 0 : log.log(`X API media upload INIT ok — media_id ${mediaId} (${mimeType}, ${buffer.length}B)`);
    const SEG = 8 * 1024 * 1024;
    for (let off = 0, idx = 0; off < buffer.length; off += SEG, idx++) {
        const chunk = buffer.subarray(off, Math.min(off + SEG, buffer.length));
        const appendParams = new URLSearchParams({ command: 'APPEND', media_id: String(mediaId), segment_index: String(idx) });
        const appendRes = await f(`${endpoint}?${appendParams}`, {
            method: 'POST',
            headers: Object.assign(Object.assign({}, baseHeaders), { 'content-type': 'application/octet-stream' }),
            body: chunk,
        });
        if (!appendRes.ok)
            throw new XApiError(appendRes.status, await appendRes.text(), endpoint, `media APPEND #${idx}`);
    }
    const finParams = new URLSearchParams({ command: 'FINALIZE', media_id: String(mediaId) });
    const finRes = await f(`${endpoint}?${finParams}`, { method: 'POST', headers: baseHeaders });
    const finText = await finRes.text();
    if (!finRes.ok)
        throw new XApiError(finRes.status, finText, endpoint, 'media FINALIZE');
    let finJson = {};
    try {
        finJson = JSON.parse(finText);
    }
    catch (_e) { }
    const processingInfo = finJson.processing_info;
    if (processingInfo && !isVideo && !isGif) {
    }
    else if (processingInfo || isVideo || isGif) {
        let state = processingInfo === null || processingInfo === void 0 ? void 0 : processingInfo.state;
        let checkAfter = (_a = processingInfo === null || processingInfo === void 0 ? void 0 : processingInfo.check_after_secs) !== null && _a !== void 0 ? _a : 2;
        const deadline = Date.now() + 120000;
        while (state !== 'succeeded' && Date.now() < deadline) {
            if (state === 'failed' || (processingInfo === null || processingInfo === void 0 ? void 0 : processingInfo.error)) {
                throw new XApiError(finRes.status, finText, endpoint, 'media processing failed (STATUS)');
            }
            await new Promise((r) => setTimeout(r, (checkAfter || 2) * 1000));
            const stParams = new URLSearchParams({ command: 'STATUS', media_id: String(mediaId) });
            const stRes = await f(`${endpoint}?${stParams}`, { method: 'GET', headers: baseHeaders });
            if (!stRes.ok)
                throw new XApiError(stRes.status, await stRes.text(), endpoint, 'media STATUS');
            const stJson = JSON.parse(await stRes.text());
            state = (_b = stJson.processing_info) === null || _b === void 0 ? void 0 : _b.state;
            checkAfter = (_d = (_c = stJson.processing_info) === null || _c === void 0 ? void 0 : _c.check_after_secs) !== null && _d !== void 0 ? _d : 2;
        }
        if (state !== 'succeeded') {
            throw new XApiError(504, 'processing did not succeed within 120s', endpoint, 'media STATUS timeout');
        }
    }
    log === null || log === void 0 ? void 0 : log.log(`X API media upload complete — media_id ${mediaId}`);
    return String(mediaId);
}
//# sourceMappingURL=x-gql-client.js.map
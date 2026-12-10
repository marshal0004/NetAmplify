"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdapterRegistry = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const adapter_interface_1 = require("./adapter.interface");
const linkedin_adapter_1 = require("./linkedin/linkedin.adapter");
const discord_adapter_1 = require("./discord/discord.adapter");
const devto_adapter_1 = require("./devto/devto.adapter");
const telegram_adapter_1 = require("./telegram/telegram.adapter");
const bluesky_adapter_1 = require("./bluesky/bluesky.adapter");
const x_cookie_adapter_1 = require("./x/x-cookie.adapter");
const facebook_adapter_1 = require("./facebook/facebook.adapter");
const instagram_adapter_1 = require("./instagram/instagram.adapter");
const youtube_adapter_1 = require("./youtube/youtube.adapter");
const threads_adapter_1 = require("./threads/threads.adapter");
let AdapterRegistry = class AdapterRegistry {
    constructor(_linkedin, _discord, _devto, _telegram, _bluesky, _xCookie, _facebook, _instagram, _youtube, _threads) {
        this._linkedin = _linkedin;
        this._discord = _discord;
        this._devto = _devto;
        this._telegram = _telegram;
        this._bluesky = _bluesky;
        this._xCookie = _xCookie;
        this._facebook = _facebook;
        this._instagram = _instagram;
        this._youtube = _youtube;
        this._threads = _threads;
        this.adapters = new Map([
            ['LINKEDIN', this._linkedin],
            ['DISCORD', this._discord],
            ['DEVTO', this._devto],
            ['TELEGRAM', this._telegram],
            ['BLUESKY', this._bluesky],
            ['TWITTER_COOKIE', this._xCookie],
            ['FACEBOOK', this._facebook],
            ['INSTAGRAM', this._instagram],
            ['YOUTUBE', this._youtube],
            ['THREADS', this._threads],
        ]);
    }
    get(platform) {
        const adapter = this.adapters.get(platform);
        if (!adapter) {
            throw new adapter_interface_1.AdapterNotFoundError(platform);
        }
        return adapter;
    }
    all() {
        return Array.from(this.adapters.values());
    }
    map() {
        return new Map(this.adapters);
    }
    configured(platform) {
        return this.get(platform).configured();
    }
    requireConfigured(platform) {
        const adapter = this.get(platform);
        if (!adapter.configured()) {
            throw new adapter_interface_1.PlatformNotConfiguredError(platform);
        }
        return adapter;
    }
};
exports.AdapterRegistry = AdapterRegistry;
exports.AdapterRegistry = AdapterRegistry = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(linkedin_adapter_1.LinkedInAdapter)),
    tslib_1.__param(1, (0, common_1.Inject)(discord_adapter_1.DiscordAdapter)),
    tslib_1.__param(2, (0, common_1.Inject)(devto_adapter_1.DevtoAdapter)),
    tslib_1.__param(3, (0, common_1.Inject)(telegram_adapter_1.TelegramAdapter)),
    tslib_1.__param(4, (0, common_1.Inject)(bluesky_adapter_1.BlueskyAdapter)),
    tslib_1.__param(5, (0, common_1.Inject)(x_cookie_adapter_1.XCookieAdapter)),
    tslib_1.__param(6, (0, common_1.Inject)(facebook_adapter_1.FacebookAdapter)),
    tslib_1.__param(7, (0, common_1.Inject)(instagram_adapter_1.InstagramAdapter)),
    tslib_1.__param(8, (0, common_1.Inject)(youtube_adapter_1.YouTubeAdapter)),
    tslib_1.__param(9, (0, common_1.Inject)(threads_adapter_1.ThreadsAdapter)),
    tslib_1.__metadata("design:paramtypes", [linkedin_adapter_1.LinkedInAdapter,
        discord_adapter_1.DiscordAdapter,
        devto_adapter_1.DevtoAdapter,
        telegram_adapter_1.TelegramAdapter,
        bluesky_adapter_1.BlueskyAdapter,
        x_cookie_adapter_1.XCookieAdapter,
        facebook_adapter_1.FacebookAdapter,
        instagram_adapter_1.InstagramAdapter,
        youtube_adapter_1.YouTubeAdapter,
        threads_adapter_1.ThreadsAdapter])
], AdapterRegistry);
//# sourceMappingURL=registry.js.map
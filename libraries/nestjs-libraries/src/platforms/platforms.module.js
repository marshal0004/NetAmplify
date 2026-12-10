"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PlatformsModule = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const registry_1 = require("./registry");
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
const storage_module_1 = require("../upload/storage.module");
let PlatformsModule = class PlatformsModule {
};
exports.PlatformsModule = PlatformsModule;
exports.PlatformsModule = PlatformsModule = tslib_1.__decorate([
    (0, common_1.Module)({
        imports: [storage_module_1.StorageModule],
        providers: [
            registry_1.AdapterRegistry,
            linkedin_adapter_1.LinkedInAdapter,
            discord_adapter_1.DiscordAdapter,
            devto_adapter_1.DevtoAdapter,
            telegram_adapter_1.TelegramAdapter,
            bluesky_adapter_1.BlueskyAdapter,
            x_cookie_adapter_1.XCookieAdapter,
            facebook_adapter_1.FacebookAdapter,
            instagram_adapter_1.InstagramAdapter,
            youtube_adapter_1.YouTubeAdapter,
            threads_adapter_1.ThreadsAdapter,
        ],
        exports: [
            registry_1.AdapterRegistry,
            linkedin_adapter_1.LinkedInAdapter,
            discord_adapter_1.DiscordAdapter,
            devto_adapter_1.DevtoAdapter,
            telegram_adapter_1.TelegramAdapter,
            bluesky_adapter_1.BlueskyAdapter,
            x_cookie_adapter_1.XCookieAdapter,
            facebook_adapter_1.FacebookAdapter,
            instagram_adapter_1.InstagramAdapter,
            youtube_adapter_1.YouTubeAdapter,
            threads_adapter_1.ThreadsAdapter,
        ],
    })
], PlatformsModule);
//# sourceMappingURL=platforms.module.js.map
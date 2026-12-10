"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.IntegrationManager = exports.TIER_B_PLATFORMS = exports.TIER_A_PLATFORMS = exports.NETAMPLIFY_PLATFORMS = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
exports.NETAMPLIFY_PLATFORMS = [
    'DISCORD',
    'DEVTO',
    'TELEGRAM',
    'BLUESKY',
    'LINKEDIN',
];
exports.TIER_A_PLATFORMS = [
    'DISCORD',
    'DEVTO',
    'TELEGRAM',
    'BLUESKY',
];
exports.TIER_B_PLATFORMS = [
    'LINKEDIN',
];
let IntegrationManager = class IntegrationManager {
    configured(identifier) {
        switch (identifier) {
            case 'linkedin':
                return Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET);
            case 'discord':
            case 'devto':
            case 'telegram':
            case 'bluesky':
                return true;
            default:
                return false;
        }
    }
    getTier(identifier) {
        const lower = identifier.toLowerCase();
        return exports.TIER_B_PLATFORMS.some((p) => p.toLowerCase() === lower)
            ? 'B'
            : 'A';
    }
    getAllowedSocialsIntegrations() {
        return exports.NETAMPLIFY_PLATFORMS.map((p) => p.toLowerCase());
    }
    isHiddenProvider(identifier) {
        return (process.env.HIDDEN_PROVIDERS || '')
            .split(',')
            .map((p) => p.trim())
            .includes(identifier);
    }
};
exports.IntegrationManager = IntegrationManager;
exports.IntegrationManager = IntegrationManager = tslib_1.__decorate([
    (0, common_1.Injectable)()
], IntegrationManager);
//# sourceMappingURL=integration.manager.js.map
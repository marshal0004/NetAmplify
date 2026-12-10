"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiModule = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const ai_service_1 = require("./ai.service");
let AiModule = class AiModule {
};
exports.AiModule = AiModule;
exports.AiModule = AiModule = tslib_1.__decorate([
    (0, common_1.Module)({
        providers: [ai_service_1.AiService],
        exports: [ai_service_1.AiService],
    })
], AiModule);
//# sourceMappingURL=ai.module.js.map
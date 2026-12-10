"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GlobalExceptionFilter = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const error_mapper_1 = require("../../../../libraries/nestjs-libraries/src/services/error.mapper");
let GlobalExceptionFilter = class GlobalExceptionFilter {
    catch(exception, host) {
        const ctx = host.switchToHttp();
        const response = ctx.getResponse();
        const httpException = (0, error_mapper_1.errorMapper)(exception);
        const status = httpException.getStatus();
        const body = httpException.getResponse();
        response.status(status).json(body);
    }
};
exports.GlobalExceptionFilter = GlobalExceptionFilter;
exports.GlobalExceptionFilter = GlobalExceptionFilter = tslib_1.__decorate([
    (0, common_1.Catch)()
], GlobalExceptionFilter);
//# sourceMappingURL=error.filter.js.map
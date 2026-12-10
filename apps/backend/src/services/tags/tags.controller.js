"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TagsController = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const tags_service_1 = require("./tags.service");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
function getUserId(req) {
    const user = req.user;
    if (!(user === null || user === void 0 ? void 0 : user.id)) {
        throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'Authentication required');
    }
    return user.id;
}
let TagsController = class TagsController {
    constructor(_tags) {
        this._tags = _tags;
    }
    async list(req) {
        try {
            return await this._tags.list(getUserId(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async create(body, req) {
        try {
            return await this._tags.create(getUserId(req), body);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async update(id, body, req) {
        try {
            return await this._tags.update(getUserId(req), id, body);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async delete(id, req) {
        try {
            await this._tags.delete(getUserId(req), id);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async attach(postCardId, body, req) {
        try {
            return await this._tags.attach(getUserId(req), postCardId, body);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async detach(postCardId, tagId, req) {
        try {
            await this._tags.detach(getUserId(req), postCardId, tagId);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
};
exports.TagsController = TagsController;
tslib_1.__decorate([
    (0, common_1.Get)('api/tags'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object]),
    tslib_1.__metadata("design:returntype", Promise)
], TagsController.prototype, "list", null);
tslib_1.__decorate([
    (0, common_1.Post)('api/tags'),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], TagsController.prototype, "create", null);
tslib_1.__decorate([
    (0, common_1.Patch)('api/tags/:id'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Body)()),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], TagsController.prototype, "update", null);
tslib_1.__decorate([
    (0, common_1.Delete)('api/tags/:id'),
    (0, common_1.HttpCode)(204),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], TagsController.prototype, "delete", null);
tslib_1.__decorate([
    (0, common_1.Post)('api/postcards/:id/tags'),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Body)()),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], TagsController.prototype, "attach", null);
tslib_1.__decorate([
    (0, common_1.Delete)('api/postcards/:id/tags/:tagId'),
    (0, common_1.HttpCode)(204),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Param)('tagId')),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], TagsController.prototype, "detach", null);
exports.TagsController = TagsController = tslib_1.__decorate([
    (0, common_1.Controller)(),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    tslib_1.__param(0, (0, common_1.Inject)(tags_service_1.TagsService)),
    tslib_1.__metadata("design:paramtypes", [tags_service_1.TagsService])
], TagsController);
//# sourceMappingURL=tags.controller.js.map
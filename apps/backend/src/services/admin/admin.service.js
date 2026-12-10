"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminService = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const users_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/users/users.service");
function toView(user) {
    return {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        createdAt: user.createdAt.toISOString(),
    };
}
let AdminService = class AdminService {
    constructor(_users) {
        this._users = _users;
    }
    async listUsers() {
        const users = await this._users.listAll();
        return users.map(toView);
    }
};
exports.AdminService = AdminService;
exports.AdminService = AdminService = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(users_service_1.UsersService)),
    tslib_1.__metadata("design:paramtypes", [users_service_1.UsersService])
], AdminService);
//# sourceMappingURL=admin.service.js.map
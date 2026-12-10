"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UsersService = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const users_repository_1 = require("./users.repository");
let UsersService = class UsersService {
    constructor(_userRepo) {
        this._userRepo = _userRepo;
    }
    findByEmail(email) {
        return this._userRepo.findByEmail(email);
    }
    findById(id) {
        return this._userRepo.findById(id);
    }
    createWithProfile(data) {
        return this._userRepo.createWithProfile(data);
    }
    updatePasswordHash(userId, passwordHash) {
        return this._userRepo.updatePasswordHash(userId, passwordHash);
    }
    listAll() {
        return this._userRepo.listAll();
    }
    hardDelete(userId) {
        return this._userRepo.hardDelete(userId);
    }
};
exports.UsersService = UsersService;
exports.UsersService = UsersService = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(users_repository_1.UserRepository)),
    tslib_1.__metadata("design:paramtypes", [users_repository_1.UserRepository])
], UsersService);
//# sourceMappingURL=users.service.js.map
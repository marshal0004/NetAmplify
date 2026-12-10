"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const jwt_1 = require("@nestjs/jwt");
const auth_service_1 = require("./auth.service");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
function makeMockUsersService() {
    const users = new Map();
    const usersByEmail = new Map();
    let nextId = 1;
    return {
        findByEmail: vitest_1.vi.fn(async (email) => {
            var _a;
            const id = usersByEmail.get(email);
            return id ? ((_a = users.get(id)) !== null && _a !== void 0 ? _a : null) : null;
        }),
        findById: vitest_1.vi.fn(async (id) => {
            var _a;
            return (_a = users.get(id)) !== null && _a !== void 0 ? _a : null;
        }),
        createWithProfile: vitest_1.vi.fn(async (data) => {
            const id = `user-${nextId++}`;
            const now = new Date();
            const user = {
                id,
                email: data.email,
                passwordHash: data.passwordHash,
                name: data.name,
                role: 'USER',
                timezoneName: null,
                sendSuccessEmails: false,
                sendFailureEmails: true,
                createdAt: now,
                updatedAt: now,
            };
            users.set(id, user);
            usersByEmail.set(data.email, id);
            return user;
        }),
        updatePasswordHash: vitest_1.vi.fn(async (userId, passwordHash) => {
            const user = users.get(userId);
            if (user)
                user.passwordHash = passwordHash;
        }),
        hardDelete: vitest_1.vi.fn(async (userId) => {
            const user = users.get(userId);
            if (user) {
                usersByEmail.delete(user.email);
                users.delete(userId);
            }
        }),
        _reset: () => {
            users.clear();
            usersByEmail.clear();
            nextId = 1;
        },
    };
}
function makeMockAuditService() {
    return {
        log: vitest_1.vi.fn(async (_params) => { }),
    };
}
function makeRealJwtService() {
    return new jwt_1.JwtService({
        secret: 'test-jwt-secret-not-for-prod-use-real-random-key',
        signOptions: { expiresIn: 60 * 60, algorithm: 'HS256' },
    });
}
(0, vitest_1.describe)('AuthService', () => {
    let authService;
    let mockUsers;
    let mockAudit;
    let jwt;
    let resetStore;
    const ORIGINAL_ENV = Object.assign({}, process.env);
    (0, vitest_1.beforeEach)(() => {
        mockUsers = makeMockUsersService();
        mockAudit = makeMockAuditService();
        jwt = makeRealJwtService();
        resetStore = new Map();
        process.env.JWT_SECRET = 'test-jwt-secret-not-for-prod-use-real-random-key';
        authService = new auth_service_1.AuthService(mockUsers, mockAudit, jwt).withResetStore(resetStore);
    });
    (0, vitest_1.afterEach)(() => {
        process.env = Object.assign({}, ORIGINAL_ENV);
    });
    (0, vitest_1.describe)('signup', () => {
        (0, vitest_1.it)('creates a new user with hashed password + returns JWT', async () => {
            const result = await authService.signup({
                email: 'student@example.com',
                password: 'StrongPass1',
                name: 'Jane Doe',
            });
            (0, vitest_1.expect)(result.user.email).toBe('student@example.com');
            (0, vitest_1.expect)(result.user.name).toBe('Jane Doe');
            (0, vitest_1.expect)(result.user.id).toMatch(/^user-/);
            (0, vitest_1.expect)(result.accessToken).toBeTruthy();
            (0, vitest_1.expect)(result.expiresAt).toBeGreaterThan(Math.floor(Date.now() / 1000));
            const decoded = jwt.decode(result.accessToken);
            (0, vitest_1.expect)(decoded).toHaveProperty('sub', result.user.id);
            (0, vitest_1.expect)(decoded).toHaveProperty('email', 'student@example.com');
            (0, vitest_1.expect)(mockUsers.createWithProfile).toHaveBeenCalledTimes(1);
            const created = mockUsers.createWithProfile.mock.calls[0][0];
            (0, vitest_1.expect)(created.passwordHash).not.toBe('StrongPass1');
            (0, vitest_1.expect)(created.passwordHash).toMatch(/^\$2[aby]\$/);
            (0, vitest_1.expect)(mockAudit.log).toHaveBeenCalledTimes(1);
            const auditCall = mockAudit.log.mock.calls[0][0];
            (0, vitest_1.expect)(auditCall.action).toBe('LOGIN');
        });
        (0, vitest_1.it)('rejects a weak password (no digit)', async () => {
            await (0, vitest_1.expect)(authService.signup({
                email: 'student@example.com',
                password: 'NoDigitsHere',
                name: 'Jane',
            })).rejects.toThrow(error_mapper_1.ServiceError);
        });
        (0, vitest_1.it)('rejects an invalid email', async () => {
            await (0, vitest_1.expect)(authService.signup({
                email: 'not-an-email',
                password: 'StrongPass1',
                name: 'Jane',
            })).rejects.toThrow(error_mapper_1.ServiceError);
        });
        (0, vitest_1.it)('rejects a duplicate email with EMAIL_TAKEN', async () => {
            await authService.signup({
                email: 'student@example.com',
                password: 'StrongPass1',
                name: 'Jane',
            });
            await (0, vitest_1.expect)(authService.signup({
                email: 'student@example.com',
                password: 'StrongPass1',
                name: 'Jane2',
            })).rejects.toThrow(error_mapper_1.ServiceError);
        });
        (0, vitest_1.it)('normalizes email to lowercase before lookup', async () => {
            await authService.signup({
                email: 'Student@Example.COM',
                password: 'StrongPass1',
                name: 'Jane',
            });
            await (0, vitest_1.expect)(authService.signup({
                email: 'student@example.com',
                password: 'StrongPass1',
                name: 'Jane',
            })).rejects.toThrow(error_mapper_1.ServiceError);
        });
    });
    (0, vitest_1.describe)('login', () => {
        (0, vitest_1.beforeEach)(async () => {
            await authService.signup({
                email: 'student@example.com',
                password: 'StrongPass1',
                name: 'Jane',
            });
        });
        (0, vitest_1.it)('logs in with correct credentials', async () => {
            const result = await authService.login({
                email: 'student@example.com',
                password: 'StrongPass1',
            });
            (0, vitest_1.expect)(result.user.email).toBe('student@example.com');
            (0, vitest_1.expect)(result.accessToken).toBeTruthy();
            (0, vitest_1.expect)(mockAudit.log).toHaveBeenCalledTimes(2);
        });
        (0, vitest_1.it)('rejects wrong password with INVALID_CREDENTIALS', async () => {
            await (0, vitest_1.expect)(authService.login({
                email: 'student@example.com',
                password: 'WrongPassword1',
            })).rejects.toThrow(error_mapper_1.ServiceError);
            const auditCall = mockAudit.log.mock.calls[1][0];
            (0, vitest_1.expect)(auditCall.action).toBe('LOGIN_FAIL');
        });
        (0, vitest_1.it)('rejects non-existent email with the same error (no email enumeration)', async () => {
            await (0, vitest_1.expect)(authService.login({
                email: 'nonexistent@example.com',
                password: 'StrongPass1',
            })).rejects.toThrow(error_mapper_1.ServiceError);
            const err = await authService
                .login({ email: 'nonexistent@example.com', password: 'StrongPass1' })
                .catch((e) => e);
            (0, vitest_1.expect)(err).toBeInstanceOf(error_mapper_1.ServiceError);
            (0, vitest_1.expect)(err.code).toBe('INVALID_CREDENTIALS');
        });
        (0, vitest_1.it)('runs bcrypt comparison even when email is not found (timing-attack protection)', async () => {
            const startUnknown = Date.now();
            await authService
                .login({ email: 'unknown@example.com', password: 'StrongPass1' })
                .catch(() => { });
            const elapsedUnknown = Date.now() - startUnknown;
            const startKnown = Date.now();
            await authService
                .login({ email: 'student@example.com', password: 'WrongPass1' })
                .catch(() => { });
            const elapsedKnown = Date.now() - startKnown;
            const delta = Math.abs(elapsedUnknown - elapsedKnown);
            (0, vitest_1.expect)(delta).toBeLessThan(60);
        });
        (0, vitest_1.it)('rejects malformed input', async () => {
            await (0, vitest_1.expect)(authService.login({ email: 'not-email', password: 'StrongPass1' })).rejects.toThrow(error_mapper_1.ServiceError);
        });
    });
    (0, vitest_1.describe)('issueToken / verifyToken', () => {
        (0, vitest_1.it)('issues a JWT that decodes to the correct payload', async () => {
            const result = await authService.signup({
                email: 'student@example.com',
                password: 'StrongPass1',
                name: 'Jane',
            });
            const payload = authService.verifyToken(result.accessToken);
            (0, vitest_1.expect)(payload.sub).toBe(result.user.id);
            (0, vitest_1.expect)(payload.email).toBe('student@example.com');
        });
        (0, vitest_1.it)('rejects a tampered JWT with INVALID_TOKEN', async () => {
            const result = await authService.signup({
                email: 'student@example.com',
                password: 'StrongPass1',
                name: 'Jane',
            });
            const parts = result.accessToken.split('.');
            const tampered = `${parts[0]}.${parts[1]}.AAAA`;
            (0, vitest_1.expect)(() => authService.verifyToken(tampered)).toThrow(error_mapper_1.ServiceError);
        });
    });
    (0, vitest_1.describe)('password reset flow', () => {
        (0, vitest_1.beforeEach)(async () => {
            await authService.signup({
                email: 'student@example.com',
                password: 'StrongPass1',
                name: 'Jane',
            });
        });
        (0, vitest_1.it)('returns a reset token when email exists', async () => {
            const token = await authService.requestPasswordReset({ email: 'student@example.com' });
            (0, vitest_1.expect)(token).not.toBeNull();
            (0, vitest_1.expect)(typeof token).toBe('string');
            (0, vitest_1.expect)(token.length).toBeGreaterThan(20);
            (0, vitest_1.expect)(resetStore.size).toBe(1);
            const stored = Array.from(resetStore.values())[0];
            (0, vitest_1.expect)(stored.hash).toMatch(/^[0-9a-f]{64}$/);
            (0, vitest_1.expect)(stored.expiresAt).toBeGreaterThan(Math.floor(Date.now() / 1000));
        });
        (0, vitest_1.it)('returns null when email does not exist (no enumeration)', async () => {
            const token = await authService.requestPasswordReset({ email: 'nonexistent@example.com' });
            (0, vitest_1.expect)(token).toBeNull();
            (0, vitest_1.expect)(resetStore.size).toBe(0);
        });
        (0, vitest_1.it)('rejects invalid email format', async () => {
            await (0, vitest_1.expect)(authService.requestPasswordReset({ email: 'not-email' })).rejects.toThrow(error_mapper_1.ServiceError);
        });
        (0, vitest_1.it)('resets password with a valid token + new strong password', async () => {
            const token = (await authService.requestPasswordReset({ email: 'student@example.com' }));
            const result = await authService.confirmPasswordReset({
                token,
                newPassword: 'NewStrong1',
            });
            (0, vitest_1.expect)(result.userId).toBeTruthy();
            const loginResult = await authService.login({
                email: 'student@example.com',
                password: 'NewStrong1',
            });
            (0, vitest_1.expect)(loginResult.user.email).toBe('student@example.com');
        });
        (0, vitest_1.it)('rejects a wrong reset token with INVALID_TOKEN', async () => {
            await authService.requestPasswordReset({ email: 'student@example.com' });
            await (0, vitest_1.expect)(authService.confirmPasswordReset({
                token: 'wrong-token',
                newPassword: 'NewStrong1',
            })).rejects.toThrow(error_mapper_1.ServiceError);
        });
        (0, vitest_1.it)('rejects a reused (consumed) reset token', async () => {
            const token = (await authService.requestPasswordReset({ email: 'student@example.com' }));
            await authService.confirmPasswordReset({ token, newPassword: 'NewStrong1' });
            await (0, vitest_1.expect)(authService.confirmPasswordReset({ token, newPassword: 'Another1' })).rejects.toThrow(error_mapper_1.ServiceError);
        });
        (0, vitest_1.it)('rejects a weak new password', async () => {
            const token = (await authService.requestPasswordReset({ email: 'student@example.com' }));
            await (0, vitest_1.expect)(authService.confirmPasswordReset({ token, newPassword: 'weak' })).rejects.toThrow(error_mapper_1.ServiceError);
        });
    });
    (0, vitest_1.describe)('getCurrentUser', () => {
        (0, vitest_1.it)('returns user by id without passwordHash', async () => {
            const signup = await authService.signup({
                email: 'student@example.com',
                password: 'StrongPass1',
                name: 'Jane',
            });
            const user = await authService.getCurrentUser(signup.user.id);
            (0, vitest_1.expect)(user).not.toBeNull();
            (0, vitest_1.expect)(user === null || user === void 0 ? void 0 : user.email).toBe('student@example.com');
            (0, vitest_1.expect)(user === null || user === void 0 ? void 0 : user.name).toBe('Jane');
            (0, vitest_1.expect)(user).not.toHaveProperty('passwordHash');
        });
        (0, vitest_1.it)('returns null for unknown id', async () => {
            const user = await authService.getCurrentUser('unknown-id');
            (0, vitest_1.expect)(user).toBeNull();
        });
    });
    (0, vitest_1.describe)('deleteAccount', () => {
        (0, vitest_1.it)('deletes the user (cascades via Prisma)', async () => {
            const signup = await authService.signup({
                email: 'student@example.com',
                password: 'StrongPass1',
                name: 'Jane',
            });
            await authService.deleteAccount(signup.user.id);
            await (0, vitest_1.expect)(authService.login({
                email: 'student@example.com',
                password: 'StrongPass1',
            })).rejects.toThrow(error_mapper_1.ServiceError);
            const auditCalls = mockAudit.log.mock.calls;
            const deleteCall = auditCalls.find((c) => c[0].action === 'ACCOUNT_DELETE');
            (0, vitest_1.expect)(deleteCall).toBeDefined();
        });
        (0, vitest_1.it)('throws NOT_FOUND for unknown user id', async () => {
            const err = await authService.deleteAccount('unknown-id').catch((e) => e);
            (0, vitest_1.expect)(err).toBeInstanceOf(error_mapper_1.ServiceError);
            (0, vitest_1.expect)(err.code).toBe('NOT_FOUND');
        });
    });
});
//# sourceMappingURL=auth.service.test.js.map
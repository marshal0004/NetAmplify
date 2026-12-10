"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ServiceError = void 0;
exports.errorMapper = errorMapper;
const common_1 = require("@nestjs/common");
const zod_1 = require("zod");
class ServiceError extends Error {
    constructor(code, message, fieldErrors, cause) {
        super(message);
        this.code = code;
        this.fieldErrors = fieldErrors;
        this.cause = cause;
        this.name = 'ServiceError';
    }
}
exports.ServiceError = ServiceError;
function errorMapper(error) {
    if (error instanceof common_1.HttpException) {
        return error;
    }
    if (error instanceof zod_1.ZodError) {
        const fieldErrors = {};
        for (const issue of error.issues) {
            const path = issue.path.join('.') || '_';
            if (!fieldErrors[path])
                fieldErrors[path] = issue.message;
        }
        return new common_1.BadRequestException({
            error: {
                code: 'VALIDATION_ERROR',
                message: 'One or more fields are invalid',
                fieldErrors,
            },
        });
    }
    if (error instanceof ServiceError) {
        const body = (message) => ({
            error: Object.assign({ code: error.code, message }, (error.fieldErrors ? { fieldErrors: error.fieldErrors } : {})),
        });
        switch (error.code) {
            case 'VALIDATION_ERROR':
                return new common_1.BadRequestException(body(error.message));
            case 'UNAUTHENTICATED':
                return new common_1.UnauthorizedException(body(error.message));
            case 'FORBIDDEN':
                return new common_1.ForbiddenException(body(error.message));
            case 'NOT_FOUND':
                return new common_1.NotFoundException(body(error.message));
            case 'CONFLICT':
                return new common_1.ConflictException(body(error.message));
            case 'EMAIL_TAKEN':
                return new common_1.ConflictException(body('An account with this email already exists'));
            case 'INVALID_CREDENTIALS':
                return new common_1.UnauthorizedException(body(error.message || 'Invalid email or password'));
            case 'INVALID_TOKEN':
                return new common_1.BadRequestException(body(error.message));
            case 'TOKEN_EXPIRED':
                return new common_1.UnauthorizedException(body(error.message));
            case 'RATE_LIMITED':
                return new common_1.HttpException(Object.assign({ status: 429 }, body(error.message)), 429);
            case 'OAUTH_EXCHANGE_FAILED':
                return new common_1.HttpException(Object.assign({ status: 502 }, body(error.message)), 502);
            case 'BAD_STATE':
                return new common_1.BadRequestException(body('Security check failed — please reconnect'));
            case 'PLATFORM_NOT_CONFIGURED':
                return new common_1.NotFoundException(body('This platform is not configured on the server'));
            case 'QUOTA_EXCEEDED':
                return new common_1.UnprocessableEntityException(body(error.message));
            case 'INTERNAL':
            default:
                return new common_1.HttpException({
                    status: 500,
                    error: {
                        code: 'INTERNAL',
                        message: 'An unexpected error occurred. Please try again or contact support.',
                    },
                }, 500);
        }
    }
    if (error instanceof Error &&
        error.name === 'MulterError' &&
        typeof error.code === 'string' &&
        (error.code).startsWith('LIMIT_')) {
        const multerError = error;
        if (multerError.code === 'LIMIT_FILE_SIZE') {
            const maxMb = parseInt(process.env.MAX_UPLOAD_SIZE_MB || '50', 10);
            return new common_1.PayloadTooLargeException({
                error: {
                    code: 'VALIDATION_ERROR',
                    message: `File too large. Max size: ${maxMb}MB`,
                },
            });
        }
        return new common_1.BadRequestException({
            error: {
                code: 'VALIDATION_ERROR',
                message: multerError.message ||
                    'Upload validation failed — check the field name ("file") and file format.',
            },
        });
    }
    console.error('Unhandled error:', error);
    return new common_1.HttpException({
        status: 500,
        error: {
            code: 'INTERNAL',
            message: 'An unexpected error occurred. Please try again or contact support.',
        },
    }, 500);
}
//# sourceMappingURL=error.mapper.js.map
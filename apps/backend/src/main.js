"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const tslib_1 = require("tslib");
const compression_1 = tslib_1.__importDefault(require("compression"));
const load_swagger_1 = require("../../../libraries/helpers/src/swagger/load.swagger");
const express_1 = require("express");
const fs_1 = require("fs");
const uploads_dir_1 = require("../../../libraries/nestjs-libraries/src/services/uploads-dir");
process.env.TZ = 'UTC';
const cookie_parser_1 = tslib_1.__importDefault(require("cookie-parser"));
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const app_module_1 = require("./app.module");
const exception_filter_1 = require("../../../libraries/nestjs-libraries/src/services/exception.filter");
const error_filter_1 = require("./services/error.filter");
const configuration_checker_1 = require("../../../libraries/helpers/src/configuration/configuration.checker");
async function start() {
    const app = await core_1.NestFactory.create(app_module_1.AppModule, {
        rawBody: true,
        cors: Object.assign(Object.assign({}, (!process.env.NOT_SECURED ? { credentials: true } : {})), { allowedHeaders: ['Content-Type', 'Authorization', 'auth'], exposedHeaders: [
                'reload',
                'onboarding',
                'activate',
                ...(process.env.NOT_SECURED ? ['auth'] : []),
            ], origin: [
                process.env.FRONTEND_URL,
                ...(process.env.MAIN_URL ? [process.env.MAIN_URL] : []),
                ...(process.env.PUBLIC_APP_URL ? [process.env.PUBLIC_APP_URL] : []),
                ...(process.env.PWA_URL ? [process.env.PWA_URL] : []),
                /\.ngrok(-free)?\.(dev|app)$/i,
            ].filter(Boolean) }),
    });
    app.getHttpAdapter().getInstance().set('trust proxy', 1);
    app.useGlobalPipes(new common_1.ValidationPipe({
        transform: true,
    }));
    app.use((0, cookie_parser_1.default)(process.env.JWT_SECRET || 'netamplify-cookie-secret'));
    app.use((0, compression_1.default)());
    const uploadsDir = uploads_dir_1.UPLOADS_DIR;
    if (!(0, fs_1.existsSync)(uploadsDir)) {
        (0, fs_1.mkdirSync)(uploadsDir, { recursive: true });
    }
    app.use('/uploads', (0, express_1.static)(uploadsDir, {
        maxAge: 86400000,
    }));
    app.useGlobalFilters(new error_filter_1.GlobalExceptionFilter());
    app.useGlobalFilters(new exception_filter_1.HttpExceptionFilter());
    (0, load_swagger_1.loadSwagger)(app);
    const port = process.env.PORT || 3000;
    try {
        await app.listen(port);
        console.log('Backend started successfully on port ' + port);
        checkConfiguration();
        common_1.Logger.log(`🚀 Backend is running on: http://localhost:${port}`);
    }
    catch (e) {
        common_1.Logger.error(`Backend failed to start on port ${port}`, e);
    }
}
function checkConfiguration() {
    const checker = new configuration_checker_1.ConfigurationChecker();
    checker.readEnvFromProcess();
    checker.check();
    if (checker.hasIssues()) {
        for (const issue of checker.getIssues()) {
            common_1.Logger.warn(issue, 'Configuration issue');
        }
        common_1.Logger.warn('Configuration issues found: ' + checker.getIssuesCount());
    }
    else {
        common_1.Logger.log('Configuration check completed without any issues');
    }
}
start();
//# sourceMappingURL=main.js.map
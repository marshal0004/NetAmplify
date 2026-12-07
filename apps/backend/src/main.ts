import compression from 'compression';

import { loadSwagger } from '@netamplify/helpers/swagger/load.swagger';
import { json } from 'express';
import { static as expressStatic } from 'express';
import { existsSync, mkdirSync } from 'fs';
import { join } from 'path';
import { UPLOADS_DIR } from '@netamplify/nestjs-libraries/services/uploads-dir';

process.env.TZ = 'UTC';

import cookieParser from 'cookie-parser';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from '@netamplify/nestjs-libraries/services/exception.filter';
import { GlobalExceptionFilter } from '@netamplify/backend/services/error.filter';
import { ConfigurationChecker } from '@netamplify/helpers/configuration/configuration.checker';

/**
 * NetAmplify Phase 1 (minimal): backend entry point.
 *
 * Removed in Phase 1: Sentry init, Temporal Runtime.install,
 *   startMcp (CopilotKit), SubscriptionExceptionFilter, PostValidationExceptionFilter,
 *   CopilotKit-specific CORS headers.
 *
 * Phase 2 will add: Passport LocalStrategy + JwtStrategy wiring,
 *   /api/health endpoint returning { db: "up", redis: "up" }.
 * Phase 4-5 will add: PostCard, Connections, Publish controllers + their filters.
 */
async function start() {
  const app = await NestFactory.create(AppModule, {
    rawBody: true,
   cors: {
  ...(!process.env.NOT_SECURED ? { credentials: true } : {}),
  allowedHeaders: ['Content-Type', 'Authorization', 'auth'],
  exposedHeaders: [
    'reload',
    'onboarding',
    'activate',
    ...(process.env.NOT_SECURED ? ['auth'] : []),
  ],
  origin: [
    process.env.FRONTEND_URL,
    ...(process.env.MAIN_URL ? [process.env.MAIN_URL] : []),
    ...(process.env.PUBLIC_APP_URL ? [process.env.PUBLIC_APP_URL] : []),
    // the PWA bot (apps/pwa-bot) is served from its own origin (e.g.
    // http://localhost:8080 or https://bot.example.com) — set PWA_URL to it
    // so the chat app can call /api/public/v1/* cross-origin.
    ...(process.env.PWA_URL ? [process.env.PWA_URL] : []),
    // any ngrok session, since ngrok-free rotates the subdomain on every restart
    /\.ngrok(-free)?\.(dev|app)$/i,
  ].filter(Boolean),
},
  });

  // Trust the first proxy hop so req.protocol / req.get('host') honor
  // X-Forwarded-Proto / X-Forwarded-Host (Vite dev proxy sends these via
  // xfwd:true; production runs behind nginx/a load balancer). Without this,
  // any code that builds an absolute URL from req.protocol would pin to
  // http://localhost:3000 even when the user is on a tunnel or prod domain.
  // (The upload controller now stores RELATIVE /uploads/ URLs, so this is no
  // longer load-bearing for media — but it is still correct for OAuth
  // redirect-URI reconstruction + any future absolute-URL construction.)
  // INestApplication proxies .use/.listen to Express but not .set, so reach
  // the underlying Express instance via the HttpAdapter to set trust proxy.
  (app.getHttpAdapter().getInstance() as {
    set: (key: string, value: unknown) => void;
  }).set('trust proxy', 1);

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
    })
  );

  app.use(cookieParser(process.env.JWT_SECRET || 'netamplify-cookie-secret'));
  app.use(compression());

  // Create uploads directory if it doesn't exist (UPLOADS_DIR is the shared
  // absolute path — same constant the upload controller saves to + the
  // platform adapters read local files from. Eliminates the CWD-drift 404.)
  const uploadsDir = UPLOADS_DIR;
  if (!existsSync(uploadsDir)) {
    mkdirSync(uploadsDir, { recursive: true });
  }

  // Serve uploaded files as static (e.g. /uploads/image-123.jpg)
  app.use('/uploads', expressStatic(uploadsDir, {
    maxAge: 86400000, // 1 day cache
  }));

  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalFilters(new HttpExceptionFilter());

  loadSwagger(app);

  const port = process.env.PORT || 3000;

  try {
    await app.listen(port);
    console.log('Backend started successfully on port ' + port);

    checkConfiguration();

    Logger.log(`🚀 Backend is running on: http://localhost:${port}`);
  } catch (e) {
    Logger.error(`Backend failed to start on port ${port}`, e);
  }
}

function checkConfiguration() {
  const checker = new ConfigurationChecker();
  checker.readEnvFromProcess();
  checker.check();

  if (checker.hasIssues()) {
    for (const issue of checker.getIssues()) {
      Logger.warn(issue, 'Configuration issue');
    }

    Logger.warn('Configuration issues found: ' + checker.getIssuesCount());
  } else {
    Logger.log('Configuration check completed without any issues');
  }
}

start();

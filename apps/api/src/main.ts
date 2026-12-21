import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { securityMiddleware } from './common/security.middleware';
import { json, urlencoded, type NextFunction, type Request, type Response } from 'express';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { existsSync } from 'node:fs';

function startExportWorkerDaemon(): void {
  if (
    process.env.NODE_ENV !== 'production' ||
    process.env.EXPORT_WORKER_DAEMON_DISABLED === 'true' ||
    existsSync('/app/EXPORT_WORKER_EXTERNAL')
  ) {
    return;
  }
  const workerPath = join(__dirname, 'export-worker-daemon.js');
  const start = () => {
    const child = spawn(process.execPath, [workerPath], {
      stdio: ['ignore', 'inherit', 'inherit'],
      env: { ...process.env, EXPORT_WORKER: '1' },
    });
    child.on('error', (error) => {
      console.error(`[export-worker-daemon] failed: ${error.message}`);
    });
    child.on('exit', (code, signal) => {
      console.warn(
        `[export-worker-daemon] exited code=${code} signal=${signal}; restarting`,
      );
      const timer = setTimeout(start, 5_000);
      timer.unref?.();
    });
  };
  start();
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.use((req: Request, res: Response, next: NextFunction) => {
    const started = Date.now();
    res.on('finish', () => {
      const duration = Date.now() - started;
      if (duration >= 1_000) {
        // Path only: never log query strings, bodies, or patient data.
        const path = req.path;
        console.warn(
          `[slow-request] ${req.method} ${path} ${res.statusCode} ${duration}ms`,
        );
      }
    });
    next();
  });
  app.use(json({ limit: '80mb' }));
  app.use(urlencoded({ extended: true, limit: '80mb' }));
  app.setGlobalPrefix('v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  app.use(securityMiddleware);
  app.enableCors();
  const port = Number(process.env.PORT ?? 3000);
  const server = (await app.listen(port, '0.0.0.0')) as {
    setTimeout: (ms: number) => void;
    requestTimeout: number;
    headersTimeout: number;
    keepAliveTimeout: number;
  };
  // Bound slow uploads/exports so one request cannot occupy a socket forever.
  server.setTimeout(180_000);
  server.requestTimeout = 180_000;
  server.headersTimeout = 65_000;
  server.keepAliveTimeout = 65_000;
  startExportWorkerDaemon();
}

void bootstrap();

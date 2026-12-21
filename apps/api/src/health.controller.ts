import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { AppConfigService } from './config/app-config.service';
import { Public } from './common/public.decorator';
import { StoreService } from './store/store.service';
import { MonitoringService } from './monitoring/monitoring.service';

@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly config: AppConfigService,
    private readonly store: StoreService,
    private readonly monitoring: MonitoringService,
  ) {}

  @Get('metrics')
  metrics() {
    return this.monitoring.getSnapshot();
  }

  @Get('tasks')
  async tasks() {
    const snapshot = await this.store.getTaskQueueSnapshot();
    const workerAgeSeconds = snapshot.workerLastSeenAt
      ? Math.max(
          0,
          Math.round(
            (Date.now() - new Date(snapshot.workerLastSeenAt).getTime()) / 1000,
          ),
        )
      : null;
    const workerOnline =
      workerAgeSeconds !== null && workerAgeSeconds <= 120;
    return {
      status: workerOnline ? 'ok' : 'degraded',
      workerOnline,
      workerAgeSeconds,
      workerLastSeenAt: snapshot.workerLastSeenAt,
      pendingImports: snapshot.importPending,
      pendingExports: snapshot.exportPending,
      runningImports: snapshot.importRunning,
      runningExports: snapshot.exportRunning,
      oldestPendingSeconds: snapshot.oldestPendingSeconds,
      thresholds: {
        workerStaleSeconds: 120,
        pendingAlertSeconds: 300,
        runningAlertSeconds: 900,
      },
    };
  }

  @Get('s0')
  s0() {
    const mode = process.env.S0_NOTIFICATION_MODE ?? 'console';
    const webhookConfigured = Boolean(process.env.S0_WEBHOOK_URL);
    const workerEnabled = process.env.S0_WORKER_ENABLED === 'true';
    return {
      status: mode === 'webhook' && webhookConfigured ? 'ready' : 'degraded',
      mode,
      webhookConfigured,
      workerEnabled,
      realDelivery: mode === 'webhook' && webhookConfigured,
    };
  }

  @Get('ready')
  async ready() {
    try {
      await this.store.listPatients();
      return { status: 'ready', database: 'ok' };
    } catch {
      throw new ServiceUnavailableException('Database is not ready');
    }
  }

  @Get()
  health() {
    return {
      status: 'ok',
      version: '0.1.0',
      tenantId: this.config.tenantId,
      timezone: this.config.timezone,
      organizations: this.config.organizations.length,
      centers: this.config.centers.length,
      time: new Date().toISOString(),
    };
  }
}

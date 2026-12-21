import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { cpus, loadavg } from 'node:os';
import { StoreService } from '../store/store.service';
import { DatabaseStats } from '../store/store.types';
import { heavyTaskSnapshot } from '../common/heavy-task.guard';

export interface MonitoringSnapshot {
  status: 'ok' | 'degraded' | 'starting';
  checkedAt: string | null;
  databaseMs: number | null;
  patients: number | null;
  openAlerts: number | null;
  overdueS0: number | null;
  memoryRssMb: number;
  heapUsedMb: number;
  uptimeSeconds: number;
  loadAverage1m: number;
  cpuPercent: number;
  eventLoopDelayMs: {
    p50: number;
    p95: number;
    p99: number;
    max: number;
  };
  database: DatabaseStats | null;
  activeImports: number;
  activeExports: number;
  error?: string;
}

@Injectable()
export class MonitoringService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MonitoringService.name);
  private timer?: NodeJS.Timeout;
  private startTimer?: NodeJS.Timeout;
  private eventLoop?: ReturnType<typeof monitorEventLoopDelay>;
  private lastCpuUsage = process.cpuUsage();
  private lastCpuAt = Date.now();
  private snapshot: MonitoringSnapshot = {
    status: 'starting',
    checkedAt: null,
    databaseMs: null,
    patients: null,
    openAlerts: null,
    overdueS0: null,
    memoryRssMb: 0,
    heapUsedMb: 0,
    uptimeSeconds: 0,
    loadAverage1m: 0,
    cpuPercent: 0,
    eventLoopDelayMs: { p50: 0, p95: 0, p99: 0, max: 0 },
    database: null,
    activeImports: 0,
    activeExports: 0,
  };

  constructor(private readonly store: StoreService) {}

  onModuleInit() {
    if (process.env.MONITOR_ENABLED === 'false') return;
    this.eventLoop = monitorEventLoopDelay({ resolution: 20 });
    this.eventLoop.enable();
    const configuredInterval = Number(process.env.MONITOR_INTERVAL_MS);
    const interval = Number.isFinite(configuredInterval)
      ? Math.max(60_000, configuredInterval)
      : 300_000;
    this.startTimer = setTimeout(() => void this.runCheck(), 5_000);
    this.startTimer.unref?.();
    this.timer = setInterval(() => void this.runCheck(), interval);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.startTimer) clearTimeout(this.startTimer);
    if (this.timer) clearInterval(this.timer);
    this.eventLoop?.disable();
  }

  getSnapshot(): MonitoringSnapshot {
    const memory = process.memoryUsage();
    const cpu = process.cpuUsage(this.lastCpuUsage);
    const cpuElapsedMs = Math.max(1, Date.now() - this.lastCpuAt);
    this.lastCpuUsage = process.cpuUsage();
    this.lastCpuAt = Date.now();
    const cpuPercent =
      Math.round(((cpu.user + cpu.system) / 1000 / cpuElapsedMs) * 1000) / 10;
    let eventLoopDelayMs = { p50: 0, p95: 0, p99: 0, max: 0 };
    if (this.eventLoop) {
      eventLoopDelayMs = {
        p50: Math.round(this.eventLoop.percentile(50) / 1e6 * 10) / 10,
        p95: Math.round(this.eventLoop.percentile(95) / 1e6 * 10) / 10,
        p99: Math.round(this.eventLoop.percentile(99) / 1e6 * 10) / 10,
        max: Math.round(this.eventLoop.max / 1e6 * 10) / 10,
      };
      this.eventLoop.reset();
    }
    return {
      ...this.snapshot,
      memoryRssMb: Math.round(memory.rss / 1024 / 1024),
      heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
      uptimeSeconds: Math.round(process.uptime()),
      loadAverage1m: Math.round(loadavg()[0] * 100) / 100,
      cpuPercent,
      eventLoopDelayMs,
    };
  }

  async runCheck(): Promise<MonitoringSnapshot> {
    const started = Date.now();
    try {
      const patients = await this.store.listPatients();
      const database = await this.store.databaseStats().catch(() => null);
      const alerts = await this.store.listAlerts();
      const activeAlerts = alerts.filter(
        (item) => item.status !== 'closed' && !item.archivedAt,
      );
      const now = Date.now();
      const overdueS0 = activeAlerts.filter(
        (item) =>
          item.severity === 'S0' &&
          new Date(item.slaDueAt).getTime() < now,
      ).length;
      this.snapshot = {
        status: 'ok',
        checkedAt: new Date().toISOString(),
        databaseMs: Date.now() - started,
        patients: patients.length,
        openAlerts: activeAlerts.length,
        overdueS0,
        memoryRssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
        heapUsedMb: 0,
        uptimeSeconds: Math.round(process.uptime()),
        loadAverage1m: 0,
        cpuPercent: 0,
        eventLoopDelayMs: { p50: 0, p95: 0, p99: 0, max: 0 },
        database,
        ...heavyTaskSnapshot(),
      };
      if (overdueS0 > 0) {
        this.logger.warn(`S0 overdue alerts: ${overdueS0}`);
      }
    } catch (error) {
      this.snapshot = {
        status: 'degraded',
        checkedAt: new Date().toISOString(),
        databaseMs: Date.now() - started,
        patients: null,
        openAlerts: null,
        overdueS0: null,
        memoryRssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
        heapUsedMb: 0,
        uptimeSeconds: Math.round(process.uptime()),
        loadAverage1m: 0,
        cpuPercent: 0,
        eventLoopDelayMs: { p50: 0, p95: 0, p99: 0, max: 0 },
        database: null,
        ...heavyTaskSnapshot(),
        error: error instanceof Error ? error.message : String(error),
      };
      this.logger.error(`monitor check failed: ${this.snapshot.error}`);
    }
    return this.getSnapshot();
  }
}

import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  BadRequestException,
} from '@nestjs/common';

export interface CgmPatientPayload {
  id: string;
  name?: string;
  sex?: string;
  age?: number | null;
  metrics?: Record<string, unknown>;
  conditions?: Array<{ id: string }>;
  vitals?: Record<string, unknown>;
  lifestyle?: Record<string, unknown>;
}

@Injectable()
export class CgmAgentService {
  private readonly logger = new Logger(CgmAgentService.name);
  private readonly baseUrl =
    process.env.CGM_AGENT_URL ?? 'http://cgm-agent:10280';
  private readonly token =
    process.env.CGM_AGENT_TOKEN ?? 'demo-partner-token';

  private async request<T>(
    path: string,
    options: RequestInit = {},
    timeoutMs = 120_000,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...options,
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
          ...(options.headers ?? {}),
        },
        signal: controller.signal,
      });
      const text = await response.text();
      let body: any = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = { message: text.slice(0, 300) };
      }
      if (!response.ok) {
        const message =
          body?.error?.message ?? body?.message ?? `CGM Agent ${response.status}`;
        throw new ServiceUnavailableException(message);
      }
      return body as T;
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      this.logger.warn(
        `CGM Agent request failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw new ServiceUnavailableException(
        'CGM 解读服务暂不可用，请确认本机 Agent 已启动',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  status() {
    return this.request<{
      ok: boolean;
      app: string;
      version: string;
      reports?: number;
    }>('/api/v1/health', { method: 'GET' }, 15_000);
  }

  draft(patient: CgmPatientPayload, cgm: {
    filename: string;
    contentBase64: string;
    unit?: string;
  }) {
    if (!cgm.contentBase64 || !cgm.filename) {
      throw new BadRequestException('请上传 CGM 报告文件');
    }
    if (cgm.contentBase64.length > 35_000_000) {
      throw new BadRequestException('CGM 文件过大，请控制在 25MB 以内');
    }
    return this.request<any>('/api/v1/reports/draft', {
      method: 'POST',
      body: JSON.stringify({
        patient,
        cgm: {
          filename: cgm.filename,
          unit: cgm.unit,
          content_base64: cgm.contentBase64,
        },
        options: { include_kb: true, include_diet: true },
      }),
    });
  }

  submit(reportId: string, comment?: string) {
    return this.request<any>(
      `/api/v1/reports/${encodeURIComponent(reportId)}/submit`,
      {
        method: 'POST',
        body: JSON.stringify({ comment: comment ?? '合作方已核对患者身份与报告' }),
      },
    );
  }

  meta() {
    return this.request<any>('/api/v1/meta', { method: 'GET' }, 30_000);
  }

  searchKb(kb: 'chronic' | 'lifestyle' | 'exercise' | 'diet', q: string) {
    return this.request<any>(
      `/api/v1/kb/search?kb=${encodeURIComponent(kb)}&q=${encodeURIComponent(q)}&limit=10`,
      { method: 'GET' },
      30_000,
    );
  }

  queue(status?: string) {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.request<any>(`/api/v1/queue${query}`, { method: 'GET' }, 30_000);
  }

  getReport(reportId: string) {
    return this.request<any>(
      `/api/v1/reports/${encodeURIComponent(reportId)}`,
      { method: 'GET' },
    );
  }
}

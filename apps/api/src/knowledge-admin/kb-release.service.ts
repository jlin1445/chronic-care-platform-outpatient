import { Injectable, Logger, UnprocessableEntityException } from '@nestjs/common';

@Injectable()
export class KbReleaseService {
  private readonly logger = new Logger(KbReleaseService.name);
  private readonly baseUrl =
    process.env.KB_RELEASE_URL ?? 'http://kb-release:10400';
  private readonly token =
    process.env.KB_RELEASE_TOKEN ?? 'demo-kb-release-token';

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'X-KB-Release-Token': this.token,
        ...(options.headers ?? {}),
      },
      signal: AbortSignal.timeout(120_000),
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
        body?.error?.message ?? body?.message ?? `版本仓库 ${response.status}`;
      throw new Error(message);
    }
    return body as T;
  }

  health() {
    return this.request<any>('/health');
  }

  list() {
    return this.request<any>('/v1/releases');
  }

  get(releaseId: string) {
    return this.request<any>(`/v1/releases/${encodeURIComponent(releaseId)}`);
  }

  async upload(input: {
    asset: string;
    version: string;
    filename: string;
    contentBase64: string;
    notes?: string;
    createdBy?: string;
  }) {
    this.logger.log(`stage ${input.asset} ${input.version}`);
    try {
      return await this.request<any>('/v1/releases', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    } catch (error) {
      throw new UnprocessableEntityException(
        error instanceof Error ? error.message : '候选文件校验失败',
      );
    }
  }
}

import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class KbActivationService {
  private readonly logger = new Logger(KbActivationService.name);
  private readonly baseUrl =
    process.env.KB_ACTIVATOR_URL ?? 'http://kb-activator:10401';
  private readonly token =
    process.env.KB_ACTIVATOR_TOKEN ?? 'demo-kb-activator-token';

  async rollback(backup: string) {
    const response = await fetch(`${this.baseUrl}/v1/rollback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-KB-Activator-Token': this.token,
      },
      body: JSON.stringify({ backup }),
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
      throw new Error(
        body?.error?.message ?? body?.message ?? `回滚服务 ${response.status}`,
      );
    }
    return body;
  }

  async routerStatus() {
    const response = await fetch(
      process.env.KB_ROUTER_URL ?? 'http://kb-service:10300/__router/status',
      { signal: AbortSignal.timeout(10_000) },
    );
    if (!response.ok) {
      throw new Error(`蓝绿路由状态 ${response.status}`);
    }
    return response.json();
  }

  async rollbackCgm(asset: string, backup: string) {
    const response = await fetch(`${this.baseUrl}/v1/cgm/rollback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-KB-Activator-Token': this.token,
      },
      body: JSON.stringify({ asset, backup }),
      signal: AbortSignal.timeout(180_000),
    });
    const text = await response.text();
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { message: text.slice(0, 300) };
    }
    if (!response.ok) {
      throw new Error(
        body?.error?.message ?? body?.message ?? `CGM 回滚服务 ${response.status}`,
      );
    }
    return body;
  }

  async activateCgm(asset: string, relativePath: string) {
    const response = await fetch(`${this.baseUrl}/v1/cgm/activate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-KB-Activator-Token': this.token,
      },
      body: JSON.stringify({ asset, relativePath }),
      signal: AbortSignal.timeout(180_000),
    });
    const text = await response.text();
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { message: text.slice(0, 300) };
    }
    if (!response.ok) {
      throw new Error(
        body?.error?.message ?? body?.message ?? `CGM 激活服务 ${response.status}`,
      );
    }
    return body;
  }

  async getCgmLlm() {
    const response = await fetch(`${this.baseUrl}/v1/cgm/llm`, {
      headers: { 'X-KB-Activator-Token': this.token },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`CGM LLM 配置读取失败 ${response.status}`);
    return response.json();
  }

  async setCgmLlm(input: {
    provider: string;
    baseUrl?: string;
    model?: string;
    apiKey?: string;
    enabled?: boolean;
  }) {
    const response = await fetch(`${this.baseUrl}/v1/cgm/llm`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-KB-Activator-Token': this.token,
      },
      body: JSON.stringify(input),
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
      throw new Error(body?.error?.message ?? body?.message ?? `CGM LLM 配置失败 ${response.status}`);
    }
    return body;
  }

  async setTraffic(greenPercent: number) {
    const response = await fetch(`${this.baseUrl}/v1/route`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-KB-Activator-Token': this.token,
      },
      body: JSON.stringify({ greenPercent }),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await response.text();
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { message: text.slice(0, 300) };
    }
    if (!response.ok) {
      throw new Error(
        body?.error?.message ?? body?.message ?? `灰度服务 ${response.status}`,
      );
    }
    return body;
  }

  async activate(asset: string, relativePath: string) {
    const response = await fetch(`${this.baseUrl}/v1/activate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-KB-Activator-Token': this.token,
      },
      body: JSON.stringify({ asset, relativePath }),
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
      throw new Error(
        body?.error?.message ?? body?.message ?? `激活服务 ${response.status}`,
      );
    }
    this.logger.log(`activated ${asset} ${relativePath}`);
    return body;
  }
}

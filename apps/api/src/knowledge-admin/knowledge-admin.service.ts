import { CgmAgentService } from '../partner/cgm-agent.service';
import { AuthUser } from '../common/auth.types';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { StoreService } from '../store/store.service';
import { KbReleaseService } from './kb-release.service';
import { KbActivationService } from './kb-activation.service';

interface KbMeta {
  contentVersion?: string;
  schemaVersion?: string;
  lastImportAt?: string;
  diseases?: number;
  topics?: number;
  entries?: number;
}

@Injectable()
export class KnowledgeAdminService {
  constructor(
    private readonly cgm: CgmAgentService,
    private readonly store: StoreService,
    private readonly releaseStore: KbReleaseService,
    private readonly activator: KbActivationService,
  ) {}

  private readonly logger = new Logger(KnowledgeAdminService.name);
  private readonly kbBase =
    process.env.KB_SERVICE_URL ?? 'http://kb-service:10300';
  private readonly kbToken = process.env.KB_INTERNAL_TOKEN ?? '';

  private async kb<T>(path: string): Promise<T | null> {
    try {
      const response = await fetch(`${this.kbBase}${path}`, {
        headers: this.kbToken
          ? { 'X-Internal-Token': this.kbToken }
          : undefined,
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) return null;
      return (await response.json()) as T;
    } catch (error) {
      this.logger.warn(
        `KB request failed ${path}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  async overview() {
    const [health, chronicMeta, lifestyleMeta, cgmMeta, cgmQueue] =
      await Promise.all([
        this.kb<any>('/health'),
        this.kb<any>('/v1/knowledge/meta'),
        this.kb<any>('/v1/lifestyle/meta'),
        this.cgmMetaSafe(),
        this.cgmQueueSafe(),
      ]);
    const cgmKb = cgmMeta?.kb?.status ?? [];
    const kb = (name: string) =>
      cgmKb.find((item: any) => item.kb === name) ?? null;
    return {
      checkedAt: new Date().toISOString(),
      assets: [
        {
          key: 'chronic',
          label: '慢病知识库',
          role: '36 个病种 × 20 章节',
          status: chronicMeta ? 'online' : health ? 'degraded' : 'offline',
          version:
            chronicMeta?.data?.contentVersion ??
            health?.meta?.contentVersion ??
            null,
          count:
            chronicMeta?.data?.diseases ??
            chronicMeta?.data?.entries ??
            null,
          detail: chronicMeta?.data?.lastImportAt ?? null,
          action: 'kb-service',
        },
        {
          key: 'lifestyle',
          label: '生活方式医学知识库',
          role: '24 个专题 × 24 章节',
          status: lifestyleMeta ? 'online' : kb('lifestyle')?.available ? 'online' : 'offline',
          version:
            lifestyleMeta?.data?.contentVersion ??
            kb('lifestyle')?.version ??
            null,
          count: lifestyleMeta?.data?.topics ?? kb('lifestyle')?.entries ?? null,
          detail: kb('lifestyle')?.mode ?? null,
          action: 'kb-service',
        },
        {
          key: 'exercise',
          label: '运动康复知识库',
          role: '26 个专题 + 283 个动作',
          status: kb('exercise')?.available ? 'online' : 'offline',
          version: kb('exercise')?.version ?? null,
          count: kb('exercise')?.entries ?? null,
          detail: kb('exercise')?.mode ?? null,
          action: 'cgm-agent',
        },
        {
          key: 'diet',
          label: '中国膳食知识库',
          role: '食物、嘌呤/GI、交换份、疾病处方',
          status: kb('diet')?.available ? 'online' : health?.diet ? 'online' : 'offline',
          version: kb('diet')?.version ?? null,
          count: kb('diet')?.entries ?? null,
          detail: kb('diet')?.mode ?? health?.diet ?? null,
          action: 'cgm-agent / kb-service',
        },
        {
          key: 'cgm',
          label: 'CGM 解读与健康建议 Agent',
          role: '报告草稿、规则引擎、医护审核',
          status: cgmMeta ? 'online' : 'offline',
          version: cgmMeta?.version ?? null,
          count: cgmMeta?.rules?.cgm?.rule_count ?? null,
          detail: cgmMeta
            ? `规则 ${cgmMeta.rules?.cgm?.version ?? '-'} / 生活方式 ${cgmMeta.rules?.lifestyle?.version ?? '-'}`
            : null,
          action: 'cgm-agent',
        },
      ],
      cgm: {
        version: cgmMeta?.version ?? null,
        llmEnabled: cgmMeta?.llm?.enabled ?? false,
        pending: cgmQueue?.items?.length ?? 0,
        reports: cgmQueue?.items ?? [],
        kbStatus: cgmKb,
      },
      kbService: health,
    };
  }

  private async cgmMetaSafe() {
    try {
      return await this.cgm.meta();
    } catch {
      return null;
    }
  }

  private async cgmQueueSafe() {
    try {
      return await this.cgm.queue();
    } catch {
      return { items: [] };
    }
  }

  async search(source: string, q: string) {
    const query = String(q ?? '').trim();
    if (!query) return { source, query, total: 0, items: [] };
    const normalized = ['chronic', 'lifestyle', 'exercise', 'diet'].includes(source)
      ? (source as 'chronic' | 'lifestyle' | 'exercise' | 'diet')
      : 'chronic';
    const cgm = await this.cgm.searchKb(normalized, query);
    return {
      source: normalized,
      query,
      total: cgm?.total ?? 0,
      items: (cgm?.items ?? []).map((item: any) => ({
        ...item,
        source: normalized,
        title:
          item.title ??
          item.entry_name ??
          item.topic_name ??
          item.section_title,
      })),
    };
  }

  async releaseServiceHealth() {
    try {
      return { ok: true, ...(await this.releaseStore.health()) };
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof Error ? error.message : '版本仓库不可用',
      };
    }
  }

  async artifacts() {
    return this.releaseStore.list();
  }

  async uploadArtifact(user: AuthUser, body: any) {
    const asset = String(body?.asset ?? '').trim();
    const version = String(body?.version ?? '').trim();
    const filename = String(body?.filename ?? '').trim();
    const contentBase64 = String(body?.contentBase64 ?? '');
    if (!asset || !version || !filename || !contentBase64) {
      throw new BadRequestException('资产、版本、文件和内容必填');
    }
    const result = await this.releaseStore.upload({
      asset,
      version,
      filename,
      contentBase64,
      notes: String(body?.notes ?? ''),
      createdBy: user.userId,
    });
    const release = result.release;
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.release.stage',
      resourceType: 'knowledge_release',
      purpose: 'admin',
      result: 'success',
      reason: JSON.stringify({
        releaseId: release.id,
        artifactId: release.id,
        asset: release.asset,
        version: release.version,
        checksum: release.sha256,
        notes: release.notes,
        status: 'staged',
        size: release.size,
      }),
    });
    return { ok: true, release };
  }

  async quality() {
    const data = await this.overview();
    const checks: Array<{
      name: string;
      status: 'ok' | 'warn' | 'bad';
      detail: string;
    }> = [];
    const asset = (key: string) =>
      data.assets.find((item: any) => item.key === key);
    for (const key of ['chronic', 'lifestyle', 'exercise', 'diet']) {
      const item: any = asset(key);
      checks.push({
        name: `${item?.label ?? key} 可用性`,
        status: item?.status === 'online' ? 'ok' : 'bad',
        detail: item?.status === 'online' ? `${item.count ?? '-'} 条，版本 ${item.version ?? '-'}` : '服务不可用或元数据缺失',
      });
    }
    const cgm: any = asset('cgm');
    checks.push({
      name: 'CGM Agent 可用性',
      status: cgm?.status === 'online' ? 'ok' : 'bad',
      detail: cgm?.status === 'online' ? `v${cgm.version}，规则 ${cgm.count ?? '-'} 条` : 'Agent 不可用',
    });
    const cgmMeta = await this.cgmMetaSafe();
    const rules = cgmMeta?.rules ?? {};
    for (const key of ['cgm', 'lifestyle']) {
      const rule = rules[key];
      if (!rule) continue;
      const reviewed = rule.reviewed_by ?? '未标注审核人';
      const asOf = rule.guideline_as_of ?? '未标注依据日期';
      checks.push({
        name: `${key === 'cgm' ? 'CGM' : '生活方式'}规则版本`,
        status: rule.version ? 'ok' : 'warn',
        detail: `${rule.version ?? '未标注'} · ${reviewed} · ${asOf}`,
      });
    }
    return {
      checkedAt: data.checkedAt,
      checks,
      assets: data.assets,
      cgm: data.cgm,
      summary: {
        online: checks.filter((item) => item.status === 'ok').length,
        warn: checks.filter((item) => item.status === 'warn').length,
        bad: checks.filter((item) => item.status === 'bad').length,
      },
    };
  }

  private releaseFromAudit(entry: any) {
    let reason: any = {};
    try {
      reason = entry.reason ? JSON.parse(entry.reason) : {};
    } catch {
      reason = { notes: entry.reason };
    }
    return {
      id: entry.id,
      asset: reason.asset ?? 'unknown',
      version: reason.version ?? '',
      checksum: reason.checksum ?? '',
      notes: reason.notes ?? '',
      status: reason.status ?? 'staged',
      releaseId: reason.releaseId ?? entry.id,
      artifactId: reason.artifactId ?? null,
      backup: reason.backup ?? null,
      actorId: entry.actorId,
      occurredAt: entry.occurredAt,
    };
  }

  async releases() {
    const page = await this.store.queryAudit({ limit: 500 });
    const events = (page?.items ?? [])
      .filter((entry: any) =>
        String(entry.action ?? '').startsWith('knowledge.release.'),
      )
      .map((entry: any) => this.releaseFromAudit(entry));
    const grouped = new Map<string, any>();
    for (const event of events) {
      const current = grouped.get(event.releaseId);
      if (!current) {
        grouped.set(event.releaseId, { ...event });
      } else {
        if (event.asset && event.asset !== 'unknown') current.asset = event.asset;
        if (event.version) current.version = event.version;
        if (event.checksum) current.checksum = event.checksum;
        if (event.artifactId) current.artifactId = event.artifactId;
        if (event.backup) current.backup = event.backup;
        if (event.notes) current.notes = event.notes;
        if (new Date(event.occurredAt) >= new Date(current.occurredAt)) {
          current.status = event.status;
          current.occurredAt = event.occurredAt;
          current.actorId = event.actorId;
        }
      }
    }
    return { items: [...grouped.values()] };
  }

  async preflightArtifact(releaseId: string) {
    const artifact = (await this.releaseStore.get(releaseId)).release;
    if (!artifact) throw new BadRequestException('候选版本不存在');
    const overview = await this.overview();
    const current =
      overview.assets.find((item: any) => item.key === artifact.asset) ??
      (String(artifact.asset).startsWith('cgm-')
        ? overview.assets.find((item: any) => item.key === 'cgm')
        : undefined);
    const counts = artifact.validation?.counts ?? {};
    const count = Number(
      counts.diseases ??
        counts.topics ??
        counts.topic_sections ??
        Object.values(counts)[0] ??
        0,
    );
    const checks = [
      {
        name: '文件完整性',
        ok: artifact.validation?.integrity === 'ok' || ['json', 'archive'].includes(artifact.validation?.kind),
        detail: artifact.validation?.kind === 'archive' ? `ZIP ${artifact.validation.files} 个文件` : `integrity=${artifact.validation?.integrity ?? artifact.validation?.kind ?? '-'}`,
      },
      {
        name: '资产类型',
        ok: ['chronic', 'lifestyle', 'exercise', 'diet', 'cgm-rules', 'cgm-config'].includes(artifact.asset),
        detail: artifact.asset,
      },
      {
        name: '候选条数',
        ok: ['json', 'archive'].includes(artifact.validation?.kind) || count > 0,
        detail:
          ['json', 'archive'].includes(artifact.validation?.kind)
            ? '结构化校验通过'
            : count
              ? `${count} 条`
              : '未识别条数',
      },
      {
        name: '版本差异',
        ok: true,
        detail:
          current?.version === artifact.version
            ? `与当前版本相同：${artifact.version}`
            : `当前 ${current?.version ?? '-'} → 候选 ${artifact.version}`,
      },
      {
        name: '校验和',
        ok: Boolean(artifact.sha256),
        detail: artifact.sha256 ? `${artifact.sha256.slice(0, 20)}…` : '缺失',
      },
      {
        name: '审阅有效期',
        ok: !artifact.validation?.meta?.review_due ||
          new Date(artifact.validation.meta.review_due).getTime() >= Date.now(),
        detail: artifact.validation?.meta?.review_due
          ? `review_due=${artifact.validation.meta.review_due}`
          : '未标注审阅有效期',
      },
      {
        name: '当前服务',
        ok: current?.status === 'online',
        detail: `${current?.label ?? artifact.asset}：${current?.status ?? '未知'}`,
      },
    ];
    return {
      releaseId,
      asset: artifact.asset,
      candidate: {
        version: artifact.version,
        size: artifact.size,
        sha256: artifact.sha256,
        counts,
        validation: artifact.validation,
      },
      current: current
        ? { version: current.version, count: current.count, status: current.status }
        : null,
      checks,
      ready: checks.every((check) => check.ok),
    };
  }

  async rollbackCgmArtifact(user: AuthUser, releaseId: string) {
    const list = await this.releases();
    const item = list.items.find((entry: any) => entry.releaseId === releaseId);
    if (!item || !['exercise', 'diet', 'cgm-rules', 'cgm-config'].includes(item.asset)) {
      throw new BadRequestException('不是可回滚的 CGM 资产');
    }
    if (!item.backup) {
      throw new BadRequestException('该发布记录没有 CGM 备份');
    }
    const result = await this.activator.rollbackCgm(item.asset, item.backup);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.release.rolled_back',
      resourceType: 'knowledge_release',
      purpose: 'admin',
      result: 'success',
      reason: JSON.stringify({
        releaseId,
        status: 'rolled_back',
        notes: `CGM 恢复备份 ${item.backup}`,
        backup: item.backup,
      }),
    });
    return { ok: true, ...result };
  }

  async activateCgmArtifact(user: AuthUser, releaseId: string) {
    const artifact = (await this.releaseStore.get(releaseId)).release;
    if (!artifact) throw new BadRequestException('候选版本不存在');
    if (!['exercise', 'diet', 'cgm-rules', 'cgm-config'].includes(artifact.asset)) {
      throw new BadRequestException('CGM 试点仅支持 exercise/diet/cgm-rules/cgm-config');
    }
    const list = await this.releases();
    const ledger = list.items.find((item: any) => item.releaseId === releaseId);
    if (ledger?.status !== 'approved') {
      throw new BadRequestException('候选版本尚未批准，不能激活');
    }
    const preflight = await this.preflightArtifact(releaseId);
    if (!preflight.ready) {
      throw new BadRequestException(
        `发布预检未通过：${preflight.checks
          .filter((check: any) => !check.ok)
          .map((check: any) => check.name)
          .join('、')}`,
      );
    }
    const fullPath =
      artifact.relativePath ??
      `${artifact.asset}/${artifact.version}-${artifact.id}/${artifact.filename}`;
    const relativePath = fullPath.startsWith(`${artifact.asset}/`)
      ? fullPath.slice(artifact.asset.length + 1)
      : fullPath;
    const result = await this.activator.activateCgm(artifact.asset, relativePath);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.release.published',
      resourceType: 'knowledge_release',
      purpose: 'admin',
      result: 'success',
      reason: JSON.stringify({
        releaseId,
        status: 'published',
        notes: `CGM 激活成功；备份 ${result.backup ?? ''}`,
        backup: result.backup,
      }),
    });
    return { ok: true, ...result };
  }

  async activateArtifact(user: AuthUser, releaseId: string) {
    const artifact = (await this.releaseStore.get(releaseId)).release;
    if (!artifact) throw new BadRequestException('候选版本不存在');
    if (!['chronic', 'lifestyle'].includes(artifact.asset)) {
      throw new BadRequestException('当前试点仅支持激活慢病/生活方式知识库');
    }
    const list = await this.releases();
    const ledger = list.items.find((item: any) => item.releaseId === releaseId);
    if (ledger?.status !== 'approved') {
      throw new BadRequestException('候选版本尚未批准，不能激活');
    }
    const preflight = await this.preflightArtifact(releaseId);
    if (!preflight.ready) {
      throw new BadRequestException(
        `发布预检未通过：${preflight.checks
          .filter((check: any) => !check.ok)
          .map((check: any) => check.name)
          .join('、')}`,
      );
    }
    const fullPath =
      artifact.relativePath ??
      `${artifact.asset}/${artifact.version}-${artifact.id}/${artifact.filename}`;
    const relativePath = fullPath.startsWith(`${artifact.asset}/`)
      ? fullPath.slice(artifact.asset.length + 1)
      : fullPath;
    const result = await this.activator.activate(artifact.asset, relativePath);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.release.published',
      resourceType: 'knowledge_release',
      purpose: 'admin',
      result: 'success',
      reason: JSON.stringify({
        releaseId,
        status: 'published',
        notes: `激活成功；备份 ${result.backup ?? ''}`,
        backup: result.backup,
      }),
    });
    return { ok: true, ...result };
  }

  async routerStatus() {
    try {
      return { ok: true, ...(await this.activator.routerStatus()) };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : '蓝绿路由状态不可用',
      };
    }
  }

  async getCgmLlm() {
    try {
      return { ok: true, ...(await this.activator.getCgmLlm()) };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : 'CGM LLM 配置不可用',
      };
    }
  }

  async setCgmLlm(user: AuthUser, body: any) {
    const provider = String(body?.provider ?? 'deepseek');
    const result = await this.activator.setCgmLlm({
      provider,
      baseUrl: body?.baseUrl ? String(body.baseUrl) : undefined,
      model: body?.model ? String(body.model) : undefined,
      apiKey: body?.apiKey ? String(body.apiKey) : undefined,
      enabled: Boolean(body?.enabled),
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'cgm.llm.config',
      resourceType: 'cgm_agent',
      purpose: 'admin',
      result: 'success',
      reason: JSON.stringify({
        provider,
        enabled: Boolean(body?.enabled),
        model: body?.model ?? null,
      }),
    });
    return { ok: true, ...result };
  }

  async setTraffic(user: AuthUser, greenPercent: number) {
    if (![0, 10, 50, 100].includes(greenPercent)) {
      throw new BadRequestException('仅支持 0 / 10 / 50 / 100 灰度比例');
    }
    const result = await this.activator.setTraffic(greenPercent);
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.release.traffic',
      resourceType: 'knowledge_release',
      purpose: 'admin',
      result: 'success',
      reason: JSON.stringify({ greenPercent }),
    });
    return result;
  }

  async rollbackArtifact(user: AuthUser, releaseId: string) {
    const list = await this.releases();
    const item = list.items.find((entry: any) => entry.releaseId === releaseId);
    if (!['chronic', 'lifestyle'].includes(item?.asset)) {
      throw new BadRequestException('当前试点仅支持回滚慢病/生活方式知识库');
    }
    const result = await this.activator.rollback(item?.backup ?? '');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.release.rolled_back',
      resourceType: 'knowledge_release',
      purpose: 'admin',
      result: 'success',
      reason: JSON.stringify({
        releaseId,
        status: 'rolled_back',
        notes: item.backup ? `恢复备份 ${item.backup}` : '蓝绿路由切回蓝实例',
        backup: item.backup,
      }),
    });
    return { ok: true, ...result };
  }

  async stageRelease(user: AuthUser, body: any) {
    const asset = String(body?.asset ?? '').trim();
    const version = String(body?.version ?? '').trim();
    if (!asset || !version) throw new BadRequestException('资产和版本号必填');
    const releaseId = `kr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const reason = JSON.stringify({
      releaseId,
      asset,
      version,
      checksum: String(body?.checksum ?? '').trim(),
      notes: String(body?.notes ?? '').trim(),
      status: 'staged',
    });
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.release.stage',
      resourceType: 'knowledge_release',
      purpose: 'admin',
      result: 'success',
      reason,
    });
    return { ok: true, releaseId };
  }

  async approveRelease(user: AuthUser, releaseId: string, notes?: string) {
    if (!releaseId) throw new BadRequestException('候选版本不能为空');
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: 'knowledge.release.approve',
      resourceType: 'knowledge_release',
      purpose: 'admin',
      result: 'success',
      reason: JSON.stringify({
        releaseId,
        status: 'approved',
        notes: notes ?? '',
      }),
    });
    return { ok: true };
  }

  async recordRelease(user: AuthUser, releaseId: string, status: 'published' | 'rolled_back', notes?: string) {
    await this.store.addAudit({
      tenantId: 'guangzhou-tianhe',
      actorId: user.userId,
      actorRole: user.role,
      action: `knowledge.release.${status}`,
      resourceType: 'knowledge_release',
      purpose: 'admin',
      result: 'success',
      reason: JSON.stringify({ releaseId, status, notes: notes ?? '' }),
    });
    return { ok: true };
  }

  async cgmDetail() {
    const [meta, queue] = await Promise.all([
      this.cgm.meta(),
      this.cgm.queue().catch(() => ({ items: [] })),
    ]);
    const items = queue?.items ?? [];
    return {
      version: meta?.version ?? null,
      tenant: meta?.tenant ?? null,
      timezone: meta?.timezone ?? null,
      llm: meta?.llm ?? null,
      rules: meta?.rules ?? null,
      kb: meta?.kb ?? null,
      queue: {
        total: items.length,
        draft: items.filter((item: any) => item.status === 'draft').length,
        submitted: items.filter((item: any) => item.status === 'submitted').length,
        inReview: items.filter((item: any) => item.status === 'in_review').length,
        approved: items.filter((item: any) => item.status === 'approved').length,
      },
      items: items.slice(0, 10),
    };
  }

  async cgmQueue() {
    return this.cgm.queue();
  }

  async cgmReports() {
    return this.cgm.queue();
  }
}

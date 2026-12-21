import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import PDFDocument from 'pdfkit';

export interface ConsentReceiptPdfInput {
  receiptId: string;
  patientName: string;
  patientId: string;
  recipientOrgName?: string;
  purpose: string;
  dataScopes: string[];
  version: string;
  grantedAt: string;
  expiresAt?: string;
  revokedAt?: string;
}

const SCOPE_LABELS: Record<string, string> = {
  all: '全部健康数据',
  profile: '基础档案',
  vitals: '体征（血压/血糖/体重）',
  medications: '用药',
  labs: '检验',
  documents: '医疗文书',
  alerts: '预警',
  followups: '随访与照护计划',
  referrals: '转诊',
};

const PURPOSE_LABELS: Record<string, string> = {
  care: '诊疗',
  referral: '转诊',
  partner_service: '第三方健康服务',
  analytics: '统计分析',
};

function fontPath(): string {
  const candidates = [
    process.env.TRANSFER_PDF_FONT,
    resolve(process.cwd(), 'assets/NotoSansSC-Regular.otf'),
    resolve(__dirname, '../../assets/NotoSansSC-Regular.otf'),
  ].filter(Boolean) as string[];
  const found = candidates.find((item) => existsSync(item));
  if (!found) throw new Error('CJK PDF font not found');
  return found;
}

function dateText(value?: string): string {
  if (!value) return '长期有效';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export async function renderConsentReceiptPdf(
  input: ConsentReceiptPdfInput,
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 54,
    info: {
      Title: '患者授权凭证',
      Author: '顺心健康慢病协同管理平台',
      Subject: input.receiptId,
    },
  });
  doc.registerFont('NotoSC', fontPath());
  doc.font('NotoSC');
  const chunks: Buffer[] = [];
  const finished = new Promise<Buffer>((resolvePromise, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolvePromise(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const teal = '#0f766e';
  const ink = '#0f172a';
  const muted = '#64748b';
  const line = '#cbd5e1';
  const status = input.revokedAt
    ? '已撤回'
    : input.expiresAt && new Date(input.expiresAt).getTime() <= Date.now()
      ? '已过期'
      : '有效';

  doc.fontSize(10).fillColor(teal).text('顺心健康  ·  慢病协同管理平台');
  doc.moveDown(0.5);
  doc.fontSize(22).fillColor(ink).text('患者授权凭证');
  doc.fontSize(9).fillColor(muted).text(`凭证编号：${input.receiptId}`);
  doc.fontSize(9).fillColor(muted).text(`状态：${status}`);
  doc.moveDown(0.8);
  doc.moveTo(54, doc.y).lineTo(541, doc.y).strokeColor(line).stroke();
  doc.moveDown(0.8);

  const rows: Array<[string, string]> = [
    ['患者', input.patientName],
    ['患者编号', input.patientId],
    ['接收机构', input.recipientOrgName ?? '当前医护团队'],
    ['授权目的', PURPOSE_LABELS[input.purpose] ?? input.purpose],
    [
      '数据范围',
      input.dataScopes
        .map((scope) => SCOPE_LABELS[scope] ?? scope)
        .join('、') || '未指定',
    ],
    ['授权时间', dateText(input.grantedAt)],
    ['有效期至', dateText(input.expiresAt)],
    ['撤回时间', input.revokedAt ? dateText(input.revokedAt) : '未撤回'],
    ['同意文本版本', input.version],
  ];
  for (const [label, value] of rows) {
    const y = doc.y;
    doc.fontSize(10).fillColor(muted).text(label, 54, y, { width: 100 });
    doc.fontSize(11).fillColor(ink).text(value, 160, y, { width: 380 });
    doc.moveDown(0.55);
  }

  doc.moveDown(0.8);
  doc
    .fontSize(9)
    .fillColor(muted)
    .text(
      '本凭证由患者本人在平台内授权生成，用于向上述接收机构提供指定范围的健康数据。' +
        '患者可随时在平台撤回授权；撤回后关联共管授权自动失效。' +
        '法定病历保存义务不因撤回而免除。',
      { width: 487, lineGap: 3 },
    );
  doc.moveDown(0.8);
  const digest = createHash('sha256')
    .update(
      JSON.stringify({
        id: input.receiptId,
        patientId: input.patientId,
        recipientOrgName: input.recipientOrgName,
        dataScopes: input.dataScopes,
        grantedAt: input.grantedAt,
        expiresAt: input.expiresAt,
        version: input.version,
      }),
    )
    .digest('hex');
  doc.fontSize(8).fillColor(muted).text(`凭证摘要：${digest}`, {
    width: 487,
  });
  doc.moveDown(1);
  doc.moveTo(54, doc.y).lineTo(541, doc.y).strokeColor(line).stroke();
  doc.moveDown(0.4);
  doc.fontSize(8).fillColor(muted).text(
    `生成时间：${dateText(new Date().toISOString())}  ·  顺心健康慢病协同管理平台`,
    { align: 'center', width: 487 },
  );
  doc.moveDown(0.2);
  doc.text('慢病管理系统基于浙江大学CN112397173 A专利架构进行研发', {
    align: 'center',
    width: 487,
  });
  doc.end();
  return finished;
}

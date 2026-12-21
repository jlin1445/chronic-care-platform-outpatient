import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import PDFDocument from 'pdfkit';

export interface HandoverPdfInput {
  patientName: string;
  patientId: string;
  diseases: string[];
  fromOrgName?: string | null;
  toOrgName?: string | null;
  acceptedAt?: string;
  followUpType?: string;
  followUpOutcome?: string;
  followUpCompletedAt?: string;
  assessment?: string;
  planChanges?: string;
  nextAt?: string;
  signedAt?: string;
  signedByName?: string;
  status: 'draft' | 'signed';
}

const TYPE_LABELS: Record<string, string> = {
  phone: '电话',
  video: '视频',
  clinic: '门诊',
  home: '家庭',
  message: '消息',
};

const OUTCOME_LABELS: Record<string, string> = {
  completed: '已完成',
  declined: '患者拒绝',
  unable_to_contact: '无法联系',
};

function formatDateTime(value?: string): string {
  if (!value) return '—';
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

export async function renderHandoverPdf(input: HandoverPdfInput): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 50,
    info: {
      Title: '转机构交接小结',
      Author: '顺心健康慢病协同管理平台',
      Subject: `${input.patientName} 转机构交接小结`,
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

  doc.fontSize(10).fillColor(teal).text('顺心健康  ·  慢病协同管理平台');
  doc.moveDown(0.5);
  doc.fontSize(22).fillColor(ink).text('转机构交接小结');
  doc.moveDown(0.25);
  doc.fontSize(9).fillColor(muted).text(`生成时间：${formatDateTime(new Date().toISOString())}`);
  doc.moveDown(0.6);

  const statusText =
    input.status === 'signed'
      ? `已签名 · ${input.signedByName ?? '医护'} · ${formatDateTime(input.signedAt)}`
      : '草稿（未签名）';
  doc
    .fontSize(10)
    .fillColor(input.status === 'signed' ? teal : '#b45309')
    .text(statusText);
  doc.moveDown(0.8);

  const rows: Array<[string, string]> = [
    ['患者', input.patientName],
    ['患者编号', input.patientId],
    ['疾病', input.diseases.join('、') || '未记录'],
    ['原机构', input.fromOrgName ?? '—'],
    ['新机构', input.toOrgName ?? '—'],
    ['接收时间', formatDateTime(input.acceptedAt)],
    [
      '首次随访',
      `${TYPE_LABELS[input.followUpType ?? ''] ?? '未记录'} · ${
        OUTCOME_LABELS[input.followUpOutcome ?? ''] ?? '未记录'
      }`,
    ],
    ['首访完成', formatDateTime(input.followUpCompletedAt)],
    ['评估', input.assessment || '未填写'],
    ['计划调整', input.planChanges || '未填写'],
    ['下次随访', formatDateTime(input.nextAt)],
  ];

  const labelWidth = 105;
  const valueWidth = 390;
  for (const [label, value] of rows) {
    const startY = doc.y;
    doc
      .fontSize(9.5)
      .fillColor('#334155')
      .text(label, 50, startY, { width: labelWidth });
    const labelHeight = doc.heightOfString(label, { width: labelWidth });
    doc
      .fontSize(9.5)
      .fillColor(ink)
      .text(value, 50 + labelWidth, startY, {
        width: valueWidth,
        lineGap: 2,
      });
    const valueHeight = doc.heightOfString(value, { width: valueWidth, lineGap: 2 });
    const rowHeight = Math.max(labelHeight, valueHeight) + 14;
    if (doc.y < startY + rowHeight) doc.y = startY + rowHeight;
    doc
      .moveTo(50, doc.y)
      .lineTo(545, doc.y)
      .strokeColor(line)
      .lineWidth(0.5)
      .stroke();
    doc.moveDown(0.5);
  }

  doc.moveDown(1);
  doc
    .fontSize(8)
    .fillColor(muted)
    .text(
      '本文件由顺心健康慢病协同管理平台生成；签名信息以系统记录为准。',
      { width: 495 },
    );
  doc.text(
    '本小结仅用于转机构交接，不替代原始病历、检验报告或医生面诊记录。',
    { width: 495 },
  );
  doc.moveDown(0.3);
  doc.text('慢病管理系统基于浙江大学CN112397173 A专利架构进行研发', {
    width: 495,
  });
  doc.end();
  return finished;
}

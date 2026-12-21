import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import PDFDocument from 'pdfkit';
import SVGtoPDF from 'svg-to-pdfkit';
import { strToU8, zipSync } from 'fflate';

export interface OnCallExportShift {
  userName: string;
  role: string;
  weekdays: string;
  startMinute: number;
  endMinute: number;
}

export interface OnCallExportInput {
  organizationName: string;
  shifts: OnCallExportShift[];
  weekStart?: string;
  holidays?: Array<{
    date: string;
    name: string;
    kind: 'holiday' | 'workday';
  }>;
  logo?: Buffer;
  logoMimeType?: string;
  generatedAt?: Date;
}

const ROLE_LABELS: Record<string, string> = {
  gp: '全科医师',
  specialist: '专科医师',
  org_admin: '机构管理员',
};

const DAY_LABELS: Record<string, string> = {
  '1': '周一',
  '2': '周二',
  '3': '周三',
  '4': '周四',
  '5': '周五',
  '6': '周六',
  '7': '周日',
};

function timeText(minutes: number): string {
  const value = Math.max(0, Math.min(1440, minutes));
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(
    value % 60,
  ).padStart(2, '0')}`;
}

function isoWeek(dateText: string): number {
  const date = new Date(`${dateText}T00:00:00Z`);
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil(
    ((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
  );
}

function mondayOfCurrentWeek(): string {
  const now = new Date(Date.now() + 8 * 3_600_000);
  const day = now.getUTCDay() || 7;
  const monday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
      (day - 1) * 86_400_000,
  );
  return monday.toISOString().slice(0, 10);
}

function expandWeek(input: OnCallExportInput) {
  const startText = input.weekStart ?? mondayOfCurrentWeek();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startText);
  if (!match) throw new Error('Invalid week start');
  const start = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  const rows: Array<{
    date: string;
    weekday: string;
    holiday: string;
    userName: string;
    role: string;
    startMinute: number;
    endMinute: number;
  }> = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const date = new Date(start.getTime() + offset * 86_400_000);
    const day = String(date.getUTCDay() || 7);
    for (const shift of input.shifts) {
      if (!shift.weekdays.split(',').includes(day)) continue;
      const dateText = date.toISOString().slice(0, 10);
      const holiday = input.holidays?.find((item) => item.date === dateText);
      rows.push({
        date: dateText,
        weekday: DAY_LABELS[day],
        holiday: holiday
          ? holiday.kind === 'workday'
            ? `${holiday.name}（调休上班）`
            : holiday.name
          : '',
        userName: shift.userName,
        role: shift.role,
        startMinute: shift.startMinute,
        endMinute: shift.endMinute,
      });
    }
  }
  const weekEnd = new Date(start.getTime() + 6 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return { startText, weekEnd, rows };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cell(value: string | number): string {
  return `<c t="inlineStr"><is><t>${escapeXml(String(value))}</t></is></c>`;
}

export function renderOnCallXlsx(input: OnCallExportInput): Buffer {
  const generatedAt = input.generatedAt ?? new Date();
  const { startText, weekEnd, rows: expanded } = expandWeek(input);
  const rows: Array<Array<string | number>> = [
    ['机构', input.organizationName],
    ['排班周', `${startText} 至 ${weekEnd}`],
    ['周次', `${startText.slice(0, 4)} 年第 ${isoWeek(startText)} 周`],
    ['生成时间', generatedAt.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })],
    [],
    ['日期', '星期', '节假日/调休', '值班人员', '角色', '开始', '结束'],
    ...expanded.map((shift) => [
      shift.date,
      shift.weekday,
      shift.holiday,
      shift.userName,
      ROLE_LABELS[shift.role] ?? shift.role,
      timeText(shift.startMinute),
      timeText(shift.endMinute),
    ]),
    [],
    ['说明', '慢病管理系统基于浙江大学CN112397173 A专利架构进行研发'],
  ];
  const sheetRows = rows
    .map(
      (row, index) =>
        `<row r="${index + 1}">${row.map((value) => cell(value)).join('')}</row>`,
    )
    .join('');
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<cols><col min="1" max="1" width="14"/><col min="2" max="2" width="10"/><col min="3" max="3" width="24"/><col min="4" max="4" width="22"/><col min="5" max="5" width="16"/><col min="6" max="7" width="12"/></cols>
<sheetData>${sheetRows}</sheetData>
</worksheet>`;
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="值班表" sheetId="1" r:id="rId1"/></sheets>
</workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
  };
  return Buffer.from(zipSync(files));
}

function logoPath(): string | undefined {
  const candidates = [
    process.env.BRAND_LOGO_PATH,
    resolve(process.cwd(), 'assets/brand-logo.png'),
    resolve(__dirname, '../assets/brand-logo.png'),
  ].filter(Boolean) as string[];
  return candidates.find((item) => existsSync(item));
}

function fontPath(): string {
  const candidates = [
    process.env.TRANSFER_PDF_FONT,
    resolve(process.cwd(), 'assets/NotoSansSC-Regular.otf'),
    resolve(__dirname, '../assets/NotoSansSC-Regular.otf'),
  ].filter(Boolean) as string[];
  const found = candidates.find((item) => existsSync(item));
  if (!found) throw new Error('CJK PDF font not found');
  return found;
}

export async function renderOnCallPdf(input: OnCallExportInput): Promise<Buffer> {
  const generatedAt = input.generatedAt ?? new Date();
  const { startText, weekEnd, rows: expanded } = expandWeek(input);
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: 42,
    bufferPages: true,
    info: {
      Title: '机构值班表',
      Author: '顺心健康慢病协同管理平台',
      Subject: input.organizationName,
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
  const logo = input.logo ?? logoPath();
  if (input.logo && input.logoMimeType === 'image/svg+xml') {
    SVGtoPDF(doc, input.logo.toString('utf8'), 744, 30, {
      width: 54,
      height: 54,
      preserveAspectRatio: 'xMidYMid meet',
    });
  } else if (logo) {
    doc.image(logo, 744, 30, { width: 54 });
  }
  doc.fontSize(10).fillColor(teal).text('顺心健康  ·  慢病协同管理平台');
  doc.moveDown(0.35);
  doc.fontSize(20).fillColor(ink).text('机构值班表');
  doc.fontSize(11).fillColor(ink).text(input.organizationName);
  doc.fontSize(9).fillColor(muted).text(
    `排班周：${startText} 至 ${weekEnd}（${startText.slice(0, 4)} 年第 ${isoWeek(startText)} 周）`,
  );
  doc.fontSize(9).fillColor(muted).text(
    `生成时间：${generatedAt.toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
    })}`,
  );
  doc.moveDown(0.8);

  const columns = [42, 122, 172, 320, 470, 550, 620];
  const widths = [80, 50, 148, 150, 80, 70, 70];
  const headers = ['日期', '星期', '节假日/调休', '值班人员', '角色', '开始', '结束'];
  const drawHeader = () => {
    doc.fontSize(9).fillColor(muted);
    headers.forEach((header, index) =>
      doc.text(header, columns[index], doc.y, { width: widths[index] }),
    );
    doc.moveDown(0.5);
    doc.moveTo(42, doc.y).lineTo(750, doc.y).strokeColor(line).stroke();
    doc.moveDown(0.2);
  };
  drawHeader();
  for (const shift of expanded) {
    if (doc.y > 520) {
      doc.addPage();
      drawHeader();
    }
    const y = doc.y;
    doc.fontSize(10).fillColor(ink);
    doc.text(shift.date, columns[0], y, { width: widths[0] });
    doc.text(shift.weekday, columns[1], y, { width: widths[1] });
    doc.text(shift.holiday || '—', columns[2], y, { width: widths[2] });
    doc.text(shift.userName, columns[3], y, { width: widths[3] });
    doc.text(ROLE_LABELS[shift.role] ?? shift.role, columns[4], y, {
      width: widths[4],
    });
    doc.text(timeText(shift.startMinute), columns[5], y, {
      width: widths[5],
    });
    doc.text(timeText(shift.endMinute), columns[6], y, {
      width: widths[6],
    });
    doc.moveDown(0.55);
  }
  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    const footerY = doc.page.height - 70;
    doc
      .fontSize(8)
      .fillColor(muted)
      .text(
        `顺心健康慢病协同管理平台  ·  ${input.organizationName}  ·  第 ${index + 1} / ${range.count} 页`,
        42,
        footerY,
        { width: doc.page.width - 84, align: 'center', lineBreak: false },
      );
    doc
      .fontSize(7)
      .fillColor(muted)
      .text(
        '慢病管理系统基于浙江大学CN112397173 A专利架构进行研发',
        42,
        footerY + 13,
        { width: doc.page.width - 84, align: 'center', lineBreak: false },
      );
  }
  doc.end();
  return finished;
}

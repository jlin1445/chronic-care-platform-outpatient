import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import * as XLSX from 'xlsx';
import { AppConfigService } from '../config/app-config.service';
import { AuthUser } from '../common/auth.types';
import { organizationTree, scopedOrganizationIds } from '../common/org-scope';
import { StoreService } from '../store/store.service';
import type { MeasurementType, Patient } from '../store/store.types';

type SheetKind = 'patients' | 'diagnoses' | 'vitals' | 'labs' | 'meds';
type RowStatus = 'valid' | 'error' | 'skipped';

interface ParsedRow {
  sheet: SheetKind;
  rowNumber: number;
  status: RowStatus;
  errors: string[];
  patient?: Patient;
  patientLabel: string;
  description: string;
  phone?: string;
  patientId?: string;
  hisPatientId?: string;
  clientRequestId?: string;
  patientUpdate?: {
    name?: string;
    sex?: string;
    birthDate?: string;
  };
  condition?: {
    code: string;
    display: string;
    onsetDate?: string;
  };
  vitals?: {
    type: MeasurementType;
    measuredAt: string;
    values: Record<string, unknown>;
    unit: string;
    context: Record<string, unknown>;
  };
  lab?: {
    code: string;
    labName: string;
    valueNum: number;
    unit: string;
    refRange?: string;
    collectedAt: string;
    reportedAt?: string;
  };
  med?: {
    name: string;
    dose?: number;
    doseUnit?: string;
    frequency?: string;
    route?: string;
    startDate?: string;
    status: 'active' | 'stopped';
  };
}

export interface ImportPreviewRow {
  sheet: string;
  rowNumber: number;
  status: RowStatus;
  patient: string;
  description: string;
  errors: string[];
}

export interface ImportPreview {
  mode: 'preview' | 'commit';
  totalRows: number;
  validRows: number;
  skippedRows: number;
  errorRows: number;
  canCommit: boolean;
  imported: number;
  batchId?: string;
  previewLimit: number;
  rows: ImportPreviewRow[];
}

const SHEET_LABEL: Record<SheetKind, string> = {
  patients: '患者',
  diagnoses: '诊断',
  vitals: '体征',
  labs: '检验',
  meds: '用药',
};

@Injectable()
export class DataImportService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  template(): Buffer {
    const wb = XLSX.utils.book_new();
    const instructions = [
      ['顺心健康 · 医院数据导入模板'],
      ['版本', '1.0'],
      [''],
      ['使用说明'],
      ['1. 每行一条记录，不要合并单元格、不要使用宏或公式。'],
      ['2. 患者必须已在平台存在；使用手机号或平台患者 ID 匹配。'],
      ['3. 时间格式：YYYY-MM-DD HH:mm；单位必须填写。'],
      ['4. 体征支持：血压、血糖、体重、血氧。'],
      ['5. 来源记录号用于去重；没有时可留空，系统按内容生成。'],
      ['6. 医院导入数据默认标记为“待医护复核”，不会自动触发患者端急救提示。'],
      ['7. 用药 Sheet 只追加医嘱，不修改患者已在平台记录的用药。'],
      ['8. 患者 Sheet 只更新姓名/性别/出生日期，不修改手机号和登录账号。'],
      ['9. 诊断 Sheet 使用平台疾病编码：hypertension、type_2_diabetes 等。'],
      ['10. 请勿通过微信、邮件等非受控渠道传递真实患者文件。'],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(instructions), '说明');

    const patients = [
      ['患者手机号', 'HIS患者ID', '患者ID', '姓名', '性别', '出生日期', '来源记录号'],
      ['13800000001', 'HIS-0001', '', '张三', '男', '1968-05-12', 'HIS-P-0001'],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(patients), '患者');

    const diagnoses = [
      ['患者手机号', 'HIS患者ID', '患者ID', '诊断编码', '诊断名称', '确诊日期', '来源记录号'],
      ['13800000001', 'HIS-0001', '', 'hypertension', '高血压', '2020-03-01', 'HIS-D-0001'],
      ['13800000001', 'HIS-0001', '', 'type_2_diabetes', '2型糖尿病', '2021-06-01', 'HIS-D-0002'],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(diagnoses), '诊断');

    const vitals = [
      ['患者手机号', 'HIS患者ID', '患者ID', '测量时间', '类型', '收缩压', '舒张压', '血糖值', '体重kg', '血氧%', '脉搏', '单位', '时点/场景', '来源记录号'],
      ['13800000001', 'HIS-0001', '', '2026-12-01 08:30', '血压', '128', '78', '', '', '', '72', 'mmHg', '家庭/服药前', 'HIS-V-0001'],
      ['13800000001', 'HIS-0001', '', '2026-12-01 07:30', '血糖', '', '', '6.2', '', '', '', 'mmol/L', '空腹', 'HIS-V-0002'],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(vitals), '体征');

    const labs = [
      ['患者手机号', 'HIS患者ID', '患者ID', '采样时间', '报告时间', '项目编码', '项目名称', '结果', '单位', '参考范围', '来源记录号'],
      ['13800000001', 'HIS-0001', '', '2026-12-01 07:00', '2026-12-01 09:00', 'HBA1C', '糖化血红蛋白', '7.1', '%', '4.0-6.0', 'HIS-L-0001'],
      ['13800000001', 'HIS-0001', '', '2026-12-01 07:00', '2026-12-01 09:00', 'LDL', '低密度脂蛋白', '2.1', 'mmol/L', '<3.4', 'HIS-L-0002'],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(labs), '检验');

    const meds = [
      ['患者手机号', 'HIS患者ID', '患者ID', '药品名称', '剂量', '剂量单位', '频次', '途径', '开始日期', '状态', '来源记录号'],
      ['13800000001', 'HIS-0001', '', '阿托伐他汀', '20', 'mg', '每晚一次', '口服', '2026-11-01', 'active', 'HIS-M-0001'],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(meds), '用药');

    const dictionary = [
      ['诊断编码', '诊断名称', '说明'],
      ['hypertension', '高血压', '支持中文名称“高血压/高血压病”自动映射'],
      ['type_2_diabetes', '2型糖尿病', '支持“2型糖尿病/糖尿病”'],
      ['dyslipidemia', '血脂异常', '支持“血脂异常/高脂血症”'],
      ['chronic_kidney_disease', '慢性肾脏病', '支持“慢性肾脏病/CKD”'],
      ['coronary_heart_disease', '冠心病', ''],
      ['stroke', '脑卒中', ''],
      ['copd', '慢性阻塞性肺疾病', ''],
      ['heart_failure', '心力衰竭', ''],
      ['atrial_fibrillation', '心房颤动', ''],
      ['hyperuricemia', '高尿酸血症/痛风', ''],
      ['osteoporosis', '骨质疏松症', ''],
      ['obesity', '肥胖症', ''],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(dictionary), '数据字典');

    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  async createImportJob(user: AuthUser, file: Express.Multer.File) {
    if (!file?.buffer?.length) throw new BadRequestException('请上传导入文件');
    const job = await this.store.createImportJob({
      tenantId: user.tenantId,
      organizationId: user.organizationId,
      requestedBy: user.userId,
      requestedByRole: user.role,
      fileName: file.originalname || 'hospital-import',
      mimeType: file.mimetype,
      fileData: file.buffer,
    });
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.data_import.async_create',
      resourceType: 'import_job',
      resourceId: job.id,
      purpose: 'care',
      reason: `创建后台导入任务：${file.originalname || 'hospital-import'}`,
      result: 'success',
    });
    // The dev/e2e API uses an in-memory store, so a separate worker process
    // cannot see the job. Keep local behavior synchronous; production uses the
    // external worker container.
    if (process.env.NODE_ENV !== 'production') {
      const result = await this.commit(user, file);
      await this.store.completeImportJob(job.id, {
        result,
        batchId: result.batchId,
      });
      return { id: job.id, status: 'completed' };
    }
    return { id: job.id, status: job.status };
  }

  async importJobHistory(user: AuthUser) {
    const jobs = await this.store.listImportJobs(
      ['pending', 'running', 'completed', 'failed'],
      100,
    );
    return jobs
      .filter(
        (job) =>
          job.tenantId === user.tenantId &&
          job.requestedBy === user.userId,
      )
      .reverse()
      .map((job) => ({
        id: job.id,
        status: job.status,
        fileName: job.fileName,
        batchId: job.batchId,
        error: job.error,
        createdAt: job.createdAt,
        completedAt: job.completedAt,
      }));
  }

  async importJobStatus(user: AuthUser, id: string) {
    const job = await this.store.getImportJob(id);
    if (!job || job.tenantId !== user.tenantId) {
      throw new BadRequestException('导入任务不存在');
    }
    if (job.requestedBy !== user.userId) {
      throw new BadRequestException('只能查看自己的导入任务');
    }
    return {
      id: job.id,
      status: job.status,
      result: job.result,
      batchId: job.batchId,
      error: job.error,
      createdAt: job.createdAt,
      completedAt: job.completedAt,
    };
  }

  async preview(user: AuthUser, file: Express.Multer.File): Promise<ImportPreview> {
    const rows = await this.parseAndValidate(user, file);
    return this.toPreview(rows, 'preview', 0);
  }

  async commit(user: AuthUser, file: Express.Multer.File): Promise<ImportPreview> {
    const rows = await this.parseAndValidate(user, file);
    if (rows.some((row) => row.status === 'error')) {
      const rejected = this.toPreview(rows, 'commit', 0);
      const batch = await this.store.createDataImportBatch({
        tenantId: user.tenantId,
        organizationId: user.organizationId,
        uploadedBy: user.userId,
        fileName: file.originalname || 'hospital-import',
        sourceType: 'excel',
        status: 'failed',
        totalRows: rejected.totalRows,
        importedRows: 0,
        skippedRows: rejected.skippedRows,
        errorRows: rejected.errorRows,
        importedIds: {
          measurements: [],
          labs: [],
          medications: [],
          rows: this.batchRows(rows),
        },
      });
      rejected.batchId = batch.id;
      return rejected;
    }

    const consent = new Map<string, boolean>();
    const importedIds = {
      measurements: [] as string[],
      labs: [] as string[],
      medications: [] as string[],
    };
    let imported = 0;
    for (const row of rows) {
      if (row.status !== 'valid' || !row.patient) continue;
      if (!consent.has(row.patient.id)) {
        consent.set(row.patient.id, await this.store.hasConsent(row.patient.id, 'care'));
      }
      if (!consent.get(row.patient.id)) {
        row.status = 'error';
        row.errors.push('患者尚未签署健康管理同意，不能导入');
        continue;
      }

      if (row.hisPatientId) {
        const existing = await this.store.findExternalPatientIdentifier(
          user.tenantId,
          'HIS',
          row.hisPatientId,
        );
        if (existing && existing.patientId !== row.patient.id) {
          row.status = 'error';
          row.errors.push('HIS患者ID已关联其他患者，请联系数据管理员');
          continue;
        }
        if (!existing) {
          try {
            await this.store.createExternalPatientIdentifier({
              tenantId: user.tenantId,
              organizationId: row.patient.organizationId ?? user.organizationId,
              patientId: row.patient.id,
              sourceSystem: 'HIS',
              externalPatientId: row.hisPatientId,
              createdBy: user.userId,
            });
          } catch {
            row.status = 'error';
            row.errors.push('HIS患者ID关联失败，请稍后重试');
            continue;
          }
        }
      }

      if (row.patientUpdate) {
        await this.store.updatePatientBasicInfo(row.patient.id, row.patientUpdate);
        imported += 1;
      }

      if (row.condition) {
        await this.store.addPatientCondition(
          row.patient.id,
          row.condition.code,
          row.condition.display,
          row.condition.onsetDate,
          'his_import',
        );
        imported += 1;
      }

      if (row.vitals) {
        if (
          await this.store.findMeasurementByClientRequestId(
            row.patient.id,
            row.clientRequestId,
          )
        ) {
          row.status = 'skipped';
        } else {
          const measurement = await this.store.addMeasurement({
            patientId: row.patient.id,
            type: row.vitals.type,
            measuredAt: row.vitals.measuredAt,
            source: 'his_import',
            values: row.vitals.values,
            context: {
              ...row.vitals.context,
              importSource: 'his_excel',
              importedBy: user.userId,
            },
            unit: row.vitals.unit,
            clientRequestId: row.clientRequestId,
            evaluation: {
              status: 'unknown',
              message: '医院导入数据，待医护复核',
              nextAction: 'none',
            },
          });
          importedIds.measurements.push(measurement.id);
          imported += 1;
        }
      }

      if (row.lab) {
        const exists = (await this.store.listLabResults(row.patient.id)).some(
          (item) => item.code === row.lab!.code && item.collectedAt === row.lab!.collectedAt,
        );
        if (exists) {
          row.status = 'skipped';
        } else {
          const lab = await this.store.addLabResult({
            patientId: row.patient.id,
            code: row.lab.code,
            labName: row.lab.labName,
            valueNum: row.lab.valueNum,
            unit: row.lab.unit,
            refRange: row.lab.refRange,
            collectedAt: row.lab.collectedAt,
            reportedAt: row.lab.reportedAt,
          });
          importedIds.labs.push(lab.id);
          imported += 1;
        }
      }

      if (row.med) {
        const exists = (await this.store.listMedications(row.patient.id)).some(
          (item) => item.name === row.med!.name && item.startDate === row.med!.startDate,
        );
        if (exists) {
          row.status = 'skipped';
        } else {
          const medication = await this.store.addMedication({
            patientId: row.patient.id,
            name: row.med.name,
            dose: row.med.dose,
            doseUnit: row.med.doseUnit,
            frequency: row.med.frequency,
            route: row.med.route,
            startDate: row.med.startDate,
            status: row.med.status,
            source: 'his_import',
          });
          importedIds.medications.push(medication.id);
          imported += 1;
        }
      }
    }

    const result = this.toPreview(rows, 'commit', imported);
    const batch = await this.store.createDataImportBatch({
      tenantId: user.tenantId,
      organizationId: user.organizationId,
      uploadedBy: user.userId,
      fileName: file.originalname || 'hospital-import',
      sourceType: 'excel',
      status: result.errorRows > 0 ? 'partial' : 'completed',
      totalRows: result.totalRows,
      importedRows: result.imported,
      skippedRows: result.skippedRows,
      errorRows: result.errorRows,
      importedIds: { ...importedIds, rows: this.batchRows(rows) },
    });
    result.batchId = batch.id;
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.data_import.commit',
      resourceType: 'data_import',
      purpose: 'care',
      reason: `导入 ${result.imported} 条；跳过 ${result.skippedRows} 条；错误 ${result.errorRows} 条`,
      result: 'success',
    });
    return result;
  }

  async batches(user: AuthUser) {
    const batches = await this.store.listDataImportBatches(
      user.tenantId,
      user.organizationId,
      20,
    );
    return batches.map((batch) => ({
      ...batch,
      importedIds: {
        ...batch.importedIds,
        rows: undefined,
      },
    }));
  }

  async identifiers(user: AuthUser) {
    const patients = (await this.store.listPatients()).filter(
      (patient) => patient.tenantId === user.tenantId,
    );
    const tree = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(tree, user);
    const byId = new Map(patients.map((patient) => [patient.id, patient]));
    const records = await this.store.listExternalPatientIdentifiers(user.tenantId);
    return records
      .filter((record) => {
        const patient = byId.get(record.patientId);
        return (
          patient &&
          (!scope ||
            [patient.organizationId, patient.residentOrgId].some(
              (organizationId) => organizationId && scope.has(organizationId),
            ))
        );
      })
      .map((record) => ({
        id: record.id,
        externalPatientId: record.externalPatientId,
        sourceSystem: record.sourceSystem,
        patientId: record.patientId,
        patientName: byId.get(record.patientId)?.name ?? '未知患者',
        organizationId: record.organizationId,
        createdAt: record.createdAt,
      }));
  }

  async searchPatients(user: AuthUser, query: string) {
    const keyword = query.trim();
    if (keyword.length < 2) return [];
    const patients = (await this.store.listPatients()).filter(
      (patient) => patient.tenantId === user.tenantId,
    );
    const tree = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(tree, user);
    return patients
      .filter((patient) => {
        if (
          scope &&
          ![patient.organizationId, patient.residentOrgId].some(
            (organizationId) => organizationId && scope.has(organizationId),
          )
        ) {
          return false;
        }
        const text = `${patient.name} ${patient.phone ?? ''} ${patient.id}`;
        return text.includes(keyword);
      })
      .slice(0, 20)
      .map((patient) => ({
        id: patient.id,
        name: patient.name,
        phone: patient.phoneMask ?? patient.phone ?? '',
        organizationId: patient.organizationId,
      }));
  }

  async previewIdentifiers(user: AuthUser, file: Express.Multer.File) {
    return this.importIdentifiers(user, file, true);
  }

  async importIdentifiers(user: AuthUser, file: Express.Multer.File, dryRun = false) {
    if (!file?.buffer?.length) throw new BadRequestException('请上传映射文件');
    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(file.buffer, { type: 'buffer', codepage: 65001, cellDates: true });
    } catch {
      throw new BadRequestException('映射文件无法解析');
    }
    const rows: Array<{
      rowNumber: number;
      hisPatientId: string;
      patientName: string;
      status: 'linked' | 'skipped' | 'error';
      message: string;
    }> = [];
    const patients = (await this.store.listPatients()).filter(
      (patient) => patient.tenantId === user.tenantId,
    );
    const users = await this.store.listUsers();
    const tree = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(tree, user);
    const allIdentifiers = await this.store.listExternalPatientIdentifiers(user.tenantId);

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: '',
        raw: true,
      });
      for (let index = 0; index < rawRows.length; index += 1) {
        const raw = rawRows[index];
        const rowNumber = index + 2;
        const hisPatientId = this.text(raw, ['HIS患者ID', 'HIS ID', 'external_patient_id']);
        const phone = this.text(raw, ['患者手机号', '手机号', 'phone']);
        const patientId = this.text(raw, ['患者ID', '平台患者ID', 'patient_id']);
        if (!hisPatientId) {
          rows.push({ rowNumber, hisPatientId: '', patientName: '', status: 'error', message: '缺少HIS患者ID' });
          continue;
        }
        if (!phone && !patientId) {
          rows.push({ rowNumber, hisPatientId, patientName: '', status: 'error', message: '缺少手机号或平台患者ID' });
          continue;
        }
        const phoneKey = phone.replace(/\s|-/g, '');
        const userIds = new Set(
          users
            .filter((item) => item.phone?.replace(/\s|-/g, '') === phoneKey)
            .map((item) => item.id),
        );
        const matches = patients.filter(
          (patient) =>
            (patientId && patient.id === patientId) ||
            (phoneKey &&
              (patient.phone?.replace(/\s|-/g, '') === phoneKey ||
                userIds.has(patient.userId))),
        );
        if (matches.length !== 1) {
          rows.push({
            rowNumber,
            hisPatientId,
            patientName: matches.length ? '匹配到多个患者' : '未找到患者',
            status: 'error',
            message: matches.length ? '请改用平台患者ID' : '请先确认手机号或平台患者ID',
          });
          continue;
        }
        const patient = matches[0];
        if (
          scope &&
          ![patient.organizationId, patient.residentOrgId].some(
            (organizationId) => organizationId && scope.has(organizationId),
          )
        ) {
          rows.push({ rowNumber, hisPatientId, patientName: patient.name, status: 'error', message: '患者不在当前机构范围' });
          continue;
        }
        const existing = allIdentifiers.find(
          (item) => item.externalPatientId === hisPatientId && item.sourceSystem === 'HIS',
        );
        if (existing) {
          rows.push({
            rowNumber,
            hisPatientId,
            patientName: patient.name,
            status: existing.patientId === patient.id ? 'skipped' : 'error',
            message: existing.patientId === patient.id ? '已存在相同映射' : 'HIS ID已关联其他患者',
          });
          continue;
        }
        if (!dryRun) {
          await this.store.createExternalPatientIdentifier({
            tenantId: user.tenantId,
            organizationId: patient.organizationId ?? user.organizationId,
            patientId: patient.id,
            sourceSystem: 'HIS',
            externalPatientId: hisPatientId,
            createdBy: user.userId,
          });
        }
        allIdentifiers.push({
          id: '',
          tenantId: user.tenantId,
          organizationId: patient.organizationId,
          patientId: patient.id,
          sourceSystem: 'HIS',
          externalPatientId: hisPatientId,
          createdBy: user.userId,
          createdAt: new Date().toISOString(),
        });
        rows.push({
          rowNumber,
          hisPatientId,
          patientName: patient.name,
          status: 'linked',
          message: dryRun ? '可绑定' : '已绑定',
        });
      }
    }
    const linked = rows.filter((row) => row.status === 'linked').length;
    const skipped = rows.filter((row) => row.status === 'skipped').length;
    const errors = rows.filter((row) => row.status === 'error').length;
    if (!dryRun) {
      await this.store.addAudit({
        tenantId: user.tenantId,
        actorId: user.userId,
        actorRole: user.role,
        action: 'clinician.external_identifier.batch_import',
        resourceType: 'external_patient_identifier',
        purpose: 'care',
        reason: `批量映射：成功 ${linked}，跳过 ${skipped}，错误 ${errors}`,
        result: 'success',
      });
    }
    return {
      mode: dryRun ? 'preview' : 'commit',
      canCommit: !dryRun ? false : errors === 0 && linked > 0,
      totalRows: rows.length,
      linked,
      skipped,
      errorRows: errors,
      rows: rows.slice(0, 200),
    };
  }

  async linkIdentifier(
    user: AuthUser,
    input: { externalPatientId?: string; patientId?: string },
  ) {
    const externalPatientId = input.externalPatientId?.trim();
    const patientId = input.patientId?.trim();
    if (!externalPatientId || !patientId) {
      throw new BadRequestException('请填写 HIS 患者ID并选择平台患者');
    }
    const patient = await this.store.getPatient(patientId);
    if (!patient || patient.tenantId !== user.tenantId) {
      throw new BadRequestException('平台患者不存在');
    }
    const tree = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(tree, user);
    if (
      scope &&
      ![patient.organizationId, patient.residentOrgId].some(
        (organizationId) => organizationId && scope.has(organizationId),
      )
    ) {
      throw new BadRequestException('患者不在当前管理员的机构范围内');
    }
    const existing = await this.store.findExternalPatientIdentifier(
      user.tenantId,
      'HIS',
      externalPatientId,
    );
    if (existing && existing.patientId !== patient.id) {
      throw new BadRequestException('该 HIS 患者ID已关联其他患者');
    }
    const record =
      existing ??
      (await this.store.createExternalPatientIdentifier({
        tenantId: user.tenantId,
        organizationId: patient.organizationId ?? user.organizationId,
        patientId: patient.id,
        sourceSystem: 'HIS',
        externalPatientId,
        createdBy: user.userId,
      }));
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.external_identifier.link',
      resourceType: 'external_patient_identifier',
      resourceId: record.id,
      patientId: patient.id,
      purpose: 'care',
      reason: `绑定 HIS 患者ID ${externalPatientId}`,
      result: 'success',
    });
    return record;
  }

  async unlinkIdentifier(user: AuthUser, id: string) {
    const records = await this.store.listExternalPatientIdentifiers(user.tenantId);
    const record = records.find((item) => item.id === id);
    if (!record) throw new BadRequestException('映射不存在');
    const patient = await this.store.getPatient(record.patientId);
    if (!patient || patient.tenantId !== user.tenantId) {
      throw new BadRequestException('平台患者不存在');
    }
    const tree = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(tree, user);
    if (
      scope &&
      ![patient.organizationId, patient.residentOrgId].some(
        (organizationId) => organizationId && scope.has(organizationId),
      )
    ) {
      throw new BadRequestException('患者不在当前管理员的机构范围内');
    }
    await this.store.deleteExternalPatientIdentifier(id, user.tenantId);
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.external_identifier.unlink',
      resourceType: 'external_patient_identifier',
      resourceId: id,
      patientId: patient.id,
      purpose: 'care',
      reason: `解绑 HIS 患者ID ${record.externalPatientId}`,
      result: 'success',
    });
    return { deleted: true };
  }

  async batch(user: AuthUser, batchId: string) {
    const batch = await this.store.getDataImportBatch(batchId);
    if (!batch || batch.tenantId !== user.tenantId) {
      throw new BadRequestException('导入批次不存在');
    }
    if (
      user.organizationId &&
      batch.organizationId &&
      batch.organizationId !== user.organizationId
    ) {
      throw new BadRequestException('不能查看其他机构的导入批次');
    }
    return batch;
  }

  async rollback(user: AuthUser, batchId: string) {
    const batch = await this.store.getDataImportBatch(batchId);
    if (!batch || batch.tenantId !== user.tenantId) {
      throw new BadRequestException('导入批次不存在');
    }
    if (
      user.organizationId &&
      batch.organizationId &&
      batch.organizationId !== user.organizationId
    ) {
      throw new BadRequestException('不能回滚其他机构的导入批次');
    }
    if (batch.status === 'rolled_back') {
      return { batch, deleted: { measurements: 0, labs: 0, medications: 0 } };
    }
    const deleted = {
      measurements: await this.store.deleteMeasurementsByIds(batch.importedIds.measurements),
      labs: await this.store.deleteLabResultsByIds(batch.importedIds.labs),
      medications: await this.store.deleteMedicationsByIds(batch.importedIds.medications),
    };
    const updated = await this.store.markDataImportBatchRolledBack(
      batchId,
      new Date().toISOString(),
    );
    await this.store.addAudit({
      tenantId: user.tenantId,
      actorId: user.userId,
      actorRole: user.role,
      action: 'clinician.data_import.rollback',
      resourceType: 'data_import',
      resourceId: batchId,
      purpose: 'care',
      reason: `回滚导入：记录 ${deleted.measurements} 条、检验 ${deleted.labs} 条、用药 ${deleted.medications} 条`,
      result: 'success',
    });
    return { batch: updated, deleted };
  }

  private batchRows(rows: ParsedRow[]) {
    return rows.slice(0, 500).map((row) => ({
      sheet: SHEET_LABEL[row.sheet],
      rowNumber: row.rowNumber,
      status: row.status,
      patient: row.patientLabel,
      description: row.description,
      errors: row.errors,
    }));
  }

  private toPreview(rows: ParsedRow[], mode: 'preview' | 'commit', imported: number): ImportPreview {
    const errorRows = rows.filter((row) => row.status === 'error').length;
    const skippedRows = rows.filter((row) => row.status === 'skipped').length;
    const validRows = rows.filter((row) => row.status === 'valid').length;
    return {
      mode,
      totalRows: rows.length,
      validRows,
      skippedRows,
      errorRows,
      canCommit: errorRows === 0 && validRows > 0,
      imported,
      previewLimit: 200,
      rows: rows.slice(0, 200).map((row) => ({
        sheet: SHEET_LABEL[row.sheet],
        rowNumber: row.rowNumber,
        status: row.status,
        patient: row.patientLabel,
        description: row.description,
        errors: row.errors,
      })),
    };
  }

  private async parseAndValidate(user: AuthUser, file: Express.Multer.File): Promise<ParsedRow[]> {
    if (!file?.buffer?.length) throw new BadRequestException('请上传 Excel 或 CSV 文件');
    if (file.size > 10 * 1024 * 1024) throw new BadRequestException('文件不能超过 10MB');

    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(file.buffer, { type: 'buffer', codepage: 65001, cellDates: true });
    } catch {
      throw new BadRequestException('文件无法解析，请使用模板另存为 xlsx 或 csv');
    }

    const rows: ParsedRow[] = [];
    for (const sheetName of workbook.SheetNames) {
      const lower = sheetName.toLowerCase();
      const sheet = workbook.Sheets[sheetName];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: '',
        raw: true,
      });
      const headers = Object.keys(rawRows[0] ?? {});
      let kind: SheetKind | null = sheetName.includes('体征') || lower.includes('vital')
        ? 'vitals'
        : sheetName.includes('检验') || lower.includes('lab')
          ? 'labs'
          : sheetName.includes('用药') || lower.includes('med')
            ? 'meds'
            : sheetName.includes('患者') || lower.includes('patient')
              ? 'patients'
              : sheetName.includes('诊断') || lower.includes('diagnos')
                ? 'diagnoses'
                : null;

      if (!kind && workbook.SheetNames.length === 1) {
        if (headers.some((key) => ['收缩压', '血糖值', '体重kg', '血氧%'].includes(key))) {
          kind = 'vitals';
        } else if (headers.some((key) => ['项目编码', '项目名称', '参考范围'].includes(key))) {
          kind = 'labs';
        } else if (headers.some((key) => ['药品名称', '剂量单位', '频次'].includes(key))) {
          kind = 'meds';
        } else if (headers.some((key) => ['姓名', '出生日期'].includes(key))) {
          kind = 'patients';
        } else if (headers.some((key) => ['诊断编码', '诊断名称'].includes(key))) {
          kind = 'diagnoses';
        }
      }
      if (!kind) continue;
      rawRows.forEach((raw, index) => rows.push(this.parseRow(kind!, index + 2, raw)));
    }

    if (!rows.length) {
      throw new BadRequestException('未找到“患者”“体征”“检验”或“用药”工作表，请使用系统模板');
    }
    if (rows.length > 5000) throw new BadRequestException('单次最多导入 5000 行');

    const patients = (await this.store.listPatients()).filter(
      (patient) => patient.tenantId === user.tenantId,
    );
    const users = await this.store.listUsers();
    const identifiers = await this.store.listExternalPatientIdentifiers(user.tenantId);
    const externalPatientMap = new Map(
      identifiers
        .filter((item) => item.sourceSystem === 'HIS')
        .map((item) => [item.externalPatientId, item.patientId]),
    );
    const tree = await organizationTree(this.store, this.config);
    const scope = scopedOrganizationIds(tree, user);

    for (const row of rows) {
      if (row.status === 'error') continue;
      const patient = this.findPatient(patients, users, externalPatientMap, row);
      if (!patient) {
        row.status = 'error';
        row.errors.push('未找到对应患者，请先确认患者手机号或患者ID');
        continue;
      }
      row.patient = patient;
      row.patientLabel = patient.name;
      if (
        scope &&
        ![patient.organizationId, patient.residentOrgId].some(
          (organizationId) => organizationId && scope.has(organizationId),
        )
      ) {
        row.status = 'error';
        row.errors.push('患者不在当前管理员的机构范围内');
        continue;
      }
      if (!row.vitals && !row.lab && !row.med && !row.patientUpdate && !row.condition) {
        row.status = 'error';
        row.errors.push('记录内容不完整');
      }
    }
    return rows;
  }

  private parseRow(sheet: SheetKind, rowNumber: number, raw: Record<string, unknown>): ParsedRow {
    const phone = this.text(raw, ['患者手机号', '手机号', 'phone']);
    const hisPatientId = this.text(raw, ['HIS患者ID', '院内患者ID', 'hospital_patient_id']);
    const patientId = this.text(raw, ['患者ID', '平台患者ID', 'patient_id']);
    const row: ParsedRow = {
      sheet,
      rowNumber,
      status: 'valid',
      errors: [],
      patientLabel: phone || hisPatientId || patientId || '未填写患者',
      description: '',
      phone,
      patientId,
      hisPatientId: hisPatientId || undefined,
    };
    if (!phone && !patientId && !hisPatientId) {
      row.status = 'error';
      row.errors.push('患者手机号、HIS患者ID或患者ID至少填写一项');
      return row;
    }

    if (sheet === 'patients') {
      this.parsePatient(raw, row);
      return row;
    }

    if (sheet === 'diagnoses') {
      this.parseDiagnosis(raw, row);
      return row;
    }

    const time = this.parseDate(
      this.text(raw, ['测量时间', '采样时间', '开始日期', '时间', 'measured_at', 'collected_at', 'start_date']),
    );
    if (!time) {
      row.status = 'error';
      row.errors.push('时间格式不正确，请使用 YYYY-MM-DD HH:mm');
      return row;
    }

    if (sheet === 'meds') {
      this.parseMedication(raw, row);
      return row;
    }

    if (sheet === 'vitals') {
      const type = this.vitalType(this.text(raw, ['类型', '指标', 'type']));
      if (!type) {
        row.status = 'error';
        row.errors.push('类型仅支持：血压、血糖、体重、血氧');
        return row;
      }
      const systolic = this.number(raw, ['收缩压', 'systolic']);
      const diastolic = this.number(raw, ['舒张压', 'diastolic']);
      const glucose = this.number(raw, ['血糖值', '血糖', 'value']);
      const weight = this.number(raw, ['体重kg', '体重', 'weightKg']);
      const spo2 = this.number(raw, ['血氧%', '血氧', 'spo2']);
      const pulse = this.number(raw, ['脉搏', 'pulse']);
      const unit = this.text(raw, ['单位', 'unit']).toLowerCase();
      row.clientRequestId = this.clientRequestId(raw, phone, patientId, time, type);

      if (type === 'blood_pressure') {
        if (systolic === null || diastolic === null) {
          row.status = 'error';
          row.errors.push('血压必须填写收缩压和舒张压');
          return row;
        }
        if (systolic < 20 || systolic > 300 || diastolic < 10 || diastolic > 200) {
          row.status = 'error';
          row.errors.push('血压值超出可导入范围');
          return row;
        }
        row.vitals = {
          type,
          measuredAt: time,
          values: { systolic, diastolic, ...(pulse !== null ? { pulse } : {}) },
          unit: 'mmHg',
          context: { bpSetting: 'home', bpMedicationState: 'unknown' },
        };
        row.description = `血压 ${systolic}/${diastolic} mmHg`;
        return row;
      }

      if (type === 'glucose') {
        if (glucose === null || glucose < 0.5 || glucose > 40) {
          row.status = 'error';
          row.errors.push('血糖值需在 0.5–40 mmol/L');
          return row;
        }
        const value = unit === 'mg/dl' ? Math.round((glucose / 18) * 10) / 10 : glucose;
        row.vitals = {
          type,
          measuredAt: time,
          values: { value },
          unit: 'mmol/L',
          context: {
            glucoseTiming: this.glucoseTiming(
              this.text(raw, ['时点/场景', '时点', '场景', 'context']),
            ),
          },
        };
        row.description = `血糖 ${value} mmol/L`;
        return row;
      }

      if (type === 'weight') {
        if (weight === null || weight < 2 || weight > 500) {
          row.status = 'error';
          row.errors.push('体重需在 2–500 kg');
          return row;
        }
        row.vitals = {
          type,
          measuredAt: time,
          values: { weightKg: weight },
          unit: 'kg',
          context: {},
        };
        row.description = `体重 ${weight} kg`;
        return row;
      }

      if (spo2 === null || spo2 < 50 || spo2 > 100) {
        row.status = 'error';
        row.errors.push('血氧需在 50–100%');
        return row;
      }
      row.vitals = {
        type,
        measuredAt: time,
        values: { value: spo2 },
        unit: '%',
        context: {},
      };
      row.description = `血氧 ${spo2}%`;
      return row;
    }

    const code = this.text(raw, ['项目编码', 'code']);
    const labName = this.text(raw, ['项目名称', 'labName']);
    const valueNum = this.number(raw, ['结果', 'value']);
    const unit = this.text(raw, ['单位', 'unit']);
    if (!code || !labName || valueNum === null || !unit) {
      row.status = 'error';
      row.errors.push('检验需填写项目编码、项目名称、结果和单位');
      return row;
    }
    if (valueNum < 0 || valueNum > 1_000_000) {
      row.status = 'error';
      row.errors.push('检验结果超出可导入范围');
      return row;
    }
    row.lab = {
      code,
      labName,
      valueNum,
      unit,
      refRange: this.text(raw, ['参考范围', 'refRange']) || undefined,
      collectedAt: time,
      reportedAt: this.parseDate(this.text(raw, ['报告时间', 'reported_at'])) ?? undefined,
    };
    row.clientRequestId = this.clientRequestId(raw, phone, patientId, time, code);
    row.description = `${labName} ${valueNum} ${unit}`;
    return row;
  }

  private parseDiagnosis(raw: Record<string, unknown>, row: ParsedRow): void {
    const codeInput = this.text(raw, ['诊断编码', '疾病编码', 'code']).toLowerCase();
    const name = this.text(raw, ['诊断名称', '疾病名称', 'display']);
    const allowed: Record<string, string> = {
      hypertension: '高血压',
      '高血压': '高血压',
      '高血压病': '高血压',
      type_2_diabetes: '2型糖尿病',
      t2dm: '2型糖尿病',
      '2型糖尿病': '2型糖尿病',
      '糖尿病': '2型糖尿病',
      dyslipidemia: '血脂异常',
      chronic_kidney_disease: '慢性肾脏病',
      ckd: '慢性肾脏病',
      coronary_heart_disease: '冠心病',
      stroke: '脑卒中',
      copd: '慢性阻塞性肺疾病',
      heart_failure: '心力衰竭',
      atrial_fibrillation: '心房颤动',
      hyperuricemia: '高尿酸血症/痛风',
      osteoporosis: '骨质疏松症',
      obesity: '肥胖症',
    };
    const canonical: Record<string, string> = {
      htn: 'hypertension',
      t2dm: 'type_2_diabetes',
      ckd: 'chronic_kidney_disease',
      '\u9ad8\u8840\u538b': 'hypertension',
      '\u9ad8\u8840\u538b\u75c5': 'hypertension',
      '2\u578b\u7cd6\u5c3f\u75c5': 'type_2_diabetes',
      '\u7cd6\u5c3f\u75c5': 'type_2_diabetes',
      '\u8840\u8102\u5f02\u5e38': 'dyslipidemia',
      '\u9ad8\u8102\u8840\u75c7': 'dyslipidemia',
      '\u6162\u6027\u80be\u810f\u75c5': 'chronic_kidney_disease',
      '\u51a0\u5fc3\u75c5': 'coronary_heart_disease',
      '\u8111\u5352\u4e2d': 'stroke',
    };
    const code = codeInput
      ? canonical[codeInput] ||
        canonical[codeInput.toUpperCase().toLowerCase()] ||
        (allowed[codeInput] ? codeInput : '')
      : name.includes('\u9ad8\u8840\u538b')
        ? 'hypertension'
        : name.includes('\u7cd6\u5c3f\u75c5')
          ? 'type_2_diabetes'
          : name.includes('\u8840\u8102') || name.includes('\u9ad8\u8102')
            ? 'dyslipidemia'
            : name.includes('\u6162\u6027\u80be\u810f') || name.toUpperCase().includes('CKD')
              ? 'chronic_kidney_disease'
              : '';
    if (!code || !allowed[code]) {
      row.status = 'error';
      row.errors.push('诊断编码不在平台允许列表，或未填写诊断');
      return;
    }
    const onsetText = this.text(raw, ['确诊日期', 'onset_date', 'onsetDate']);
    if (onsetText && !/^\d{4}-\d{2}-\d{2}$/.test(onsetText)) {
      row.status = 'error';
      row.errors.push('确诊日期格式为 YYYY-MM-DD');
      return;
    }
    row.condition = {
      code,
      display: name || allowed[code],
      onsetDate: onsetText || undefined,
    };
    row.description = `${name || allowed[code]}（${code}）`;
  }

  private parsePatient(raw: Record<string, unknown>, row: ParsedRow): void {
    const name = this.text(raw, ['姓名', 'name']);
    const sexText = this.text(raw, ['性别', 'sex']).toLowerCase();
    const birthDate = this.text(raw, ['出生日期', 'birth_date', 'birthDate']);
    if (!name && !sexText && !birthDate) {
      row.status = 'error';
      row.errors.push('患者 Sheet 至少填写姓名、性别或出生日期');
      return;
    }
    const sex = sexText
      ? sexText.includes('男') || sexText === 'male'
        ? 'male'
        : sexText.includes('女') || sexText === 'female'
          ? 'female'
          : sexText === 'unknown' || sexText === '未知'
            ? 'unknown'
            : ''
      : undefined;
    if (sex === '') {
      row.status = 'error';
      row.errors.push('性别仅支持：男/女/未知');
      return;
    }
    if (birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
      row.status = 'error';
      row.errors.push('出生日期格式为 YYYY-MM-DD');
      return;
    }
    row.patientUpdate = {
      ...(name ? { name } : {}),
      ...(sex ? { sex } : {}),
      ...(birthDate ? { birthDate } : {}),
    };
    row.description = [name, sex === 'male' ? '男' : sex === 'female' ? '女' : '', birthDate]
      .filter(Boolean)
      .join(' · ');
  }

  private parseMedication(raw: Record<string, unknown>, row: ParsedRow): void {
    const name = this.text(raw, ['药品名称', '药名', 'name']);
    if (!name) {
      row.status = 'error';
      row.errors.push('用药需填写药品名称');
      return;
    }
    row.med = {
      name,
      dose: this.number(raw, ['剂量', 'dose']) ?? undefined,
      doseUnit: this.text(raw, ['剂量单位', 'dose_unit', '单位']) || undefined,
      frequency: this.text(raw, ['频次', 'frequency']) || undefined,
      route: this.text(raw, ['途径', 'route']) || undefined,
      startDate: this.parseDate(this.text(raw, ['开始日期', 'start_date'])) ?? undefined,
      status:
        this.text(raw, ['状态', 'status']).toLowerCase() === 'stopped' ||
        this.text(raw, ['状态', 'status']).includes('停用')
          ? 'stopped'
          : 'active',
    };
    row.description = `${name}${row.med.dose !== undefined ? ` ${row.med.dose}` : ''}${row.med.doseUnit ?? ''}`;
  }

  private findPatient(
    patients: Patient[],
    users: Array<{ id: string; phone: string }>,
    externalPatientMap: Map<string, string>,
    row: ParsedRow,
  ): Patient | undefined {
    if (row.hisPatientId) {
      const patientId = externalPatientMap.get(row.hisPatientId);
      if (patientId) {
        const mapped = patients.find((patient) => patient.id === patientId);
        if (mapped) return mapped;
      }
    }
    if (row.patientId) {
      const byId = patients.find((patient) => patient.id === row.patientId);
      if (byId) return byId;
    }
    const phone = row.phone?.replace(/\s|-/g, '');
    if (!phone) {
      if (row.hisPatientId) {
        row.status = 'error';
        row.errors.push('HIS患者ID尚未关联平台患者，请补充手机号或平台患者ID');
      }
      return undefined;
    }
    const userIds = new Set(
      users
        .filter((item) => item.phone?.replace(/\s|-/g, '') === phone)
        .map((item) => item.id),
    );
    const matches = patients.filter(
      (patient) =>
        patient.phone?.replace(/\s|-/g, '') === phone ||
        userIds.has(patient.userId),
    );
    if (matches.length > 1) {
      row.status = 'error';
      row.errors.push('手机号匹配到多个患者，请使用患者ID');
      return undefined;
    }
    return matches[0];
  }

  private clientRequestId(raw: Record<string, unknown>, phone: string, patientId: string, time: string, type: string): string {
    const sourceId = this.text(raw, ['来源记录号', 'source_record_id', '记录号']);
    const key = sourceId || `${phone}|${patientId}|${time}|${type}|${JSON.stringify(raw)}`;
    return `his-import:${createHash('sha256').update(key).digest('hex').slice(0, 32)}`;
  }

  private text(raw: Record<string, unknown>, keys: string[]): string {
    for (const key of keys) {
      const value = raw[key];
      if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return value.toISOString();
      }
      if (value !== undefined && value !== null && String(value).trim()) {
        return String(value).trim();
      }
    }
    return '';
  }

  private number(raw: Record<string, unknown>, keys: string[]): number | null {
    const value = this.text(raw, keys);
    if (!value) return null;
    const parsed = Number(value.replace(/[^\d.-]/g, ''));
    return Number.isFinite(parsed) ? parsed : null;
  }

  private parseDate(value: string): string | null {
    if (!value) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const date = new Date(`${value}T00:00:00+08:00`);
      return Number.isNaN(date.getTime()) ? null : date.toISOString();
    }
    const normalized = value.includes('T') ? value : value.replace(' ', 'T');
    const withZone = /[zZ]|[+-]\d\d:\d\d$/.test(normalized) ? normalized : `${normalized}:00+08:00`;
    const date = new Date(withZone);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }

  private vitalType(value: string): MeasurementType | null {
    const text = value.toLowerCase();
    if (text.includes('血压') || text === 'bp') return 'blood_pressure';
    if (text.includes('血糖') || text === 'glucose') return 'glucose';
    if (text.includes('体重') || text === 'weight') return 'weight';
    if (text.includes('血氧') || text === 'spo2') return 'spo2';
    return null;
  }

  private glucoseTiming(value: string): string {
    if (value.includes('空腹') || value === 'fasting') return 'fasting';
    if (value.includes('餐后') || value === 'post_meal_2h') return 'post_meal_2h';
    if (value.includes('餐前') || value === 'pre_meal') return 'pre_meal';
    if (value.includes('睡前') || value === 'bedtime') return 'bedtime';
    if (value.includes('夜间') || value === 'nocturnal') return 'nocturnal';
    if (value.includes('随机') || value === 'random') return 'random';
    return 'unknown';
  }
}

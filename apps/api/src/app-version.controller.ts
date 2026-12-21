import { Controller, Get, Header, NotFoundException, Param, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Public } from './common/public.decorator';

@Public()
@Controller('app')
export class AppVersionController {
  @Get('clinician-version')
  @Header('Cache-Control', 'no-store')
  clinicianVersion() {
    return {
      platform: 'android',
      applicationId: 'com.chroniccare.clinician',
      versionName: process.env.CLINICIAN_APP_VERSION ?? '4.6.0',
      versionCode: Number(process.env.CLINICIAN_APP_BUILD ?? 44),
      apkUrl:
        process.env.CLINICIAN_APP_APK_URL ??
        'https://clinician.jlin10254.ccwu.cc/downloads/shunxin-clinician-4.6.0.apk',
      size: 3753422,
      sha256:
        '2D84C1D1A5B68BF3F0BB19A602A8E28389393FFE5BFB945982F9F0DB52DD72C4',
      notes: '自动登录、患者 360 稳定性、跨端体验改进',
      releasedAt: '2026-11-28T15:30:00+08:00',
    };
  }

  @Get('download/:platform')
  downloadApk(
    @Param('platform') platform: string,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const allowed = {
      patient: 'shunxin-patient-4.4.4.apk',
      clinician: 'shunxin-clinician-4.5.1.apk',
      partner: 'shunxin-partner-4.3.0.apk',
    } as const;
    const fileName = allowed[platform as keyof typeof allowed];
    if (!fileName) throw new NotFoundException('APK not found');
    const filePath = join('/app/AppUpdates', fileName);
    if (!existsSync(filePath)) throw new NotFoundException('APK not found');
    const stat = statSync(filePath);
    response.setHeader('Content-Type', 'application/vnd.android.package-archive');
    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('Cache-Control', 'public, max-age=3600');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${fileName}"`,
    );
    const range = request.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) {
        response.status(416).setHeader('Content-Range', `bytes */${stat.size}`);
        response.end();
        return;
      }
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2]
        ? Math.min(Number(match[2]), stat.size - 1)
        : stat.size - 1;
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end < start ||
        start >= stat.size
      ) {
        response.status(416).setHeader('Content-Range', `bytes */${stat.size}`);
        response.end();
        return;
      }
      response.status(206);
      response.setHeader('Content-Length', end - start + 1);
      response.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
      createReadStream(filePath, { start, end }).pipe(response);
      return;
    }
    response.setHeader('Content-Length', stat.size);
    createReadStream(filePath).pipe(response);
  }

  @Get('partner-version')
  @Header('Cache-Control', 'no-store')
  partnerVersion() {
    return {
      platform: 'android',
      applicationId: 'com.chroniccare.partner',
      versionName: process.env.PARTNER_APP_VERSION ?? '4.5.0',
      versionCode: Number(process.env.PARTNER_APP_BUILD ?? 31),
      apkUrl:
        process.env.PARTNER_APP_APK_URL ??
        'https://partner.jlin10254.ccwu.cc/downloads/shunxin-partner-4.5.0-r2.apk',
      size: 3610824,
      sha256:
        'CADC7ADBD8D1A3939EA62AB62DFB8FFF7246E5D8919CF717BE9D03B4AA97DE57',
      notes: '自动登录、合作方稳定性和患者趋势改进',
      releasedAt: '2026-11-28T15:30:00+08:00',
    };
  }

  @Get('patient-version')
  @Header('Cache-Control', 'no-store')
  patientVersion() {
    return {
      platform: 'android',
      applicationId: 'com.chroniccare.patient',
      versionName: process.env.PATIENT_APP_VERSION ?? '5.4.6',
      versionCode: Number(process.env.PATIENT_APP_BUILD ?? 49),
      apkUrl:
        process.env.PATIENT_APP_APK_URL ??
        'https://care.jlin10254.ccwu.cc/downloads/shunxin-patient-5.4.6.apk',
      size: 3795914,
      sha256:
        'CF79B4F82A0F67E185E4F8FB674204A7716CC7666D86FBEF215B4A3801916C3A',
      notes: '餐后 2 小时进餐时间、血糖趋势显示与记录稳定性修复',
      releasedAt: '2026-11-28T15:30:00+08:00',
    };
  }
}

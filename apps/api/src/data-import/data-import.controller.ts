import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { HeavyTaskGuard } from '../common/heavy-task.guard';
import { AuthUser } from '../common/auth.types';
import { DataImportService } from './data-import.service';

@Roles('gp', 'specialist', 'org_admin')
@Controller('clinician/imports')
export class DataImportController {
  constructor(private readonly dataImport: DataImportService) {}

  @Get('identifiers')
  identifiers(@CurrentUser() user: AuthUser) {
    return this.dataImport.identifiers(user);
  }

  @Get('patients')
  patients(@CurrentUser() user: AuthUser, @Query('q') q?: string) {
    return this.dataImport.searchPatients(user, q ?? '');
  }

  @Post('identifiers/import/preview')
  @UseGuards(HeavyTaskGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  previewIdentifiers(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.dataImport.previewIdentifiers(user, file);
  }

  @Post('identifiers/import')
  @UseGuards(HeavyTaskGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  importIdentifiers(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.dataImport.importIdentifiers(user, file);
  }

  @Post('identifiers')
  linkIdentifier(
    @CurrentUser() user: AuthUser,
    @Body() body: { externalPatientId?: string; patientId?: string },
  ) {
    return this.dataImport.linkIdentifier(user, body);
  }

  @Delete('identifiers/:id')
  unlinkIdentifier(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.dataImport.unlinkIdentifier(user, id);
  }

  @Get('batches')
  batches(@CurrentUser() user: AuthUser) {
    return this.dataImport.batches(user);
  }

  @Get('batches/:id')
  batch(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.dataImport.batch(user, id);
  }

  @Post('batches/:id/rollback')
  rollback(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.dataImport.rollback(user, id);
  }

  @Get('template')
  template(@Res() res: Response) {
    const buffer = this.dataImport.template();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="hospital-data-import-template.xlsx"',
    );
    res.send(buffer);
  }

  @Post('preview')
  @UseGuards(HeavyTaskGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  preview(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.dataImport.preview(user, file);
  }

  @Post('commit-async')
  @UseGuards(HeavyTaskGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  commitAsync(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.dataImport.createImportJob(user, file);
  }

  @Get('jobs')
  importJobHistory(@CurrentUser() user: AuthUser) {
    return this.dataImport.importJobHistory(user);
  }

  @Get('jobs/:id')
  importJob(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.dataImport.importJobStatus(user, id);
  }

  @Post('commit')
  @UseGuards(HeavyTaskGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  commit(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.dataImport.commit(user, file);
  }
}

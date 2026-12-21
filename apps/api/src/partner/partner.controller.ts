import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Public } from '../common/public.decorator';
import {
  CreatePartnerEngagementDto,
  CreatePartnerEscalationDto,
} from './partner.dto';
import { PartnerGuard } from './partner.guard';
import { PartnerService } from './partner.service';

@Public()
@Controller('partner')
@UseGuards(PartnerGuard)
export class PartnerController {
  constructor(private readonly partners: PartnerService) {}

  @Get('assignments')
  assignments(@Req() request: any) {
    return this.partners.partnerAssignments(request.partnerOrg.id);
  }

  @Get('patients/:patientId/lifestyle')
  lifestyle(@Req() request: any, @Param('patientId') patientId: string) {
    return this.partners.partnerLifestyle(
      request.partnerOrg.id,
      patientId,
    );
  }

  @Get('report/monthly')
  monthlyReport(@Req() request: any, @Query('month') month?: string) {
    return this.partners.monthlyReport(request.partnerOrg.id, month);
  }

  @Get('report/monthly.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header(
    'Content-Disposition',
    'attachment; filename="partner-monthly-report.csv"',
  )
  monthlyReportCsv(@Req() request: any, @Query('month') month?: string) {
    return this.partners.monthlyReportCsv(request.partnerOrg.id, month);
  }

  @Get('engagements')
  engagements(@Req() request: any) {
    return this.partners.engagements(request.partnerOrg.id);
  }

  @Post('engagements')
  createEngagement(
    @Req() request: any,
    @Body() dto: CreatePartnerEngagementDto,
  ) {
    return this.partners.createEngagement(request.partnerOrg.id, dto);
  }

  @Get('escalations')
  escalations(@Req() request: any) {
    return this.partners.escalations(request.partnerOrg.id);
  }

  @Post('escalations')
  createEscalation(
    @Req() request: any,
    @Body() dto: CreatePartnerEscalationDto,
  ) {
    return this.partners.createEscalation(request.partnerOrg.id, dto);
  }
}

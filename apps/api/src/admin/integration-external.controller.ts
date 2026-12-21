import {
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../common/public.decorator';
import { FhirService } from './fhir.service';
import { IntegrationService } from './integration.service';
import { IntegrationAuthService } from './integration-auth.service';

@Public()
@Controller('integration')
export class IntegrationExternalController {
  constructor(
    private readonly fhir: FhirService,
    private readonly integration: IntegrationService,
    private readonly auth: IntegrationAuthService,
  ) {}

  @Get('fhir/metadata')
  metadata() {
    return this.fhir.capabilityStatement();
  }

  @Get('fhir/Patient/:id')
  async patient(@Req() req: Request, @Param('id') id: string) {
    await this.auth.authenticate(
      req.headers as Record<string, string | string[]>,
    );
    return this.fhir.patient(id);
  }

  @Get('fhir/Patient/:id/$everything')
  async patientEverything(@Req() req: Request, @Param('id') id: string) {
    await this.auth.authenticate(
      req.headers as Record<string, string | string[]>,
    );
    return this.fhir.patientEverything(id);
  }

  @Get('outbox')
  async outbox(@Req() req: Request) {
    await this.auth.authenticate(
      req.headers as Record<string, string | string[]>,
    );
    return this.integration.list();
  }

  @Post('outbox/:id/ack')
  @HttpCode(201)
  async ack(@Req() req: Request, @Param('id') id: string) {
    await this.auth.authenticate(
      req.headers as Record<string, string | string[]>,
    );
    return this.integration.ackExternal(id);
  }
}

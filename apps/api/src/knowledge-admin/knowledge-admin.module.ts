import { Module } from '@nestjs/common';
import { PartnerModule } from '../partner/partner.module';
import { KnowledgeAdminController } from './knowledge-admin.controller';
import { KnowledgeAdminService } from './knowledge-admin.service';
import { KbReleaseService } from './kb-release.service';
import { KbActivationService } from './kb-activation.service';

@Module({
  imports: [PartnerModule],
  controllers: [KnowledgeAdminController],
  providers: [KnowledgeAdminService, KbReleaseService, KbActivationService],
})
export class KnowledgeAdminModule {}

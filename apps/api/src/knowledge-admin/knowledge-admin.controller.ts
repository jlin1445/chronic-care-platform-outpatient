import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { AuthUser } from '../common/auth.types';
import { KnowledgeAdminService } from './knowledge-admin.service';

@Roles(
  'org_admin',
  'region_admin',
  'district_admin',
  'network_admin',
  'city_admin',
  'sys_admin',
)
@Controller('admin/knowledge-admin')
export class KnowledgeAdminController {
  constructor(private readonly knowledge: KnowledgeAdminService) {}

  @Get('overview')
  overview(@CurrentUser() user: AuthUser) {
    void user;
    return this.knowledge.overview();
  }

  @Get('search')
  search(@Query('source') source = 'chronic', @Query('q') q = '') {
    return this.knowledge.search(source, q);
  }

  @Get('cgm/llm')
  getCgmLlm() {
    return this.knowledge.getCgmLlm();
  }

  @Post('cgm/llm')
  setCgmLlm(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.knowledge.setCgmLlm(user, body);
  }

  @Get('router')
  routerStatus() {
    return this.knowledge.routerStatus();
  }

  @Get('release-service')
  releaseService() {
    return this.knowledge.releaseServiceHealth();
  }

  @Get('artifacts')
  artifacts() {
    return this.knowledge.artifacts();
  }

  @Post('cgm/artifacts/:id/rollback')
  rollbackCgmArtifact(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.knowledge.rollbackCgmArtifact(user, id);
  }

  @Post('cgm/artifacts/:id/activate')
  activateCgmArtifact(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.knowledge.activateCgmArtifact(user, id);
  }

  @Post('traffic')
  setTraffic(@CurrentUser() user: AuthUser, @Body() body: { greenPercent?: number }) {
    return this.knowledge.setTraffic(user, Number(body?.greenPercent ?? 0));
  }

  @Get('artifacts/:id/preflight')
  preflight(@Param('id') id: string) {
    return this.knowledge.preflightArtifact(id);
  }

  @Post('artifacts/:id/rollback')
  rollbackArtifact(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.knowledge.rollbackArtifact(user, id);
  }

  @Post('artifacts/:id/activate')
  activateArtifact(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.knowledge.activateArtifact(user, id);
  }

  @Post('artifacts')
  uploadArtifact(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.knowledge.uploadArtifact(user, body);
  }

  @Get('quality')
  quality() {
    return this.knowledge.quality();
  }

  @Get('releases')
  releases() {
    return this.knowledge.releases();
  }

  @Post('releases')
  stageRelease(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.knowledge.stageRelease(user, body);
  }

  @Post('releases/:id/approve')
  approveRelease(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { notes?: string },
  ) {
    return this.knowledge.approveRelease(user, id, body?.notes);
  }

  @Post('releases/:id/:status')
  recordRelease(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('status') status: string,
    @Body() body: { notes?: string },
  ) {
    return this.knowledge.recordRelease(
      user,
      id,
      status === 'rolled_back' ? 'rolled_back' : 'published',
      body?.notes,
    );
  }

  @Get('cgm/detail')
  cgmDetail() {
    return this.knowledge.cgmDetail();
  }

  @Get('cgm/queue')
  cgmQueue() {
    return this.knowledge.cgmQueue();
  }
}

import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Ip,
  Post,
} from '@nestjs/common';
import { Public } from '../common/public.decorator';
import { DeveloperVerifyDto } from './developer.dto';
import { DeveloperService } from './developer.service';

@Public()
@Controller('developer')
export class DeveloperController {
  constructor(private readonly developer: DeveloperService) {}

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  verify(@Body() body: DeveloperVerifyDto, @Ip() ip: string) {
    return this.developer.verify(body.accessKey, ip);
  }

  @Get('diagnostics')
  diagnostics(@Headers('authorization') authorization?: string) {
    return this.developer.diagnostics(authorization);
  }
}

import {
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { PartnerService } from './partner.service';

@Injectable()
export class PartnerGuard implements CanActivate {
  constructor(private readonly partners: PartnerService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const apiKey = request.headers['x-partner-key'];
    const organization = await this.partners.authenticate(
      Array.isArray(apiKey) ? apiKey[0] : String(apiKey ?? ''),
    );
    request.partnerOrg = organization;
    return true;
  }
}

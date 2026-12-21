import { Role } from '../store/store.types';

export interface JwtPayload {
  sub: string;
  tenantId: string;
  role: Role;
  name: string;
  patientId?: string;
  partnerOrgId?: string;
  partnerRole?: string;
  organizationId?: string;
  organizationName?: string;
  partnerOrgName?: string;
  tokenVersion?: number;
  purpose?: string;
  iat?: number;
  exp?: number;
}

export interface AuthUser extends JwtPayload {
  userId: string;
}

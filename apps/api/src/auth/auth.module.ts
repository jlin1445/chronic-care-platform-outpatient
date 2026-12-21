import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AccountController } from './account.controller';
import { AuthService } from './auth.service';
import { PatientActivationService } from './patient-activation.service';

@Module({
  imports: [
    JwtModule.register({
      secret: process.env.JWT_ACCESS_SECRET ?? 'dev-only-change-me',
      signOptions: { expiresIn: 900 },
    }),
  ],
  controllers: [AuthController, AccountController],
  providers: [AuthService, PatientActivationService],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}

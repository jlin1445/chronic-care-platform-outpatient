import { Global, Module } from '@nestjs/common';
import { AppConfigModule } from '../config/config.module';
import { StoreService } from './store.service';

@Global()
@Module({
  imports: [AppConfigModule],
  providers: [StoreService],
  exports: [StoreService],
})
export class StoreModule {}

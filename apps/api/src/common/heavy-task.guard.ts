import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { hostname } from 'node:os';
import { StoreService } from '../store/store.service';

const active = new Map<string, number>();
const activeByScope = new Map<string, number>();

export function heavyTaskSnapshot() {
  return {
    activeImports: activeByScope.get('import') ?? 0,
    activeExports: activeByScope.get('export') ?? 0,
  };
}

function release(key: string, scope: string): void {
  const keyCount = (active.get(key) ?? 1) - 1;
  if (keyCount <= 0) active.delete(key);
  else active.set(key, keyCount);

  const scopeCount = (activeByScope.get(scope) ?? 1) - 1;
  if (scopeCount <= 0) activeByScope.delete(scope);
  else activeByScope.set(scope, scopeCount);
}

/**
 * Keeps a single large import, or too many simultaneous exports, from
 * consuming the API event loop and starving ordinary patient requests.
 *
 * This is intentionally process-local for the current single-instance
 * deployment. When the API is scaled out, move the counters to Redis.
 */
@Injectable()
export class HeavyTaskGuard implements CanActivate {
  constructor(private readonly store: StoreService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const path = String(request.route?.path ?? request.path ?? '');
    const user = request.user ?? {};
    const isImport = path.includes('imports') || path.includes('identifiers');
    const scope = isImport ? 'import' : 'export';
    const key = isImport
      ? `import:${user.tenantId ?? 'unknown'}`
      : `export:${user.userId ?? 'unknown'}`;
    const maxScope = isImport ? 1 : 2;
    const maxKey = 1;

    if (
      (activeByScope.get(scope) ?? 0) >= maxScope ||
      (active.get(key) ?? 0) >= maxKey
    ) {
      throw new ServiceUnavailableException({
        code: 'HEAVY_TASK_BUSY',
        message: isImport
          ? '当前已有导入任务在执行，请稍后重试'
          : '当前导出任务较多，请稍后重试',
      });
    }

    active.set(key, (active.get(key) ?? 0) + 1);
    activeByScope.set(scope, (activeByScope.get(scope) ?? 0) + 1);

    let released = false;
    const done = () => {
      if (released) return;
      released = true;
      release(key, scope);
    };
    response.once('finish', done);
    response.once('close', done);
    return true;
  }
}

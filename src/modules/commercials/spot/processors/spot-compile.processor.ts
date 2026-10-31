import { Injectable } from '@nestjs/common';
import { SpotCompileJob, SpotCompileService } from '../services/spot-compile.service';

/** Consumer da fila `mc.spot`, payload `kind: 'compile'` (design 15.2): delega ao compilador. */
@Injectable()
export class SpotCompileProcessor {
  constructor(private readonly compiler: SpotCompileService) {}

  process(job: SpotCompileJob): Promise<void> {
    return this.compiler.compile(job);
  }
}

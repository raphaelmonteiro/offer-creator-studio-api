import { Injectable } from '@nestjs/common';
import { SpotAssembleJob, SpotAssemblyJobService } from '../services/spot-assembly-job.service';

/** Consumer da fila `mc.render`, payload `type: 'spot_assemble'` (design 15.2): montagem do spot. */
@Injectable()
export class SpotAssembleProcessor {
  constructor(private readonly jobs: SpotAssemblyJobService) {}

  process(job: SpotAssembleJob): Promise<void> {
    return this.jobs.run(job);
  }
}

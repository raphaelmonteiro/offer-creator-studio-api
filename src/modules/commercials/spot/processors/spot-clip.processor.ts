import { Injectable } from '@nestjs/common';
import { SpotClipJob, SpotClipService } from '../services/spot-clip.service';

/** Consumer da fila `mc.spot`, payload `kind: 'clip'` (design 15.2): uma rodada de clipes. */
@Injectable()
export class SpotClipProcessor {
  constructor(private readonly clips: SpotClipService) {}

  process(job: SpotClipJob): Promise<void> {
    return this.clips.runRound(job);
  }
}

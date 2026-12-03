import { ConflictException } from '@nestjs/common';

/** 409 `REVISION_CONFLICT` do vídeo e do rascunho da peça: a revisão mudou em outra aba, `details.currentRevision` traz a de agora. */
export const revisionConflict = (currentRevision: number): ConflictException =>
  new ConflictException({
    code: 'REVISION_CONFLICT',
    message: 'O vídeo foi alterado em outra aba. Recarregue e tente de novo.',
    details: { currentRevision },
  });

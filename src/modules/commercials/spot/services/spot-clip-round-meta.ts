import { mcFailurePresentation } from '../../domain/mc-failure-messages';
import { McSpotExecution } from '../entities/mc-spot-execution.entity';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { composedClipOf } from '../domain/spot-composed-clip-of';
import type { SpotDocument } from '../domain/spot-document';
import { buildPresetPrompt } from '../domain/spot-presets';
import type { ClipContext } from './spot-clip-candidate.service';
import { RoundInputs, RoundMeta } from './spot-clip-inputs.service';

/** O que o submit usa da rodada: leitura da entrada (fundo/lado/razão) e as URLs já enviadas. */
export interface SubmitRound {
  inputs: RoundMeta;
  uploads: NonNullable<ReturnType<typeof uploadsOf>>;
}

export function roundMetaOf(inputs: RoundInputs): RoundMeta {
  const { aspectRatio, background, side, checkedByVision, keyColor } = inputs;
  return { aspectRatio, background, side, checkedByVision, ...(keyColor ? { keyColor } : {}) };
}

export function savedInputsOf(execution: McSpotExecution): RoundMeta | null {
  const saved = (execution.meta as { roundInputs?: RoundMeta } | null)?.roundInputs;
  return saved?.background && saved.side ? saved : null;
}

/**
 * Põe `composed` (cor-chave e enquadramento) em cada contexto da rodada depois que a entrada do motor existe: os contextos
 * nascem antes dela, e o ingest roda na mesma execução do submit (change 62, task 1.9). Nos modos atuais não muda nada.
 */
export function withComposed(
  contexts: ClipContext[],
  document: SpotDocument,
  inputs: Pick<RoundMeta, 'keyColor'>,
): void {
  const composed = composedClipOf(document, inputs);
  if (!composed) return;
  for (const ctx of contexts) ctx.composed = composed;
}

export function uploadsOf(execution: McSpotExecution) {
  const uploads = (execution.meta as { uploads?: { imageUrl: string; audioUrl: string } } | null)
    ?.uploads;
  return uploads?.imageUrl && uploads.audioUrl ? uploads : null;
}

/** Mesmo motivo nas duas tomadas → esse motivo (ex.: sem saldo); misto → "as duas gravações não saíram". */
export function roundFailure(rows: Array<Pick<McSpotCandidate, 'failure'>>) {
  const codes = new Set(
    rows.map((r) => (r.failure as { code?: string } | null)?.code ?? 'unknown'),
  );
  const same = codes.size === 1 ? [...codes][0] : null;
  const known = same && rows[0].failure ? (rows[0].failure as Record<string, unknown>) : null;
  if (known)
    return { ...(known as { code: string; message: string }), at: new Date().toISOString() };
  const presentation = mcFailurePresentation('spot_candidates_failed');
  return {
    code: 'spot_candidates_failed',
    message: presentation?.message ?? '',
    action: presentation?.action ?? 'refazer',
    at: new Date().toISOString(),
  };
}

/** Prompt do preset desta tomada (variante própria); `null` em motor sem prompt (OmniHuman). */
export function candidatePrompt(ctx: ClipContext, inputs: RoundMeta): string | null {
  if (!ctx.engine.prompt.supported) return null;
  const document = migrateSpotDocument(ctx.version.document);
  const variant = (ctx.execution.meta as { variantIndex?: number } | null)?.variantIndex;
  return buildPresetPrompt({
    preset: document.plan.preset,
    subject: document.character.subject,
    background: inputs.background,
    side: inputs.side,
    variantIndex: Number(variant ?? ctx.candidate.idx),
  });
}

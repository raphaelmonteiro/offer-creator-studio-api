import { SpotRuleError } from './spot-errors';
import { freeTextBeat } from './spot-document.builder';
import { composeBlocksOf } from './spot-compose-blocks-of';
import { composeCoverageRegions } from './spot-compose-coverage';
import type { SpotComposeCard, SpotComposeDescriptor } from './spot-compose-descriptor';
import { composedSpeechLines } from './spot-compose-speech';
import {
  buildTypedOfferBeat,
  SPOT_DOCUMENT_SCHEMA_VERSION,
  SpotBeat,
  SpotBox,
  SpotDocument,
  SpotOfferBeat,
  SpotPreset,
} from './spot-document';
import { SPOT_PIECE_SIZE } from './spot-piece-layout';
import type { SpotTier } from '../entities/mc-spot.entity';

/** O que a criação do vídeo junta para montar o documento do spot composto (todos os dados já carregados e conferidos). */
export interface SpotComposedDocumentInput {
  /** O rascunho salvo: `title`, `tier` e `preset` são os dele. */
  draft: { id: string; title: string; tier: SpotTier; preset: SpotPreset };
  descriptor: SpotComposeDescriptor;
  /** sha-256 do descritor congelado. */
  descriptorHash: string;
  /** O personagem como o spot de hoje o guarda (kit, ficha, voz): vem da ficha fixada na criação. */
  character: SpotDocument['character'];
  art: {
    backAssetId: string;
    foregroundAssetId: string | null;
    flatAssetId: string;
    /** sha-256 da arte achatada, a que o motor e o destaque leem. */
    flatHash: string;
  };
  /** O que o operador viu no diálogo "Criar o vídeo". */
  estimate: { usd: number; durationS: number };
  /** URL da foto de cada `galleryImageId` dos cards falados (`null` quando não há). */
  imageUrls: ReadonlyMap<string, string>;
}

/** Os cards do descritor pelo id (a fala só tem o id do card, e o beat guarda a foto, a unidade e o preço "de"). */
function cardsById(descriptor: SpotComposeDescriptor): Map<string, SpotComposeCard> {
  return new Map(
    composeBlocksOf(descriptor, 'offers')
      .flatMap((block) => block.cards)
      .map((card) => [card.id, card]),
  );
}

/**
 * Os beats da fala (D-10 da 56, C-8 da 60): a abertura se tiver texto, uma oferta por card falado na ordem da fala,
 * com o id do card no beat e o texto de `composedSpeechLines`, e o fechamento se tiver texto. O texto do descritor é o
 * que a 60 monta na tela (sugerido ou do operador); abertura vazia não gera beat, como a estimativa já contou.
 */
function composedBeats(input: SpotComposedDocumentInput): SpotBeat[] {
  const cards = cardsById(input.descriptor);
  return composedSpeechLines(input.descriptor).flatMap((line): SpotBeat[] => {
    if (line.kind !== 'offer') return [freeTextBeat(line.kind, line.text)];
    const card = cards.get(line.cardId);
    const beat: SpotOfferBeat = buildTypedOfferBeat(card.id, {
      galleryImageId: card.galleryImageId,
      name: card.name,
      price: card.price,
      unit: card.unit,
      imageUrl: input.imageUrls.get(card.galleryImageId) ?? null,
    });
    return [{ ...beat, snapshot: { ...beat.snapshot, originalPrice: card.originalPrice } }];
  });
}

/** A parte do personagem que aparece no quadro: o retângulo dele cortado na borda da peça (ele pode passar dela). */
function visibleCharacterRegion(descriptor: SpotComposeDescriptor): SpotBox {
  const [character] = composeBlocksOf(descriptor, 'character');
  if (character) {
    const { x, y, w, h } = character.rect;
    const left = Math.max(0, x);
    const top = Math.max(0, y);
    const right = Math.min(1, x + w);
    const bottom = Math.min(1, y + h);
    if (right > left && bottom > top) return { x: left, y: top, w: right - left, h: bottom - top };
  }
  throw new SpotRuleError(
    'SPOT_COMPOSE_NOT_READY',
    'A peça tem pendências. Resolva-as para criar o vídeo.',
  );
}

/**
 * O documento v3 do spot composto (D-10, D-19, C-4; puro): `art.kind: "composed"` com o plano de trás em `assetId` e o
 * rascunho, o descritor e o hash, os planos e a estimativa em `art.composed`; `mode: "over_art"` e
 * `contextSource: "composite"` (o personagem não está na arte); cobertura derivada do descritor (`source: "layout"`,
 * nenhuma detecção); região = a parte visível do personagem no quadro; ofertas e fala por `composedSpeechLines`.
 * Devolve também o título do spot, que é o do rascunho. O descritor guarda o enquadramento e o corte do personagem.
 */
export function buildComposedSpotDocument(input: SpotComposedDocumentInput): {
  title: string;
  document: SpotDocument;
} {
  const { descriptor } = input;
  const { widthPx, heightPx } = SPOT_PIECE_SIZE[descriptor.format];
  const document: SpotDocument = {
    schemaVersion: SPOT_DOCUMENT_SCHEMA_VERSION,
    art: {
      kind: 'composed',
      assetId: input.art.backAssetId,
      sourceArt: null,
      widthPx,
      heightPx,
      aspectRatio: descriptor.format,
      hash: input.art.flatHash,
      composed: {
        draftId: input.draft.id,
        descriptor: structuredClone(descriptor),
        descriptorHash: input.descriptorHash,
        foregroundAssetId: input.art.foregroundAssetId,
        flatAssetId: input.art.flatAssetId,
        estimate: input.estimate,
      },
    },
    character: input.character,
    tier: input.draft.tier,
    mode: 'over_art',
    contextSource: 'composite',
    region: visibleCharacterRegion(descriptor),
    coverage: {
      status: 'confirmed',
      source: 'layout',
      regions: composeCoverageRegions(descriptor),
    },
    beats: composedBeats(input),
    plan: { preset: input.draft.preset, candidatesPerRound: 2 },
    coverageMoments: [],
    finish: {
      vignette: false,
      backgroundPreset: 'none',
      channel: null,
      music: false,
      captions: false,
    },
  };
  return { title: input.draft.title, document };
}

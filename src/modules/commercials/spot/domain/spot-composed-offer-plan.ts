import { HttpException, HttpStatus } from '@nestjs/common';
import { composeBlocksOf } from './spot-compose-blocks-of';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import { composedCardChange, SpotComposedCardChange } from './spot-composed-card-change';
import { composedChangeInvalid } from './spot-composed-recapture-errors';
import type { SpotComposedUploadMeta } from './spot-composed-upload-meta';
import { buildTypedOfferBeat, SpotDocument, SpotOfferBeat } from './spot-document';

/** O que o `update_offer` do spot composto faz com a arte recapturada: o documento novo e se a fala do card muda. */
export interface SpotComposedOfferPlan {
  change: SpotComposedCardChange;
  /** O documento da versão nova: a arte, o descritor e o hash novos, e o beat do card se ele é falado. */
  document: SpotDocument;
  /** A fala do card muda (nome ou preço por): precisa de TTS, conferência e clipe novo. Falso: só a arte, 0 crédito. */
  speechChanged: boolean;
  /** O beat de oferta antes e depois da troca; só para card falado. */
  beats: { old: SpotOfferBeat; next: SpotOfferBeat } | null;
}

const offerNotInUpload = () =>
  new HttpException(
    {
      code: 'VALIDATION_ERROR',
      message: 'offerBeatId: não é o card da arte enviada.',
    },
    HttpStatus.BAD_REQUEST,
  );

/** O beat novo do card falado: nome, preço, unidade e preço "de" do card, e a foto que o beat já tinha. */
function nextOfferBeat(old: SpotOfferBeat, descriptor: SpotComposeDescriptor): SpotOfferBeat {
  const [source] = composeBlocksOf(descriptor, 'offers')
    .flatMap((block) => block.cards)
    .filter((candidate) => candidate.id === old.id);
  const beat = buildTypedOfferBeat(old.id, {
    galleryImageId: source.galleryImageId,
    name: source.name,
    price: source.price,
    unit: source.unit,
    imageUrl: old.snapshot.imageUrl,
  });
  return { ...beat, snapshot: { ...beat.snapshot, originalPrice: source.originalPrice } };
}

/** O documento com a arte recapturada: os planos, o hash da arte achatada, o descritor e o hash dele (a estimativa e o rascunho ficam). */
function withUploadedArt(
  document: SpotDocument,
  upload: SpotComposedUploadMeta,
): SpotDocument['art'] {
  const { composed } = document.art;
  return {
    ...document.art,
    assetId: upload.backAssetId,
    hash: upload.flatHash,
    composed: {
      ...composed,
      descriptor: structuredClone(upload.descriptor),
      descriptorHash: upload.descriptorHash,
      foregroundAssetId: upload.foregroundAssetId,
      flatAssetId: upload.flatAssetId,
    },
  };
}

/**
 * O `update_offer` do spot composto com a arte recapturada (D-19; puro): confere de novo, contra o descritor da versão
 * corrente, que o upload muda um card só nos campos permitidos (`composedCardChange`: uma versão nova entre o upload e agora
 * desfaz a base), que o `offerBeatId` do pedido é esse card e monta o documento da versão nova. Card falado leva o beat
 * novo; a fala só muda se o nome ou o preço por mudaram (a unidade e o preço "de" só aparecem na arte, e então o
 * clipe fica). Card "só na tela" não tem beat. A cobertura não muda: os retângulos dos cards são os mesmos.
 */
export function planComposedOffer(
  document: SpotDocument,
  upload: SpotComposedUploadMeta,
  offerBeatId: string,
): SpotComposedOfferPlan {
  if (document.art.kind !== 'composed' || !document.art.composed) throw composedChangeInvalid();
  const change = composedCardChange(document.art.composed.descriptor, upload.descriptor);
  if (change.cardId !== offerBeatId) throw offerNotInUpload();
  const art = withUploadedArt(document, upload);
  if (!change.spoken)
    return { change, document: { ...document, art }, speechChanged: false, beats: null };
  const old = document.beats.find((beat) => beat.kind === 'offer' && beat.id === change.cardId);
  if (old?.kind !== 'offer') throw composedChangeInvalid();
  const next = nextOfferBeat(old, upload.descriptor);
  const beats = document.beats.map((beat) => (beat.id === old.id ? next : beat));
  return {
    change,
    document: { ...document, art, beats },
    speechChanged:
      old.snapshot.name !== next.snapshot.name || old.snapshot.price !== next.snapshot.price,
    beats: { old, next },
  };
}

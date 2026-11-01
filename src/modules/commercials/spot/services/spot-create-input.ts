import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { BuildSpotDocumentInput } from '../domain/spot-document.builder';
import { CreateSpotDto } from '../dto/create-spot.dto';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { SpotMode, SpotTier } from '../entities/mc-spot.entity';
import type { ResolvedSpotSource } from './spot-create-source.service';

/** Entrada do construtor do documento: personagem congelado da Bíblia + o que veio no corpo. */
export function spotDocumentInput(args: {
  dto: CreateSpotDto;
  kit: McCharacterKit;
  bible: McCharacterBibleVersion;
  source: ResolvedSpotSource;
  tier: SpotTier;
  mode: SpotMode;
  origin: 'mascot' | 'logo';
}): BuildSpotDocumentInput {
  const { dto, kit, bible, source } = args;
  return {
    art: source.art,
    character: {
      kitId: kit.id,
      bibleVersion: bible.version,
      bibleVersionId: bible.id,
      masterViewAssetId: bible.masterViewAssetId as string,
      voiceId: bible.voiceId as string,
      voiceDelivery: bible.voiceDelivery,
      lexicon: bible.lexicon,
      subject: String((bible.sheet as { subject?: string }).subject ?? ''),
      origin: args.origin,
    },
    tier: args.tier,
    mode: args.mode,
    contextSource: source.contextSource,
    products: source.products,
    offerBeats: source.offerBeats,
    opening: dto.opening,
    closing: dto.closing,
    preset: dto.preset ?? 'apresenta',
    region: source.region,
    coverage: source.coverage,
    finish: dto.finish,
  };
}

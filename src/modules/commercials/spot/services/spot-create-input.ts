import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { BuildSpotDocumentInput } from '../domain/spot-document.builder';
import { CreateSpotDto } from '../dto/create-spot.dto';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { SpotMode, SpotTier } from '../entities/mc-spot.entity';

/** Entrada do construtor do documento: personagem congelado da Bíblia + o que veio no corpo. */
export function spotDocumentInput(args: {
  dto: CreateSpotDto;
  kit: McCharacterKit;
  bible: McCharacterBibleVersion;
  art: BuildSpotDocumentInput['art'];
  products: BuildSpotDocumentInput['products'];
  tier: SpotTier;
  mode: SpotMode;
  origin: 'mascot' | 'logo';
}): BuildSpotDocumentInput {
  const { dto, kit, bible } = args;
  return {
    art: args.art,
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
    contextSource: dto.contextSource ?? 'art_as_is',
    products: args.products,
    opening: dto.opening,
    closing: dto.closing,
    preset: dto.preset ?? 'apresenta',
    region: dto.region,
    coverage: dto.coverage?.regions,
    finish: dto.finish,
  };
}

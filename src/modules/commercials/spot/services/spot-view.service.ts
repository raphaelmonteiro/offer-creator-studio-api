import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { VoiceCatalogEntry } from '../../../../shared/voice/voice-catalog.entity';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { beatSpokenText } from '../domain/spot-beats';
import { SpotCompiled } from '../domain/spot-compiled';
import { SpotDocument } from '../domain/spot-document';
import { SPOT_GENERATE_ANOTHER_MAX } from '../domain/spot-limits';
import { SpotStatus } from '../domain/spot-state-machine';
import { candidateView, spokenNotes } from '../domain/spot-candidate-view';
import { spotEngines } from '../domain/spot-engine-config';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { composedArtView, type SpotComposedView } from './spot-composed-view';

export type SpotDocumentView = Omit<SpotDocument, 'art' | 'character' | 'coverage'> & {
  art: {
    kind: SpotDocument['art']['kind'];
    url: string;
    sourceArt: { kind: string; id: string; pageIndex: number } | null;
    widthPx: number;
    heightPx: number;
    aspectRatio: string;
    /** Só em `kind: 'generated'`: o que a tela precisa para rotular a peça (sem ids internos). */
    piece?: Omit<NonNullable<SpotDocument['art']['piece']>, 'itemBeatIds'>;
    /** Só em `kind: 'composed'`: o descritor congelado, o rascunho de origem e as artes, sem ids de asset (62, 1.18). */
    composed?: SpotComposedView;
  };
  character: {
    kitId: string;
    bibleVersion: number;
    origin: 'mascot' | 'logo';
    masterViewUrl: string;
    voice: { id: string; name: string } | null;
    voiceDelivery: SpotDocument['character']['voiceDelivery'];
    lexicon: SpotDocument['character']['lexicon'];
    subject: string;
  };
  coverage: Omit<SpotDocument['coverage'], 'regions'> & {
    regions: Array<
      Omit<SpotDocument['coverage']['regions'][number], 'layer'> & {
        layer: SpotDocument['coverage']['regions'][number]['layer'] & { imageUrl?: string };
      }
    >;
  };
};

function pieceView(piece: NonNullable<SpotDocument['art']['piece']>) {
  const { itemBeatIds: _ids, ...rest } = piece;
  return rest;
}

/**
 * `retryAvailable` (D49) é gravado no fechamento da rodada de clipes; sem ele (registro antigo, fala,
 * montagem) vale `true`, exceto em `ajustar_cena`: o operador edita o roteiro, não repete (D50).
 */
const failureView = (failure: McSpotVersion['failure']) =>
  failure
    ? {
        code: failure.code,
        message: failure.message,
        action: failure.action ?? null,
        retryAvailable: failure.retryAvailable ?? failure.action !== 'ajustar_cena',
      }
    : null;

/**
 * Mapeia entidades do spot para as respostas da seção 7.2 do design: documento sem ids de asset
 * e sem `voiceId` real (URLs resolvidas, D18), créditos (nunca US$), `generateAnotherLeft`.
 * Candidatos, `compiled` e `etaSeconds` ainda não têm produtor (1.7 e 1.9 preenchem).
 */
@Injectable()
export class SpotViewService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  private async assetUrls(ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter(Boolean))];
    if (unique.length === 0) return new Map();
    const rows = await this.dataSource.getRepository(AnimationAsset).findBy({ id: In(unique) });
    return new Map(rows.map((row) => [row.id, row.fileUrl ?? '']));
  }

  async documentView(raw: unknown, spotId: string): Promise<SpotDocumentView> {
    const doc = migrateSpotDocument(raw);
    const { composed } = doc.art;
    const urls = await this.assetUrls([
      doc.art.assetId,
      doc.character.masterViewAssetId,
      composed?.flatAssetId ?? '',
    ]);
    const voice = await this.dataSource
      .getRepository(VoiceCatalogEntry)
      .findOneBy({ providerVoiceId: doc.character.voiceId });
    const { assetId: _a, hash: _h, ...art } = doc.art;
    const { bibleVersionId: _b, masterViewAssetId: _m, voiceId: _v, ...character } = doc.character;
    return {
      ...doc,
      art: {
        kind: art.kind,
        url: urls.get(doc.art.assetId) ?? '',
        sourceArt: art.sourceArt
          ? { kind: art.sourceArt.kind, id: art.sourceArt.id, pageIndex: art.sourceArt.pageIndex }
          : null,
        widthPx: art.widthPx,
        heightPx: art.heightPx,
        aspectRatio: art.aspectRatio,
        ...(art.piece ? { piece: pieceView(art.piece) } : {}),
        ...(art.kind === 'composed' && composed
          ? {
              composed: await this.composedOf(
                spotId,
                composed,
                urls.get(composed.flatAssetId) ?? '',
              ),
            }
          : {}),
      },
      character: {
        ...character,
        masterViewUrl: urls.get(doc.character.masterViewAssetId) ?? '',
        voice: voice ? { id: voice.id, name: voice.name } : null,
      },
      coverage: doc.coverage,
    };
  }

  /** `art.composed` da vista: o dono do spot decide se o rascunho de origem ainda está à disposição. */
  private async composedOf(
    spotId: string,
    composed: NonNullable<SpotDocument['art']['composed']>,
    flatUrl: string,
  ): Promise<SpotComposedView> {
    const spot = await this.dataSource.getRepository(McSpot).findOneByOrFail({ id: spotId });
    return composedArtView(this.dataSource, spot.userId, composed, flatUrl);
  }

  /** `compiled` da seção 7.2: URL do áudio, beats com o texto MOSTRADO (sem léxico) e avisos pt-BR. */
  private async compiledView(version: McSpotVersion, document: SpotDocument) {
    const compiled = version.compiled as unknown as SpotCompiled | null;
    if (!compiled) return null;
    const urls = await this.assetUrls([compiled.audioAssetId]);
    const beats = new Map(document.beats.map((b) => [b.id, b]));
    return {
      audioUrl: urls.get(compiled.audioAssetId) ?? '',
      totalMs: compiled.totalMs,
      beats: compiled.beats.flatMap((b) => {
        const beat = beats.get(b.beatId);
        if (!beat) return [];
        return [
          {
            beatId: b.beatId,
            kind: beat.kind,
            startMs: b.startMs,
            endMs: b.endMs,
            text: beatSpokenText(beat),
            spokenCheck: b.spokenCheck,
          },
        ];
      }),
      warnings: compiled.warnings.map((w) => ({
        code: w.code,
        beatId: w.beatId ?? null,
        message: w.message,
      })),
    };
  }

  /** Spot com todas as versões (corpo das respostas dos comandos). */
  async load(spot: McSpot) {
    const versions = await this.dataSource
      .getRepository(McSpotVersion)
      .find({ where: { spotId: spot.id }, order: { version: 'ASC' } });
    return this.spotView(spot, versions, null);
  }

  /** Tomadas de todas as rodadas, por (rodada, tomada); notas do STT acompanham cada uma. */
  private async candidatesView(version: McSpotVersion) {
    const rows = await this.dataSource
      .getRepository(McSpotCandidate)
      .findBy({ versionId: version.id });
    rows.sort((a, b) => a.round - b.round || a.idx - b.idx);
    const urls = await this.assetUrls(rows.map((r) => r.assetId ?? ''));
    const compiled = version.compiled as unknown as SpotCompiled | null;
    const notes = spokenNotes(compiled?.warnings ?? []);
    const engines = spotEngines();
    return rows.map((row) =>
      candidateView(
        row,
        urls.get(row.assetId ?? '') ?? null,
        notes,
        engines[row.engineKey].prompt.supported,
      ),
    );
  }

  async versionView(version: McSpotVersion) {
    const candidates = await this.candidatesView(version);
    const delivered = await this.deliveredAsset(version);
    return {
      version: version.version,
      status: version.status as SpotStatus,
      origin: version.origin,
      document: await this.documentView(version.document, version.spotId),
      compiled: await this.compiledView(version, migrateSpotDocument(version.document)),
      rounds: version.rounds,
      generateAnotherLeft: Math.max(
        0,
        Math.min(SPOT_GENERATE_ANOTHER_MAX, SPOT_GENERATE_ANOTHER_MAX - (version.rounds - 1)),
      ),
      candidates,
      chosenCandidateId: version.chosenCandidateId,
      deliveredUrl: delivered?.fileUrl ?? null,
      durationMs: delivered?.durationMs ?? null,
      ownCredits: version.ownCredits,
      accumulatedCredits: version.accumulatedCredits,
      rerollRate: candidates.length ? version.vetoCount / candidates.length : 0,
      failure: failureView(version.failure),
      etaSeconds: null as number | null,
      createdAt: version.createdAt.toISOString(),
      finalizedAt: version.finalizedAt ? version.finalizedAt.toISOString() : null,
    };
  }

  /** Entrega da versão (asset `spot_final`); `null` até a montagem terminar. */
  private async deliveredAsset(version: McSpotVersion) {
    if (!version.deliveredAssetId) return null;
    return this.dataSource
      .getRepository(AnimationAsset)
      .findOneBy({ id: version.deliveredAssetId });
  }

  async spotView(spot: McSpot, versions: McSpotVersion[], name: string | null) {
    const deliveredUrls = await this.assetUrls(versions.map((v) => v.deliveredAssetId ?? ''));
    const current =
      versions.find((v) => v.id === spot.currentVersionId) ?? versions[versions.length - 1];
    const currentView = await this.versionView(current);
    return {
      id: spot.id,
      title: spot.title,
      status: spot.status as SpotStatus,
      revision: spot.revision,
      tier: spot.tier,
      mode: spot.mode,
      character: {
        kitId: spot.kitId,
        bibleVersion: spot.bibleVersion,
        name,
        origin: currentView.document.character.origin,
      },
      art: {
        kind: currentView.document.art.kind,
        url: currentView.document.art.url,
        width: currentView.document.art.widthPx,
        height: currentView.document.art.heightPx,
        aspectRatio: currentView.document.art.aspectRatio,
      },
      currentVersion: currentView,
      versions: versions.map((v) => ({
        version: v.version,
        status: v.status as SpotStatus,
        origin: v.origin,
        ownCredits: v.ownCredits,
        accumulatedCredits: v.accumulatedCredits,
        deliveredUrl: (v.deliveredAssetId && deliveredUrls.get(v.deliveredAssetId)) || null,
        createdAt: v.createdAt.toISOString(),
      })),
      createdAt: spot.createdAt.toISOString(),
      updatedAt: spot.updatedAt.toISOString(),
    };
  }

  /** Item de `GET spots`: `thumbUrl` = a arte de origem (até existir entrega, 1.13). */
  async summaries(spots: McSpot[], versions: Map<string, McSpotVersion>) {
    const docs = spots.map((s) => versions.get(s.currentVersionId ?? '')).filter(Boolean);
    const urls = await this.assetUrls(docs.map((v) => migrateSpotDocument(v.document).art.assetId));
    return spots.map((spot) => {
      const version = versions.get(spot.currentVersionId ?? '');
      const artId = version ? migrateSpotDocument(version.document).art.assetId : '';
      return {
        id: spot.id,
        title: spot.title,
        status: spot.status as SpotStatus,
        tier: spot.tier,
        mode: spot.mode,
        thumbUrl: urls.get(artId) ?? null,
        currentVersion: {
          version: version?.version ?? 1,
          ownCredits: version?.ownCredits ?? 0,
          accumulatedCredits: version?.accumulatedCredits ?? 0,
        },
        updatedAt: spot.updatedAt.toISOString(),
      };
    });
  }
}

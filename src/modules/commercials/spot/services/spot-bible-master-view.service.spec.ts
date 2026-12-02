import { McKitCandidate } from '../../entities/mc-kit-candidate.entity';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { build, codeOf, KIT, Row, USER } from './spot-bible.fixture';

describe('SpotBibleService — vista mestre', () => {
  it('vista mestre: 3 candidatos (mascote ou logo), job publicado, créditos estimados, sem aceite de direitos', async () => {
    const ctx = build();
    await ctx.service.create(USER, KIT);
    const out = (await ctx.master.startMasterView(USER, KIT, { adjustments: 'sem boné' })) as Row;
    const rows = ctx.store.list(McKitCandidate);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.kind === 'master_view' && r.bibleVersionId === 'id-1')).toBe(true);
    expect(new Set(rows.map((r) => r.prompt)).size).toBe(3);
    expect(out.estimatedCredits).toBe(2);
    expect(ctx.queue.publish).toHaveBeenCalledWith(
      'mc.image',
      expect.objectContaining({ kitId: KIT, bibleMasterView: true, bibleVersionId: 'id-1' }),
      expect.anything(),
    );
    expect(JSON.stringify(out)).not.toMatch(/rights|direitos/i);
  });

  it('vista mestre sem rascunho → 422 BIBLE_VERSION_NOT_DRAFT; rodada em curso → 409', async () => {
    const ctx = build();
    expect(await codeOf(ctx.master.startMasterView(USER, KIT, {}))).toMatchObject({
      status: 422,
      code: 'BIBLE_VERSION_NOT_DRAFT',
    });
    await ctx.service.create(USER, KIT);
    ctx.views.roundView.mockResolvedValue({ status: 'generating' });
    expect(await codeOf(ctx.master.startMasterView(USER, KIT, {}))).toMatchObject({
      status: 409,
      code: 'BIBLE_ROUND_IN_PROGRESS',
    });
  });

  it('escolher: candidato de outra versão → 404; sem imagem → 422; escolher de novo o escolhido é idempotente', async () => {
    const ctx = build();
    await ctx.service.create(USER, KIT);
    await ctx.master.startMasterView(USER, KIT, {});
    const rows = ctx.store.list(McKitCandidate);
    expect(
      await codeOf(ctx.master.chooseMasterView(USER, KIT, 'nao-existe', { expectedRevision: 1 })),
    ).toMatchObject({
      status: 404,
      code: 'BIBLE_CANDIDATE_NOT_FOUND',
    });
    expect(
      await codeOf(
        ctx.master.chooseMasterView(USER, KIT, rows[0].id as string, { expectedRevision: 1 }),
      ),
    ).toMatchObject({
      status: 422,
      code: 'BIBLE_CANDIDATE_NOT_READY',
    });
    rows[1].assetId = 'asset-2';
    await ctx.master.chooseMasterView(USER, KIT, rows[1].id as string, { expectedRevision: 1 });
    const draft = ctx.store.list(McCharacterBibleVersion)[0];
    expect(draft).toMatchObject({ masterViewAssetId: 'asset-2', revision: 2 });
    expect(rows[1].chosen).toBe(true);
    await ctx.master.chooseMasterView(USER, KIT, rows[1].id as string, { expectedRevision: 1 });
    expect(draft.revision).toBe(2);
  });
});

import { build, codeOf, completeDraft, KIT, Row, USER } from './spot-bible.fixture';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { McKitStatus } from '../../domain/mc-state-machines';

describe('SpotBibleService', () => {
  it('cria a v1 em rascunho pré-preenchida do kit (201) e repetir devolve a mesma (200)', async () => {
    const { service, store } = build();
    const first = await service.create(USER, KIT);
    expect(first.created).toBe(true);
    expect(store.list(McCharacterBibleVersion)[0]).toMatchObject({
      version: 1,
      status: 'draft',
      kitId: KIT,
    });
    const again = await service.create(USER, KIT);
    expect(again.created).toBe(false);
    expect(store.list(McCharacterBibleVersion)).toHaveLength(1);
  });

  it('kit generating → 422 KIT_NOT_READY; kit de outro usuário → 404 BIBLE_NOT_FOUND', async () => {
    expect(
      await codeOf(build({ kitStatus: McKitStatus.GENERATING }).service.create(USER, KIT)),
    ).toMatchObject({
      status: 422,
      code: 'KIT_NOT_READY',
      details: { kitStatus: 'generating' },
    });
    const other = build({ kitOwner: 'outro' }).service;
    expect(await codeOf(other.create(USER, KIT))).toMatchObject({
      status: 404,
      code: 'BIBLE_NOT_FOUND',
      message: 'Personagem não encontrado.',
    });
    expect(await codeOf(other.get(USER, KIT))).toMatchObject({
      status: 404,
      code: 'BIBLE_NOT_FOUND',
      message: 'Personagem não encontrado.',
    });
  });

  it('PATCH com revisão velha → 409 sem gravar; voz fora do catálogo → 422 e a anterior continua', async () => {
    const ctx = build();
    await ctx.service.create(USER, KIT);
    expect(
      await codeOf(ctx.service.patch(USER, KIT, { expectedRevision: 9 } as never)),
    ).toMatchObject({
      status: 409,
      code: 'REVISION_CONFLICT',
      details: { currentRevision: 1 },
    });
    await ctx.service.patch(USER, KIT, { expectedRevision: 1, voiceId: 'marina' } as never);
    expect(
      await codeOf(ctx.service.patch(USER, KIT, { expectedRevision: 2, voiceId: 'fora' } as never)),
    ).toMatchObject({
      status: 422,
      code: 'VOICE_NOT_IN_CATALOG',
    });
    expect(ctx.store.list(McCharacterBibleVersion)[0]).toMatchObject({
      voiceId: 'real-marina',
      revision: 2,
    });
  });

  it('léxico inválido → 422 BIBLE_LEXICON_INVALID e nada é gravado', async () => {
    const ctx = build();
    await ctx.service.create(USER, KIT);
    expect(
      await codeOf(
        ctx.service.patch(USER, KIT, {
          expectedRevision: 1,
          lexicon: [{ term: '', say: 'x' }],
        } as never),
      ),
    ).toMatchObject({ status: 422, code: 'BIBLE_LEXICON_INVALID' });
    expect(ctx.store.list(McCharacterBibleVersion)[0].revision).toBe(1);
  });

  it('aprovar com ficha incompleta → 422 BIBLE_SHEET_INCOMPLETE com details.missing', async () => {
    const ctx = build();
    await ctx.service.create(USER, KIT);
    expect(await codeOf(ctx.service.approve(USER, KIT, { expectedRevision: 1 }))).toMatchObject({
      status: 422,
      code: 'BIBLE_SHEET_INCOMPLETE',
      details: { missing: ['wardrobe', 'voice', 'masterView'] },
    });
  });

  it('aprova a v1: kit em review é aprovado junto com a voz da Bíblia; repetir devolve a aprovada sem mudar nada', async () => {
    const ctx = build();
    const draft = await completeDraft(ctx);
    const out = await ctx.service.approve(USER, KIT, {
      expectedRevision: draft.revision as number,
    });
    expect(out).toMatchObject({ status: 'approved' });
    expect(ctx.kits.approveKit).toHaveBeenCalledWith(
      USER,
      KIT,
      expect.objectContaining({ voiceId: 'real-marina' }),
    );
    expect(draft.approvedAt).toBeInstanceOf(Date);
    const revisionAfter = draft.revision;
    const again = await ctx.service.approve(USER, KIT, { expectedRevision: 1 });
    expect(again).toMatchObject({ status: 'approved' });
    expect(draft.revision).toBe(revisionAfter);
    expect(ctx.kits.approveKit).toHaveBeenCalledTimes(1);
  });

  it('kit já aprovado: aprovar a Bíblia não aprova o kit de novo', async () => {
    const ctx = build({ kitStatus: McKitStatus.APPROVED });
    const draft = await completeDraft(ctx);
    await ctx.service.approve(USER, KIT, { expectedRevision: draft.revision as number });
    expect(ctx.kits.approveKit).not.toHaveBeenCalled();
  });

  it('editar depois de aprovada cria a v2 em rascunho (forked) e a v1 segue aprovada', async () => {
    const ctx = build({ kitStatus: McKitStatus.APPROVED });
    const v1 = await completeDraft(ctx);
    await ctx.service.approve(USER, KIT, { expectedRevision: v1.revision as number });
    const out = (await ctx.service.patch(USER, KIT, {
      expectedRevision: v1.revision as number,
      lexicon: [{ term: 'Piccin', say: 'Pitchín' }],
    } as never)) as Row;
    expect(out).toMatchObject({ forked: true, version: 2, status: 'draft' });
    expect(v1.status).toBe('approved');
    const rows = ctx.store.list(McCharacterBibleVersion);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ masterViewAssetId: 'asset-mv', voiceId: 'real-marina' });
    expect(rows[1].lexicon).toEqual([{ term: 'Piccin', say: 'Pitchín' }]);
  });

  const uniqueViolation = () => Object.assign(new Error('duplicate key'), { code: '23505' });

  it('duas criações simultâneas (UNIQUE kit+versão): a perdedora devolve a versão gravada pela outra, sem 500 (R2)', async () => {
    const ctx = build();
    ctx.store.beforeSave = () => {
      ctx.store
        .repo(McCharacterBibleVersion)
        .save({ kitId: KIT, version: 1, status: 'draft', sheet: {} });
      throw uniqueViolation();
    };
    const result = await ctx.service.create(USER, KIT);
    expect(result.created).toBe(false);
    expect(ctx.store.list(McCharacterBibleVersion)).toHaveLength(1);
  });

  it('dois forks simultâneos da versão aprovada (UNIQUE do rascunho): a perdedora recebe 409 REVISION_CONFLICT (R2)', async () => {
    const ctx = build({ kitStatus: McKitStatus.APPROVED });
    await ctx.service.create(USER, KIT);
    Object.assign(ctx.store.list(McCharacterBibleVersion)[0], { status: 'approved' });
    ctx.store.beforeSave = () => {
      throw uniqueViolation();
    };
    const error = await codeOf(
      ctx.service.patch(USER, KIT, {
        expectedRevision: 1,
        lexicon: [{ term: 'a', say: 'b' }],
      } as never),
    );
    expect(error).toMatchObject({ status: 409, code: 'REVISION_CONFLICT' });
  });
});

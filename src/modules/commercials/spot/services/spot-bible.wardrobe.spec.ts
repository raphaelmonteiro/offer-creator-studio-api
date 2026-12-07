import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { build, codeOf, KIT, USER } from './spot-bible.fixture';

const SUGGESTED = [{ en: 'red apron', pt: 'avental vermelho' }];

describe('SpotBibleService: figurino', () => {
  const sheetOf = (ctx: ReturnType<typeof build>) =>
    ctx.store.list(McCharacterBibleVersion)[0].sheet as { wardrobe: unknown };

  it('a v1 nasce com o figurino sugerido pela IA', async () => {
    const ctx = build();
    ctx.wardrobes.suggest.mockResolvedValue(SUGGESTED);
    await ctx.service.create(USER, KIT);
    expect(sheetOf(ctx).wardrobe).toEqual(SUGGESTED);
  });

  it('"Preencher com IA" grava a sugestão; sem sugestão → 422 e nada muda', async () => {
    const ctx = build();
    await ctx.service.create(USER, KIT);
    expect(
      await codeOf(ctx.service.suggestWardrobe(USER, KIT, { expectedRevision: 1 })),
    ).toMatchObject({ status: 422, code: 'BIBLE_WARDROBE_NOT_SUGGESTED' });
    expect(sheetOf(ctx).wardrobe).toEqual([]);
    ctx.wardrobes.suggest.mockResolvedValue(SUGGESTED);
    await ctx.service.suggestWardrobe(USER, KIT, { expectedRevision: 1 });
    expect(sheetOf(ctx).wardrobe).toEqual(SUGGESTED);
    expect(ctx.candidates.translateAdjustments).not.toHaveBeenCalled();
  });

  it('peça escrita à mão é traduzida uma vez; a que já estava salva não', async () => {
    const ctx = build();
    await ctx.service.create(USER, KIT);
    const hat = { en: 'chapéu', pt: 'chapéu' };
    await ctx.service.patch(USER, KIT, {
      expectedRevision: 1,
      sheet: { wardrobe: [hat] },
    } as never);
    expect(sheetOf(ctx).wardrobe).toEqual([{ en: 'en:chapéu', pt: 'chapéu' }]);
    await ctx.service.patch(USER, KIT, {
      expectedRevision: 2,
      sheet: { wardrobe: [{ en: 'en:chapéu', pt: 'chapéu' }] },
    } as never);
    expect(ctx.candidates.translateAdjustments).toHaveBeenCalledTimes(1);
  });
});

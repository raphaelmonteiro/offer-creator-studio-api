import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { build, KIT, USER } from './spot-bible.fixture';

describe('SpotBibleService: resumo em português', () => {
  it('grava o português e a tradução; salvar o mesmo texto não traduz de novo; vazio esvazia os dois', async () => {
    const ctx = build();
    await ctx.service.create(USER, KIT);
    const save = (expectedRevision: number, subjectPt: string) =>
      ctx.service.patch(USER, KIT, { expectedRevision, sheet: { subjectPt } } as never);
    const sheet = () => ctx.store.list(McCharacterBibleVersion)[0].sheet;

    await save(1, ' Um açougueiro ');
    expect(sheet()).toMatchObject({ subjectPt: 'Um açougueiro', subject: 'en:Um açougueiro' });
    await save(2, 'Um açougueiro');
    expect(ctx.candidates.translateAdjustments).toHaveBeenCalledTimes(1);
    await save(3, '');
    expect(sheet()).toMatchObject({ subjectPt: '', subject: '' });
    expect(ctx.candidates.translateAdjustments).toHaveBeenCalledTimes(1);
  });
});

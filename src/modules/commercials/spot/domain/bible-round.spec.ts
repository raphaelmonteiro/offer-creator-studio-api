import { bibleCandidateStatus, bibleRoundStatus } from './bible-round';

const now = new Date('2026-10-31T12:00:00Z');
const facts = (over: Partial<Parameters<typeof bibleRoundStatus>[0]> = {}) => ({
  candidates: [{ assetId: null }, { assetId: null }, { assetId: null }],
  done: false,
  createdAt: new Date('2026-10-31T11:59:00Z'),
  now,
  expireS: 300,
  ...over,
});

describe('estado da rodada da vista mestre', () => {
  it('sem evento terminal e dentro do prazo = generating', () => {
    expect(bibleRoundStatus(facts())).toBe('generating');
  });
  it('terminal com imagem = ready; sem nenhuma = failed', () => {
    expect(
      bibleRoundStatus(facts({ done: true, candidates: [{ assetId: 'a' }, { assetId: null }] })),
    ).toBe('ready');
    expect(bibleRoundStatus(facts({ done: true }))).toBe('failed');
  });
  it('rodada vencida sem evento terminal (worker morto) não trava: failed ou ready', () => {
    const old = new Date('2026-10-31T11:00:00Z');
    expect(bibleRoundStatus(facts({ createdAt: old }))).toBe('failed');
    expect(bibleRoundStatus(facts({ createdAt: old, candidates: [{ assetId: 'a' }] }))).toBe(
      'ready',
    );
  });
  it('candidato: com asset ready; sem asset pending enquanto gera e failed depois', () => {
    expect(bibleCandidateStatus({ assetId: 'a' }, 'failed')).toBe('ready');
    expect(bibleCandidateStatus({ assetId: null }, 'generating')).toBe('pending');
    expect(bibleCandidateStatus({ assetId: null }, 'ready')).toBe('failed');
  });
});

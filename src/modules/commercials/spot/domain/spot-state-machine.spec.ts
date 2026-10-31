import { canSpotTransition, SPOT_STATUSES, SPOT_TRANSITIONS } from './spot-state-machine';

describe('máquina de estados do spot', () => {
  const pairs = SPOT_STATUSES.flatMap((from) => SPOT_STATUSES.map((to) => [from, to] as const));

  it.each(pairs)('%s -> %s segue a matriz', (from, to) => {
    expect(canSpotTransition(from, to)).toBe(SPOT_TRANSITIONS[from].includes(to));
  });

  it('de finalized só saem gerar outro e escolher outra tomada; canceled é terminal; compiled volta a draft', () => {
    expect(SPOT_TRANSITIONS.finalized).toEqual(['generating', 'approved']);
    expect(canSpotTransition('rejected', 'in_review')).toBe(true);
    expect(SPOT_TRANSITIONS.canceled).toEqual([]);
    expect(canSpotTransition('compiled', 'draft')).toBe(true);
    expect(canSpotTransition('draft', 'generating')).toBe(false);
  });

  it('todo destino da matriz é um estado conhecido', () => {
    for (const targets of Object.values(SPOT_TRANSITIONS)) {
      targets.forEach((t) => expect(SPOT_STATUSES).toContain(t));
    }
  });
});

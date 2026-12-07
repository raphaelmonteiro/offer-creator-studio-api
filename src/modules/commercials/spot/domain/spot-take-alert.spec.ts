import { takeHasAlert } from './spot-take-alert';

describe('takeHasAlert', () => {
  it.each([
    ['texto ou rosto inventado', { status: 'flagged' }, { ok: true }],
    ['personagem cortado', { status: 'ok' }, { ok: false }],
  ])('%s é alerta', (_what, inspection, framing) => {
    expect(takeHasAlert({ inspection, framing })).toBe(true);
  });

  it.each([
    ['tomada limpa', { status: 'ok' }, { ok: true }],
    ['inspeção indisponível', { status: 'unavailable' }, { ok: true }],
    ['sem conferência gravada', null, null],
  ])('%s não é alerta', (_what, inspection, framing) => {
    expect(takeHasAlert({ inspection, framing })).toBe(false);
  });
});

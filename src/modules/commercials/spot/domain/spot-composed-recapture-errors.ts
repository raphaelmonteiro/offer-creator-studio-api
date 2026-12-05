import { SpotRuleError } from './spot-errors';

export const SPOT_COMPOSED_ONLY = 'SPOT_COMPOSED_ONLY';
export const SPOT_COMPOSED_CHANGE_INVALID = 'SPOT_COMPOSED_CHANGE_INVALID';
export const SPOT_OFFER_UNCHANGED = 'SPOT_OFFER_UNCHANGED';

/** A rota da arte recapturada num spot de outro modo (422): só o spot composto tem descritor e arte para recapturar. */
export const composedOnly = (): SpotRuleError =>
  new SpotRuleError(SPOT_COMPOSED_ONLY, 'Esta rota é só da peça composta.');

/** O descritor novo difere do atual além do nome, dos preços e da unidade de um card (422). */
export const composedChangeInvalid = (): SpotRuleError =>
  new SpotRuleError(
    SPOT_COMPOSED_CHANGE_INVALID,
    'Só o nome, os preços e a unidade de um card podem mudar aqui.',
  );

/** O descritor novo é igual ao atual (422): não há preço novo para cotar. */
export const composedOfferUnchanged = (): SpotRuleError =>
  new SpotRuleError(
    SPOT_OFFER_UNCHANGED,
    'Nada mudou na peça. Mude o nome, os preços ou a unidade de um card.',
  );

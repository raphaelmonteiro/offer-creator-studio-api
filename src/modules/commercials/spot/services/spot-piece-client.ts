import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Client } from '../../../clients/entities/client.entity';
import { SpotRuleError } from '../domain/spot-errors';
import type { SpotPieceClient } from '../domain/spot-piece-descriptor';

/** Código e texto do 404 de cliente inexistente: o mesmo na peça de ofertas do spot e nas checagens do Compor a peça. */
export const CLIENT_NOT_FOUND_ERROR = {
  code: 'CLIENT_NOT_FOUND',
  message: 'Cliente não encontrado.',
} as const;

/** O cliente pelo id, ou `null` (clientes não têm dono por usuário). */
export function findSpotClient(dataSource: DataSource, clientId: string): Promise<Client | null> {
  return dataSource.getRepository(Client).findOneBy({ id: clientId });
}

/**
 * Cliente cujo logo entra na faixa da peça (P-72, D62). Clientes não têm dono por usuário: só
 * "inexistente" responde 404 `CLIENT_NOT_FOUND`; cliente sem logo é recusado (422) com o código
 * `SPOT_CLIENT_LOGO_MISSING`. Sem `clientId` a peça fica sem faixa de logo.
 */
export async function resolveSpotPieceClient(
  dataSource: DataSource,
  clientId: string | undefined,
): Promise<SpotPieceClient | null> {
  if (!clientId) return null;
  const client = await findSpotClient(dataSource, clientId);
  if (!client) {
    throw new NotFoundException({ ...CLIENT_NOT_FOUND_ERROR, details: { clientId } });
  }
  const logoUrl = client.logoUrl?.trim();
  if (!logoUrl) {
    throw new SpotRuleError('SPOT_CLIENT_LOGO_MISSING', 'O cliente não tem logo cadastrado.', {
      clientId,
    });
  }
  return { id: client.id, name: client.name, logoUrl };
}

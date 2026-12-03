import { DataSource } from 'typeorm';
import { Client } from '../../modules/clients/entities/client.entity';
import { seedClient } from './e2e-seed';
import { SeedFileTarget } from './e2e-seed-scenes';
import { writeSeedPng } from './spot-compose-seed-files.testutil';
import { bomPrecoLogoPng } from './spot-compose-seed-logo.testutil';

export interface SeededSpotClient {
  id: string;
  name: string;
  cnpj: string;
  logoUrl: string | null;
}

const withTag = (value: string, suffix: string, joiner: string) =>
  suffix ? `${value}${joiner}${suffix}` : value;

/** O `logoUrl` atual: o cliente que já existe com outro endereço de arquivos volta a apontar para o da semente. */
async function withLogo(dataSource: DataSource, client: Client, logoUrl: string | null) {
  if (client.logoUrl === logoUrl) return client;
  await dataSource.getRepository(Client).update({ id: client.id }, { logoUrl });
  return { ...client, logoUrl };
}

/**
 * Os 2 clientes do "Compor a peça": Mercado Bom Preço, com o logo desenhado em #166534 e #D7261E, e a Padaria Sem Logo
 * (`logoUrl` nulo). Achados pelo CNPJ se já existirem.
 */
export async function seedSpotComposeClients(
  dataSource: DataSource,
  target: SeedFileTarget,
  suffix: string,
): Promise<SeededSpotClient[]> {
  const logoUrl = await writeSeedPng(
    target,
    `bom-preco-logo${suffix}.png`,
    await bomPrecoLogoPng(),
  );
  const withLogoClient = await seedClient(dataSource, {
    name: withTag('Mercado Bom Preço', suffix, ' '),
    cnpj: withTag('33.333.333/0001-33', suffix, '-'),
    logoUrl,
  });
  const withoutLogo = await seedClient(dataSource, {
    name: withTag('Padaria Sem Logo', suffix, ' '),
    cnpj: withTag('44.444.444/0001-44', suffix, '-'),
    logoUrl: null,
  });
  const clients = [
    await withLogo(dataSource, withLogoClient, logoUrl),
    await withLogo(dataSource, withoutLogo, null),
  ];
  return clients.map(({ id, name, cnpj, logoUrl: url }) => ({ id, name, cnpj, logoUrl: url }));
}

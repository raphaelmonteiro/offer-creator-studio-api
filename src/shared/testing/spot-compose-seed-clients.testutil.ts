import { DataSource } from 'typeorm';
import { Client } from '../../modules/clients/entities/client.entity';
import { ClientStore } from '../../modules/clients/entities/client-store.entity';
import { seedClient } from './e2e-seed';
import { SeedFileTarget } from './e2e-seed-scenes';
import { writeSeedPng } from './spot-compose-seed-files.testutil';
import { bomPrecoLogoPng } from './spot-compose-seed-logo.testutil';
import { squareLogoPng } from './spot-compose-seed-square-logo.testutil';

export interface SeededSpotClient {
  id: string;
  name: string;
  cnpj: string;
  logoUrl: string | null;
  address: string | null;
  phoneFixed: string | null;
  /** Os ids das lojas da semente deste cliente (a limpeza apaga as lojas por estes ids, antes dos clientes). */
  storeIds: string[];
}

interface ClientFields {
  logoUrl: string | null;
  address: string | null;
  phoneFixed: string | null;
}

const withTag = (value: string, suffix: string, joiner: string) =>
  suffix ? `${value}${joiner}${suffix}` : value;

/** Os campos atuais: o cliente que já existe com outros valores volta aos da semente (a semente é idempotente). */
async function withFields(dataSource: DataSource, client: Client, fields: ClientFields) {
  const stale = (Object.keys(fields) as (keyof ClientFields)[]).some(
    (key) => client[key] !== fields[key],
  );
  if (stale) await dataSource.getRepository(Client).update({ id: client.id }, fields);
  return { ...client, ...fields };
}

/** A loja "Loja Centro" do cliente, achada pelo nome e pelo cliente, e posta com o endereço atual, ou criada. */
async function withStore(dataSource: DataSource, clientId: string) {
  const stores = dataSource.getRepository(ClientStore);
  const found = await stores.findOneBy({ clientId, name: 'Loja Centro' });
  const fields = { address: 'Av. Brasil, 100', phoneFixed: null, phoneMobile: null };
  if (found) {
    await stores.update({ id: found.id }, fields);
    return found.id;
  }
  return (await stores.save(stores.create({ clientId, name: 'Loja Centro', ...fields }))).id;
}

interface SeedLogos {
  bomPreco: string;
  square: string;
}

/** As três linhas de cliente da semente, nesta ordem (Mercado Bom Preço, Padaria Sem Logo, Empório Logo Quadrado), com os campos atuais. */
async function seedClientRows(dataSource: DataSource, logos: SeedLogos, suffix: string) {
  const create = (name: string, cnpj: string) =>
    seedClient(dataSource, { name: withTag(name, suffix, ' '), cnpj: withTag(cnpj, suffix, '-') });
  const bomPreco = await withFields(
    dataSource,
    await create('Mercado Bom Preço', '33.333.333/0001-33'),
    {
      logoUrl: logos.bomPreco,
      address: 'Rua das Flores, 120 · Centro',
      phoneFixed: '(11) 3333-4444',
    },
  );
  const padaria = await withFields(
    dataSource,
    await create('Padaria Sem Logo', '44.444.444/0001-44'),
    {
      logoUrl: null,
      address: null,
      phoneFixed: null,
    },
  );
  const emporio = await withFields(
    dataSource,
    await create('Empório Logo Quadrado', '55.555.555/0001-55'),
    { logoUrl: logos.square, address: null, phoneFixed: null },
  );
  return [bomPreco, padaria, emporio];
}

/**
 * Os 3 clientes do "Compor a peça", nesta ordem: Mercado Bom Preço (logo em #166534 e #D7261E, endereço "Rua das Flores,
 * 120 · Centro" e fixo "(11) 3333-4444"), a Padaria Sem Logo (`logoUrl` nulo, sem endereço próprio, com a loja "Loja
 * Centro" em "Av. Brasil, 100" e sem telefone) e o Empório Logo Quadrado (logo 400 x 400, sem endereço nem telefone).
 * Achados pelo CNPJ se já existirem.
 */
export async function seedSpotComposeClients(
  dataSource: DataSource,
  target: SeedFileTarget,
  suffix: string,
): Promise<SeededSpotClient[]> {
  const logos = {
    bomPreco: await writeSeedPng(target, `bom-preco-logo${suffix}.png`, await bomPrecoLogoPng()),
    square: await writeSeedPng(target, `emporio-logo-quadrado${suffix}.png`, await squareLogoPng()),
  };
  const rows = await seedClientRows(dataSource, logos, suffix);
  const padaria = rows[1];
  const storesOf = { [padaria.id]: [await withStore(dataSource, padaria.id)] };
  return rows.map(({ id, name, cnpj, logoUrl, address, phoneFixed }) => ({
    id,
    name,
    cnpj,
    logoUrl,
    address,
    phoneFixed,
    storeIds: storesOf[id] ?? [],
  }));
}

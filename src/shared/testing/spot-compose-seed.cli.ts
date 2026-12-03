import { resolveUploadsDir } from '../../common/config/uploads-dir';
import './e2e-cli-describe-stub';
import { FIXED_IDENTITY } from './e2e-seed-identity';
import { assertE2eDbUrl, e2eDbNameOf, E2E_DB_ENV, openE2eDb } from './e2e-test-db';
import { applySpotComposeSeed } from './spot-compose-seed.testutil';

/**
 * `npm run e2e:seed:spot-compose`: aplica a semente do "Compor a peça" (3 kits, 12 fotos, 2 clientes) no banco de
 * `FLYER_PRO_E2E_DB_URL`, com a mesma recusa do harness (só banco `_e2e`). Idempotente. Usa o login `e2e@chroma.local`.
 * `UPLOAD_DEST` e `CDN_URL` dizem onde gravar os PNGs e com que endereço público montar as URLs.
 */
async function run(): Promise<void> {
  const url = process.env[E2E_DB_ENV];
  assertE2eDbUrl(url);
  const { UPLOAD_DEST: uploads, CDN_URL: cdnUrl } = process.env;
  if (!uploads || !cdnUrl) {
    throw new Error('Defina UPLOAD_DEST e CDN_URL, como no e2e:seed (veja docs/environment.md).');
  }
  const uploadsDir = resolveUploadsDir(uploads);
  const dataSource = await openE2eDb(url);
  try {
    const seed = await applySpotComposeSeed(dataSource, { uploadsDir, cdnUrl });
    console.log(`Semente do Compor a peça aplicada no banco ${e2eDbNameOf(url as string)}.`);
    console.log(`Login: ${FIXED_IDENTITY.email} / ${FIXED_IDENTITY.password}`);
    console.log(`Kits: ${seed.kits.map((kit) => `${kit.mascotName}=${kit.kitId}`).join('; ')}`);
    console.log(
      `Fotos: ${seed.photos.length}; Clientes: ${seed.clients.map((c) => c.name).join('; ')}`,
    );
    console.log(JSON.stringify(seed.ids)); // a última linha: os ids para a limpeza por id (L-33)
  } finally {
    await dataSource.destroy();
  }
}

run().catch((error: Error) => {
  console.error(`e2e:seed:spot-compose falhou: ${error.message}`);
  process.exit(1);
});

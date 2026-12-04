import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';

/**
 * A peça de exemplo da fala (spec "Ordem e texto falado"): o descritor de teste com "Macarrão Espaguete 500g" a 4,29 e
 * "Cupim Bovino" a 39,90 no lugar do leite, para sair "Papel Higiênico 12 rolos", "Macarrão Espaguete 500g",
 * "Frango Assado", "Cupim Bovino" e "Arroz Tipo 1 5kg" (cinco falados, "Café Torrado 500g" só na tela). A fala estimada
 * é 31,3 s.
 */
export function speechExampleDescriptor(): SpotComposeDescriptor {
  const descriptor = composeDescriptorFixture();
  const { cards } = composeBlock(descriptor, 'offers');
  cards[1].price = '4,29';
  Object.assign(cards[3], { name: 'Cupim Bovino', price: '39,90' });
  return descriptor;
}

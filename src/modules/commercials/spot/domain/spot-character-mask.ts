/** Alfa de uma figura recortada, 1 byte por pixel (linha a linha); a figura do kit não tem pixel opaco fora da própria silhueta. */
export interface AlphaMask {
  width: number;
  height: number;
  data: Uint8Array;
}

/** O canal alfa de uma imagem RGBA crua (4 bytes por pixel), sem mudar nenhum valor. */
export function alphaMaskOf(raw: { data: Uint8Array; width: number; height: number }): AlphaMask {
  const data = new Uint8Array(raw.width * raw.height);
  for (let i = 0; i < data.length; i += 1) data[i] = raw.data[i * 4 + 3];
  return { width: raw.width, height: raw.height, data };
}

import { access, constants } from 'node:fs/promises';

/** `true` quando o arquivo existe e o processo tem o modo pedido (leitura por padrão). */
export async function pathAccessible(
  file: string,
  mode: number = constants.R_OK,
): Promise<boolean> {
  try {
    await access(file, mode);
    return true;
  } catch {
    return false;
  }
}

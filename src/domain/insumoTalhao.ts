/**
 * Insumo por talhão: uma OS pode ter talhões que não receberam algum produto da calda (ex.: OS com
 * 2 tratamentos, um talhão sem ALTACOR). Marcado em ItemOS.semProdutos ao fechar a área; todas as contas
 * de quantidade de produto usam só a área dos talhões que receberam o produto.
 */
import type { Dataset, ID, ItemAplicado } from './types';

const cache = new WeakMap<object, Set<string>>();
/** Índice "osId|talhaoId|produtoId" dos talhões em que o produto NÃO foi aplicado. */
export function indiceSemProduto(ds: Pick<Dataset, 'ordens'>): Set<string> {
  let s = cache.get(ds.ordens);
  if (!s) {
    s = new Set();
    for (const o of ds.ordens) for (const i of o.itens) for (const p of i.semProdutos ?? []) s.add(`${o.id}|${i.talhaoId}|${p}`);
    cache.set(ds.ordens, s);
  }
  return s;
}
export function recebeuProduto(ds: Pick<Dataset, 'ordens'>, osId: ID, talhaoId: ID, produtoId: ID): boolean {
  return !indiceSemProduto(ds).has(`${osId}|${talhaoId}|${produtoId}`);
}
/** Área de um registro (operação ou lançamento) que recebeu o produto. */
export function areaComProduto(ds: Pick<Dataset, 'ordens'>, reg: { osId: ID; itens: ItemAplicado[] }, produtoId: ID): number {
  const idx = indiceSemProduto(ds);
  let a = 0;
  for (const i of reg.itens) if (!idx.has(`${reg.osId}|${i.talhaoId}|${produtoId}`)) a += i.areaHa;
  return a;
}

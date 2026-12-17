/**
 * Insumo por talhão: uma OS pode ter talhões que não receberam algum produto da calda (ex.: OS com
 * 2 tratamentos, um talhão sem ALTACOR). Marcado em ItemOS.semProdutos ao fechar a área; todas as contas
 * de quantidade de produto usam só a área dos talhões que receberam o produto.
 */
import type { Dataset, ID, ItemAplicado } from './types';
import { registrar } from './base';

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

/** Grava os produtos NÃO aplicados por talhão de uma OS (talhaoId → produtoIds). Devolve o resumo, ou null se nada mudou. */
export function gravarSemProdutos(ds: Dataset, osId: ID, sem: Map<ID, ID[]> | Record<ID, ID[]>): string | null {
  const o = ds.ordens.find((x) => x.id === osId);
  if (!o) return null;
  const m = sem instanceof Map ? sem : new Map(Object.entries(sem));
  let mudou = false;
  for (const it of o.itens) {
    const ps = m.get(it.talhaoId); if (!ps) continue;
    const novo = [...new Set(ps)].filter((p) => o.calda.produtos.some((q) => q.produtoId === p)).sort();
    const antes = [...(it.semProdutos ?? [])].sort();
    if (novo.join('|') === antes.join('|')) continue;
    mudou = true;
    if (novo.length) it.semProdutos = novo; else delete it.semProdutos;
  }
  if (!mudou) return null;
  const cod = (t: ID) => ds.talhoes.find((x) => x.id === t)?.codigo ?? t;
  const nomeP = (id: ID) => ds.produtos.find((x) => x.id === id)?.nome ?? '—';
  const desc = o.calda.produtos.map((p) => { const ts = o.itens.filter((i) => i.semProdutos?.includes(p.produtoId)).map((i) => cod(i.talhaoId)); return ts.length ? `${nomeP(p.produtoId)} não aplicado em ${ts.length} talhão(ões): ${ts.join(', ')}` : ''; }).filter(Boolean);
  const resumo = `OS ${o.numero} · insumos por talhão: ${desc.join(' · ') || 'todos os produtos em todos os talhões'}`;
  registrar(ds, { entidade: 'ordem', entidadeId: osId, acao: 'editar', resumo });
  return resumo;
}

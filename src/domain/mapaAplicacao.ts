/**
 * Mapa de aplicação: situação de cada talhão numa campanha (independe de contorno) e produtos da campanha.
 * Programado = itens das OS não canceladas da campanha; aplicado = operações + lançamentos dessas OS.
 * O desenho junta isso aos contornos da camada base pela chave zona (= código da fazenda) + número do talhão.
 */
import { aplicacoes, aplicadoPorItem, chaveItem, quantidadeTotal, round } from './calc';
import type { Calda, Dataset } from './types';

export type SituacaoTalhao = 'aplicado' | 'parcial' | 'programado' | 'obstaculo' | 'fora';
export const SITUACOES: { id: SituacaoTalhao; rotulo: string; cor: string }[] = [
  { id: 'aplicado', rotulo: 'Aplicado (≥ 95%)', cor: '#22a35a' },
  { id: 'parcial', rotulo: 'Aplicado em parte', cor: '#9be3ae' },
  { id: 'programado', rotulo: 'Programado, a aplicar', cor: '#4a8cff' },
  { id: 'obstaculo', rotulo: 'OS concluída com saldo (obstáculo)', cor: '#f08c2e' },
  { id: 'fora', rotulo: 'Sem OS na campanha', cor: 'transparent' },
];

export interface InfoTalhao {
  talhaoId: string; fazendaId: string; situacao: SituacaoTalhao; programadoHa: number; aplicadoHa: number; pct: number | null;
  os: string[]; ultimaData: string | null; drones: string[]; produtos: { nome: string; dose: number; unidade: string }[];
}
export interface ProdutoCampanha { nome: string; codigo: string; classe: string; dose: number | null; unidadeDose: string; quantidade: number; unidade: string; areaHa: number }

export const semZero = (s: string) => String(s ?? '').trim().replace(/^0+(?=\d)/, '');
/** Chave de ligação com o mapa: zona (código da fazenda) | número do talhão. */
export const chaveMapa = (zona: string, talhao: string) => `${semZero(zona)}|${semZero(talhao)}`;

export function situacaoCampanha(ds: Dataset, campanhaId: string, fazendaId = '') {
  const ordens = ds.ordens.filter((o) => o.status !== 'cancelada' && o.campanhaId === campanhaId);
  const osIds = new Set(ordens.map((o) => o.id));
  const fazDaOS = new Map(ordens.map((o) => [o.id, o.fazendaId]));
  const caldaOS = new Map(ordens.map((o) => [o.id, o.calda]));
  const apl = aplicadoPorItem(aplicacoes(ds).filter((a) => osIds.has(a.osId)));
  const nomeProd = (id: string) => ds.produtos.find((x) => x.id === id);
  const info = new Map<string, InfoTalhao>();
  const pega = (talhaoId: string, fz: string) => info.get(talhaoId) ?? info.set(talhaoId, { talhaoId, fazendaId: fz, situacao: 'fora', programadoHa: 0, aplicadoHa: 0, pct: null, os: [], ultimaData: null, drones: [], produtos: [] }).get(talhaoId)!;
  const obst = new Set<string>();
  for (const o of ordens) for (const it of o.itens) {
    const x = pega(it.talhaoId, o.fazendaId); x.programadoHa += it.areaPlanejadaHa; if (!x.os.includes(o.numero)) x.os.push(o.numero);
    if (o.concluidaManual && (apl.get(chaveItem(o.id, it.talhaoId)) ?? 0) < it.areaPlanejadaHa * 0.95) obst.add(it.talhaoId);
  }
  for (const [k, v] of apl) { const [osId, t] = k.split('|'); pega(t, fazDaOS.get(osId) ?? '').aplicadoHa += v; }
  const prodTal = new Map<string, Map<string, { nome: string; dose: number; unidade: string }>>();
  const anotar = (t: string, c: Calda | undefined) => { for (const p of c?.produtos ?? []) (prodTal.get(t) ?? prodTal.set(t, new Map()).get(t)!).set(p.produtoId, { nome: nomeProd(p.produtoId)?.nome ?? '—', dose: p.doseReal ?? p.dosePlanejada, unidade: p.unidade }); };
  const usados = new Map<string, ProdutoCampanha>();
  const somar = (osId: string, c: Calda | undefined, area: number) => {
    if (fazendaId && fazDaOS.get(osId) !== fazendaId) return;
    for (const p of c?.produtos ?? []) {
      const pr = nomeProd(p.produtoId); const q = quantidadeTotal(p.doseReal ?? p.dosePlanejada, p.unidade, area); const k = `${p.produtoId}|${p.unidade}`;
      const u = usados.get(k) ?? usados.set(k, { nome: pr?.nome ?? '—', codigo: pr?.codigo ?? '', classe: pr?.classe ?? '', dose: null, unidadeDose: p.unidade, quantidade: 0, unidade: q?.unidade ?? '', areaHa: 0 }).get(k)!;
      u.quantidade += q?.valor ?? 0; u.areaHa += area;
    }
  };
  for (const op of ds.operacoes) {
    if (!osIds.has(op.osId)) continue;
    const ac = ds.aeronaves.find((a) => a.id === op.aeronaveId)?.identificacao ?? '';
    somar(op.osId, op.calda, op.itens.reduce((t, i) => t + (i.areaHa > 0 ? i.areaHa : 0), 0));
    for (const it of op.itens) {
      if (!(it.areaHa > 0)) continue;
      const x = pega(it.talhaoId, fazDaOS.get(op.osId) ?? '');
      anotar(it.talhaoId, op.calda);
      if ((x.ultimaData ?? '') < op.data) x.ultimaData = op.data;
      if (ac && !x.drones.includes(ac)) x.drones.push(ac);
    }
  }
  for (const l of ds.lancamentos ?? []) {
    if (!osIds.has(l.osId)) continue;
    somar(l.osId, caldaOS.get(l.osId), l.itens.reduce((t, i) => t + (i.areaHa > 0 ? i.areaHa : 0), 0));
    for (const it of l.itens) if (it.areaHa > 0) { const x = pega(it.talhaoId, fazDaOS.get(l.osId) ?? ''); if (!prodTal.has(it.talhaoId)) anotar(it.talhaoId, caldaOS.get(l.osId)); if ((x.ultimaData ?? '') < l.data) x.ultimaData = l.data; }
  }
  for (const o of ordens) for (const it of o.itens) if (!prodTal.has(it.talhaoId)) anotar(it.talhaoId, o.calda);
  for (const x of info.values()) {
    x.programadoHa = round(x.programadoHa, 2); x.aplicadoHa = round(x.aplicadoHa, 2);
    x.pct = x.programadoHa > 0 ? round(x.aplicadoHa / x.programadoHa, 4) : null;
    x.situacao = !x.programadoHa ? (x.aplicadoHa > 0 ? 'parcial' : 'fora') : (x.pct ?? 0) >= 0.95 ? 'aplicado' : obst.has(x.talhaoId) ? 'obstaculo' : x.aplicadoHa > 0.005 ? 'parcial' : 'programado';
    x.produtos = [...(prodTal.get(x.talhaoId)?.values() ?? [])]; x.drones.sort();
  }
  const camp = ds.campanhas.find((c) => c.id === campanhaId);
  const refs = [camp?.calda, ...ordens.map((o) => o.calda)].flatMap((c) => c?.produtos ?? []);
  for (const u of usados.values()) { const r = refs.find((p) => nomeProd(p.produtoId)?.nome === u.nome && p.unidade === u.unidadeDose); u.dose = r ? r.dosePlanejada : null; }
  for (const p of [camp?.calda, ...ordens.filter((o) => !fazendaId || o.fazendaId === fazendaId).map((o) => o.calda)].flatMap((c) => c?.produtos ?? [])) {
    const k = `${p.produtoId}|${p.unidade}`; if (usados.has(k)) continue;
    const pr = nomeProd(p.produtoId);
    usados.set(k, { nome: pr?.nome ?? '—', codigo: pr?.codigo ?? '', classe: pr?.classe ?? '', dose: p.dosePlanejada, unidadeDose: p.unidade, quantidade: 0, unidade: quantidadeTotal(p.dosePlanejada, p.unidade, 1)?.unidade ?? '', areaHa: 0 });
  }
  const produtos = [...usados.values()].map((u) => ({ ...u, quantidade: round(u.quantidade, 3), areaHa: round(u.areaHa, 2) })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  // ligação talhão do app → chave do mapa
  const chaveDe = new Map<string, string>();
  const fzCod = new Map(ds.fazendas.map((f) => [f.id, f.codigo]));
  for (const t of ds.talhoes) if (!t.geral) chaveDe.set(t.id, chaveMapa(fzCod.get(t.fazendaId) ?? '', t.codigo));
  const porChave = new Map<string, InfoTalhao>();
  for (const x of info.values()) { const k = chaveDe.get(x.talhaoId); if (k) porChave.set(k, x); }
  return { info, porChave, produtos, campanha: camp?.nome ?? '', fazendasCampanha: [...new Set(ordens.map((o) => o.fazendaId))] };
}

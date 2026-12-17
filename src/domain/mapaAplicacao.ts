/**
 * Mapa de aplicação: situação de cada talhão numa campanha (independe de contorno) e produtos da campanha.
 * Programado = itens das OS não canceladas da campanha; aplicado = operações + lançamentos dessas OS.
 * O desenho junta isso aos contornos da camada base pela chave zona (= código da fazenda) + número do talhão.
 */
import { areaComProduto, recebeuProduto } from './insumoTalhao';
import { aplicadoPorItem, chaveItem, quantidadeTotal, round } from './calc';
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
  /** última aplicação na campanha em qualquer data (para mostrar quando ficou fora do período) */
  ultimaGeral: string | null;
}
export interface ProdutoCampanha { produtoId: string; nome: string; codigo: string; classe: string; dose: number | null; unidadeDose: string; quantidade: number; unidade: string; areaHa: number }

export const semZero = (s: string) => String(s ?? '').trim().replace(/^0+(?=\d)/, '');
/** Chave de ligação com o mapa: zona (código da fazenda) | número do talhão. */
export const chaveMapa = (zona: string, talhao: string) => `${semZero(zona)}|${semZero(talhao)}`;

/**
 * `periodo`: só conta as aplicações dentro dele e as OS que saíram nele ou que tiveram aplicação nele
 * (ex.: 2ª aplicação da mesma campanha: o período a partir do início dela mostra só o que já foi feito nesta passada).
 * `produtoId`: só as OS cuja calda leva o produto e só as aplicações feitas com ele (a calda da operação ou, nos
 * lançamentos, a da OS) — o mapa pinta onde aquele produto foi aplicado.
 */
export function situacaoCampanha(ds: Dataset, campanhaId: string, fazendaId = '', periodo?: { de: string; ate: string }, produtoId = '') {
  const dentro = (d: string) => !periodo || ((!periodo.de || d >= periodo.de) && (!periodo.ate || d <= periodo.ate));
  const leva = (c: Calda | undefined) => !produtoId || !!c?.produtos.some((p) => p.produtoId === produtoId);
  const caldaDaOS = new Map(ds.ordens.map((o) => [o.id, o.calda]));
  const comProd = (r: { osId: string; calda?: Calda }) => leva('aeronaveId' in r ? r.calda : caldaDaOS.get(r.osId));
  // com produto escolhido: talhão marcado "sem este produto" ao fechar a área não conta
  const soComProd = <T extends { osId: string; itens: { talhaoId: string; areaHa: number }[] }>(r: T): T => (produtoId ? { ...r, itens: r.itens.filter((i) => recebeuProduto(ds, r.osId, i.talhaoId, produtoId)) } : r);
  const opsP = ds.operacoes.filter(comProd).map(soComProd);
  const lancP = (ds.lancamentos ?? []).filter(comProd).map(soComProd);
  const osComApl = new Set([...opsP, ...lancP].map((r) => r.osId));
  const daCamp = ds.ordens.filter((o) => o.status !== 'cancelada' && o.campanhaId === campanhaId && (leva(o.calda) || osComApl.has(o.id)));
  const idsCamp = new Set(daCamp.map((o) => o.id));
  const ultimaGeral = new Map<string, string>();
  const comAplNoPer = new Set<string>();
  for (const r of [...opsP, ...lancP]) {
    if (!idsCamp.has(r.osId)) continue;
    if (dentro(r.data)) comAplNoPer.add(r.osId);
    for (const it of r.itens) if (it.areaHa > 0 && (ultimaGeral.get(it.talhaoId) ?? '') < r.data) ultimaGeral.set(it.talhaoId, r.data);
  }
  const ordens = periodo ? daCamp.filter((o) => dentro(o.emissao ?? '') || comAplNoPer.has(o.id)) : daCamp;
  const osIds = new Set(ordens.map((o) => o.id));
  const fazDaOS = new Map(ordens.map((o) => [o.id, o.fazendaId]));
  const caldaOS = new Map(ordens.map((o) => [o.id, o.calda]));
  const apl = aplicadoPorItem([...opsP, ...lancP].filter((a) => osIds.has(a.osId) && dentro(a.data)));
  const nomeProd = (id: string) => ds.produtos.find((x) => x.id === id);
  const info = new Map<string, InfoTalhao>();
  const pega = (talhaoId: string, fz: string) => info.get(talhaoId) ?? info.set(talhaoId, { talhaoId, fazendaId: fz, situacao: 'fora', programadoHa: 0, aplicadoHa: 0, pct: null, os: [], ultimaData: null, drones: [], produtos: [], ultimaGeral: null }).get(talhaoId)!;
  const obst = new Set<string>();
  for (const o of ordens) for (const it of o.itens) {
    if (produtoId && !recebeuProduto(ds, o.id, it.talhaoId, produtoId)) continue;
    const x = pega(it.talhaoId, o.fazendaId); x.programadoHa += it.areaPlanejadaHa; if (!x.os.includes(o.numero)) x.os.push(o.numero);
    if (o.concluidaManual && (apl.get(chaveItem(o.id, it.talhaoId)) ?? 0) < it.areaPlanejadaHa * 0.95) obst.add(it.talhaoId);
  }
  for (const [k, v] of apl) { const [osId, t] = k.split('|'); pega(t, fazDaOS.get(osId) ?? '').aplicadoHa += v; }
  const prodTal = new Map<string, Map<string, { nome: string; dose: number; unidade: string }>>();
  const anotar = (t: string, c: Calda | undefined, osId: string) => { for (const p of (c?.produtos ?? []).filter((q) => recebeuProduto(ds, osId, t, q.produtoId))) (prodTal.get(t) ?? prodTal.set(t, new Map()).get(t)!).set(p.produtoId, { nome: nomeProd(p.produtoId)?.nome ?? '—', dose: p.doseReal ?? p.dosePlanejada, unidade: p.unidade }); };
  const usados = new Map<string, ProdutoCampanha>();
  const somar = (osId: string, c: Calda | undefined, reg: { osId: string; itens: { talhaoId: string; areaHa: number }[] }) => {
    if (fazendaId && fazDaOS.get(osId) !== fazendaId) return;
    for (const p of c?.produtos ?? []) {
      const area = areaComProduto(ds, { osId, itens: reg.itens.filter((i) => i.areaHa > 0) }, p.produtoId);
      if (!(area > 0)) continue;
      const pr = nomeProd(p.produtoId); const q = quantidadeTotal(p.doseReal ?? p.dosePlanejada, p.unidade, area); const k = `${p.produtoId}|${p.unidade}`;
      const u = usados.get(k) ?? usados.set(k, { produtoId: p.produtoId, nome: pr?.nome ?? '—', codigo: pr?.codigo ?? '', classe: pr?.classe ?? '', dose: null, unidadeDose: p.unidade, quantidade: 0, unidade: q?.unidade ?? '', areaHa: 0 }).get(k)!;
      u.quantidade += q?.valor ?? 0; u.areaHa += area;
    }
  };
  for (const op of opsP) {
    if (!osIds.has(op.osId) || !dentro(op.data)) continue;
    const ac = ds.aeronaves.find((a) => a.id === op.aeronaveId)?.identificacao ?? '';
    somar(op.osId, op.calda, op);
    for (const it of op.itens) {
      if (!(it.areaHa > 0)) continue;
      const x = pega(it.talhaoId, fazDaOS.get(op.osId) ?? '');
      anotar(it.talhaoId, op.calda, op.osId);
      if ((x.ultimaData ?? '') < op.data) x.ultimaData = op.data;
      if (ac && !x.drones.includes(ac)) x.drones.push(ac);
    }
  }
  for (const l of lancP) {
    if (!osIds.has(l.osId) || !dentro(l.data)) continue;
    somar(l.osId, caldaOS.get(l.osId), l);
    for (const it of l.itens) if (it.areaHa > 0) { const x = pega(it.talhaoId, fazDaOS.get(l.osId) ?? ''); if (!prodTal.has(it.talhaoId)) anotar(it.talhaoId, caldaOS.get(l.osId), l.osId); if ((x.ultimaData ?? '') < l.data) x.ultimaData = l.data; }
  }
  for (const o of ordens) for (const it of o.itens) if (!prodTal.has(it.talhaoId)) anotar(it.talhaoId, o.calda, o.id);
  for (const x of info.values()) {
    x.programadoHa = round(x.programadoHa, 2); x.aplicadoHa = round(x.aplicadoHa, 2);
    x.pct = x.programadoHa > 0 ? round(x.aplicadoHa / x.programadoHa, 4) : null;
    x.situacao = !x.programadoHa ? (x.aplicadoHa > 0 ? 'parcial' : 'fora') : (x.pct ?? 0) >= 0.95 ? 'aplicado' : obst.has(x.talhaoId) ? 'obstaculo' : x.aplicadoHa > 0.005 ? 'parcial' : 'programado';
    x.produtos = [...(prodTal.get(x.talhaoId)?.values() ?? [])]; x.drones.sort();
    x.ultimaGeral = ultimaGeral.get(x.talhaoId) ?? null;
  }
  // talhões da campanha que ficaram fora do período: sem OS no período, mas com a última aplicação para o quadro
  if (periodo) for (const o of daCamp) if (!osIds.has(o.id)) for (const it of o.itens) if (!info.has(it.talhaoId)) { const x = pega(it.talhaoId, o.fazendaId); x.ultimaGeral = ultimaGeral.get(it.talhaoId) ?? null; }
  const camp = ds.campanhas.find((c) => c.id === campanhaId);
  const refs = [camp?.calda, ...ordens.map((o) => o.calda)].flatMap((c) => c?.produtos ?? []);
  // dose mostrada = a usada de fato (quantidade ÷ área, na unidade da dose); sem uso, a planejada da calda
  for (const u of usados.values()) {
    const f = u.areaHa > 0 ? quantidadeTotal(1, u.unidadeDose as never, u.areaHa)?.valor ?? 0 : 0;
    if (f > 0 && u.quantidade > 0) u.dose = round(u.quantidade / f, 4);
    else { const r = refs.find((p) => nomeProd(p.produtoId)?.nome === u.nome && p.unidade === u.unidadeDose); u.dose = r ? r.dosePlanejada : null; }
  }
  for (const p of [camp?.calda, ...ordens.filter((o) => !fazendaId || o.fazendaId === fazendaId).map((o) => o.calda)].flatMap((c) => c?.produtos ?? [])) {
    const k = `${p.produtoId}|${p.unidade}`; if (usados.has(k)) continue;
    const pr = nomeProd(p.produtoId);
    usados.set(k, { produtoId: p.produtoId, nome: pr?.nome ?? '—', codigo: pr?.codigo ?? '', classe: pr?.classe ?? '', dose: p.dosePlanejada, unidadeDose: p.unidade, quantidade: 0, unidade: quantidadeTotal(p.dosePlanejada, p.unidade, 1)?.unidade ?? '', areaHa: 0 });
  }
  const produtos = [...usados.values()].filter((u) => !produtoId || u.produtoId === produtoId).map((u) => ({ ...u, quantidade: round(u.quantidade, 3), areaHa: round(u.areaHa, 2) })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  // ligação talhão do app → chave do mapa
  const chaveDe = new Map<string, string>();
  const fzCod = new Map(ds.fazendas.map((f) => [f.id, f.codigo]));
  for (const t of ds.talhoes) if (!t.geral) chaveDe.set(t.id, chaveMapa(fzCod.get(t.fazendaId) ?? '', t.codigo));
  const porChave = new Map<string, InfoTalhao>();
  for (const x of info.values()) { const k = chaveDe.get(x.talhaoId); if (k) porChave.set(k, x); }
  return { info, porChave, produtos, campanha: camp?.nome ?? '', fazendasCampanha: [...new Set(ordens.map((o) => o.fazendaId))] };
}

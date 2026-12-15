/**
 * Mapa de aplicação: situação de cada talhão (com contorno do KML) numa campanha.
 * Programado = itens das OS não canceladas da campanha; aplicado = operações + lançamentos dessas OS.
 */
import { aplicacoes, aplicadoPorItem, chaveItem, quantidadeTotal, round } from './calc';
import type { Calda, Dataset } from './types';

export type SituacaoTalhao = 'aplicado' | 'parcial' | 'programado' | 'obstaculo' | 'fora';
export const SITUACOES: { id: SituacaoTalhao; rotulo: string; cor: string }[] = [
  { id: 'aplicado', rotulo: 'Aplicado (≥ 95%)', cor: '#1f8a4c' },
  { id: 'parcial', rotulo: 'Aplicado em parte', cor: '#8fd19e' },
  { id: 'programado', rotulo: 'Programado, a aplicar', cor: '#4a7fd4' },
  { id: 'obstaculo', rotulo: 'OS concluída com saldo (obstáculo)', cor: '#e8892b' },
  { id: 'fora', rotulo: 'Fora da programação', cor: '#d5dbe3' },
];

export interface TalhaoMapa {
  id: string; fazendaId: string; codigo: string; poligono: [number, number][];
  situacao: SituacaoTalhao; programadoHa: number; aplicadoHa: number; pct: number | null;
  areaHa: number; os: string[]; ultimaData: string | null; drones: string[]; restricaoVoo: boolean;
  campanha: string;
  /** produtos aplicados no talhão (calda das operações; sem voo, a calda da OS) */
  produtos: { nome: string; dose: number; unidade: string }[];
}

export interface ProdutoCampanha { nome: string; codigo: string; classe: string; dose: number | null; unidadeDose: string; quantidade: number; unidade: string; areaHa: number }

export interface MapaAplicacao {
  talhoes: TalhaoMapa[];
  /** fazendas no escopo e quantos talhões delas não têm contorno */
  fazendas: { id: string; nome: string; codigo: string; comContorno: number; semContorno: number; programadoHa: number; aplicadoHa: number }[];
  resumo: Record<SituacaoTalhao, { n: number; ha: number }>;
  /** produtos da campanha: dose planejada e quantidade usada (dose × área) nas aplicações do escopo */
  produtos: ProdutoCampanha[];
}

export function mapaAplicacao(ds: Dataset, campanhaId: string, fazendaId = ''): MapaAplicacao {
  const ordens = ds.ordens.filter((o) => o.status !== 'cancelada' && (!campanhaId || o.campanhaId === campanhaId));
  const osIds = new Set(ordens.map((o) => o.id));
  const regs = aplicacoes(ds).filter((a) => osIds.has(a.osId));
  const apl = aplicadoPorItem(regs);
  const prog = new Map<string, { ha: number; os: string[]; obst: boolean }>();
  for (const o of ordens) for (const it of o.itens) {
    const p = prog.get(it.talhaoId) ?? prog.set(it.talhaoId, { ha: 0, os: [], obst: false }).get(it.talhaoId)!;
    p.ha += it.areaPlanejadaHa; p.os.push(o.numero);
    const a = apl.get(chaveItem(o.id, it.talhaoId)) ?? 0;
    if (o.concluidaManual && a < it.areaPlanejadaHa * 0.95) p.obst = true;
  }
  const aplTal = new Map<string, number>();
  for (const [k, v] of apl) { const t = k.split('|')[1]; aplTal.set(t, (aplTal.get(t) ?? 0) + v); }
  const ultima = new Map<string, string>(); const drones = new Map<string, Set<string>>();
  const prodTal = new Map<string, Map<string, { nome: string; dose: number; unidade: string }>>();
  const nomeProd = (id: string) => ds.produtos.find((x) => x.id === id);
  const anotar = (talhaoId: string, calda: Calda | undefined) => {
    for (const p of calda?.produtos ?? []) {
      const m = prodTal.get(talhaoId) ?? prodTal.set(talhaoId, new Map()).get(talhaoId)!;
      m.set(p.produtoId, { nome: nomeProd(p.produtoId)?.nome ?? '—', dose: p.doseReal ?? p.dosePlanejada, unidade: p.unidade });
    }
  };
  // produtos usados no escopo (fazenda escolhida ou campanha): dose × área de cada registro
  const usados = new Map<string, ProdutoCampanha>();
  const somar = (fazendaDaOS: string, calda: Calda | undefined, area: number) => {
    if (fazendaId && fazendaDaOS !== fazendaId) return;
    for (const p of calda?.produtos ?? []) {
      const pr = nomeProd(p.produtoId); const dose = p.doseReal ?? p.dosePlanejada; const q = quantidadeTotal(dose, p.unidade, area);
      const k = `${p.produtoId}|${p.unidade}`;
      const u = usados.get(k) ?? usados.set(k, { nome: pr?.nome ?? '—', codigo: pr?.codigo ?? '', classe: pr?.classe ?? '', dose: null, unidadeDose: p.unidade, quantidade: 0, unidade: q?.unidade ?? '', areaHa: 0 }).get(k)!;
      u.quantidade += q?.valor ?? 0; u.areaHa += area;
    }
  };
  const fazDaOS = new Map(ordens.map((o) => [o.id, o.fazendaId]));
  for (const op of ds.operacoes) {
    if (!osIds.has(op.osId)) continue;
    const ac = ds.aeronaves.find((a) => a.id === op.aeronaveId)?.identificacao ?? '';
    somar(fazDaOS.get(op.osId) ?? '', op.calda, op.itens.reduce((t, i) => t + (i.areaHa > 0 ? i.areaHa : 0), 0));
    for (const it of op.itens) {
      if (!(it.areaHa > 0)) continue;
      anotar(it.talhaoId, op.calda);
      if ((ultima.get(it.talhaoId) ?? '') < op.data) ultima.set(it.talhaoId, op.data);
      (drones.get(it.talhaoId) ?? drones.set(it.talhaoId, new Set()).get(it.talhaoId)!).add(ac);
    }
  }
  const caldaOS = new Map(ordens.map((o) => [o.id, o.calda]));
  for (const l of ds.lancamentos ?? []) {
    if (!osIds.has(l.osId)) continue;
    somar(fazDaOS.get(l.osId) ?? '', caldaOS.get(l.osId), l.itens.reduce((t, i) => t + (i.areaHa > 0 ? i.areaHa : 0), 0));
    for (const it of l.itens) if (it.areaHa > 0) { if (!prodTal.has(it.talhaoId)) anotar(it.talhaoId, caldaOS.get(l.osId)); if ((ultima.get(it.talhaoId) ?? '') < l.data) ultima.set(it.talhaoId, l.data); }
  }
  // talhão ainda sem aplicação: produtos previstos na calda da OS
  for (const o of ordens) for (const it of o.itens) if (!prodTal.has(it.talhaoId)) anotar(it.talhaoId, o.calda);
  // dose planejada de referência: a da calda da campanha (ou da 1ª OS que tiver o produto)
  const camp = ds.campanhas.find((c) => c.id === campanhaId);
  for (const u of usados.values()) {
    const ref = [camp?.calda, ...ordens.map((o) => o.calda)].flatMap((c) => c?.produtos ?? []).find((p) => nomeProd(p.produtoId)?.nome === u.nome && p.unidade === u.unidadeDose);
    u.dose = ref ? ref.dosePlanejada : null;
  }
  // produtos previstos na campanha que ainda não foram usados entram com quantidade 0
  for (const p of [camp?.calda, ...ordens.filter((o) => !fazendaId || o.fazendaId === fazendaId).map((o) => o.calda)].flatMap((c) => c?.produtos ?? [])) {
    const k = `${p.produtoId}|${p.unidade}`; if (usados.has(k)) continue;
    const pr = nomeProd(p.produtoId); const q = quantidadeTotal(p.dosePlanejada, p.unidade, 1);
    usados.set(k, { nome: pr?.nome ?? '—', codigo: pr?.codigo ?? '', classe: pr?.classe ?? '', dose: p.dosePlanejada, unidadeDose: p.unidade, quantidade: 0, unidade: q?.unidade ?? '', areaHa: 0 });
  }
  const nomeCamp = camp?.nome ?? '';

  // escopo: a fazenda escolhida, ou as fazendas com OS na campanha
  const fzIds = fazendaId ? new Set([fazendaId]) : new Set(ordens.map((o) => o.fazendaId));
  const talhoes: TalhaoMapa[] = [];
  const fazendas: MapaAplicacao['fazendas'] = [];
  for (const fz of ds.fazendas.filter((f) => fzIds.has(f.id))) {
    const ts = ds.talhoes.filter((t) => t.fazendaId === fz.id && !t.geral);
    let com = 0, sem = 0, pH = 0, aH = 0;
    for (const t of ts) {
      const p = prog.get(t.id); const a = aplTal.get(t.id) ?? 0;
      pH += p?.ha ?? 0; aH += a;
      if (!t.poligono || t.poligono.length < 3) { if (p) sem++; continue; }
      com++;
      const pct = p && p.ha > 0 ? a / p.ha : null;
      const situacao: SituacaoTalhao = !p ? (a > 0 ? 'parcial' : 'fora') : pct !== null && pct >= 0.95 ? 'aplicado' : p.obst ? 'obstaculo' : a > 0.005 ? 'parcial' : 'programado';
      talhoes.push({ id: t.id, fazendaId: fz.id, codigo: t.codigo, poligono: t.poligono, situacao, programadoHa: round(p?.ha ?? 0, 2), aplicadoHa: round(a, 2), pct: pct === null ? null : round(pct, 4), areaHa: t.areaPlantadaHa ?? t.areaHa, os: [...new Set(p?.os ?? [])], ultimaData: ultima.get(t.id) ?? null, drones: [...(drones.get(t.id) ?? [])].filter(Boolean).sort(), restricaoVoo: !!t.restricaoVoo, campanha: p || a > 0 ? nomeCamp : '', produtos: [...(prodTal.get(t.id)?.values() ?? [])] });
    }
    fazendas.push({ id: fz.id, nome: fz.nome, codigo: fz.codigo, comContorno: com, semContorno: sem, programadoHa: round(pH, 2), aplicadoHa: round(aH, 2) });
  }
  const resumo = Object.fromEntries(SITUACOES.map((s) => [s.id, { n: 0, ha: 0 }])) as MapaAplicacao['resumo'];
  for (const t of talhoes) { resumo[t.situacao].n++; resumo[t.situacao].ha = round(resumo[t.situacao].ha + (t.situacao === 'fora' ? t.areaHa : t.programadoHa || t.aplicadoHa), 2); }
  fazendas.sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true }));
  const produtos = [...usados.values()].map((u) => ({ ...u, quantidade: round(u.quantidade, 3), areaHa: round(u.areaHa, 2) })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  return { talhoes, fazendas, resumo, produtos };
}

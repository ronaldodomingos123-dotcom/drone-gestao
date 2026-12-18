/**
 * Resumo de UM dia de operação (base do "Diário de aplicações").
 * Tudo é derivado dos registros: nada é digitado de novo.
 *
 * Convenção de dia: uma operação pertence ao dia em que COMEÇOU (aplicação noturna que passa da
 * meia-noite continua contando no dia de início).
 */
import type { Indices } from './analytics';
import { inicioNoDiaMin } from './turnoNoturno';
import { areaComProduto } from './insumoTalhao';
import { minutosParadasRelogio, ultimo, aplicacoes, aplicadoPorItem, areaObstaculo, areaOperacao, areaPlanejadaOS, duracaoParadaMin, duracaoTotalMin, isoLocalParaMin, quantidadeTotal, somaParadasMin } from './calc';
import type { Dataset, LeituraClima, MotivoParada, Operacao, UnidadeDose } from './types';
import { MOTIVOS_CLIMATICOS } from './types';
import { registrar } from './base';

export interface FiltroDia { turnoId: string; liderId: string; campanhaId: string }

export interface EventoLinhaTempo {
  minutoAbs: number; // minutos desde 00:00 do dia (pode passar de 1440 após a meia-noite)
  hora: string;
  tipo: 'inicio' | 'pausa' | 'retomada' | 'fim' | 'impedida';
  texto: string;
  aeronave: string;
  climatico: boolean;
  /** de onde vem o evento (para editar/excluir): voo e, se for parada/retomada, a parada */
  refs: { opId: string; paradaId?: string; aeronave: string }[];
}

export interface ResumoDia {
  data: string;
  ops: Operacao[];
  areaDia: number;
  /** parte da área do dia lançada sem voo (sequência/ficha diária) */
  areaLancadaDia: number;
  inicioMin: number | null; // minutos desde 00:00 do dia
  fimMin: number | null; // pode passar de 1440
  jornadaMin: number;
  minEfetivoSoma: number; // soma entre drones (base do ha/h por drone)
  /** tempo em que pelo menos um drone estava aplicando (drones simultâneos contam uma vez) */
  minEfetivoOperacao: number;
  /** tempo parado no relógio: união das paradas registradas (drones parados ao mesmo tempo contam uma vez) */
  minParadoOperacao: number;
  minParadoSoma: number;
  minTotalSoma: number;
  fazendas: { fazendaId: string; area: number; talhoes: number; os: string[] }[];
  produtos: { produtoId: string; dose: number; unidade: UnidadeDose; quantidade: { valor: number; unidade: 'L' | 'kg' } | null; lotes: string[]; /** Campanhas em que o produto entrou no dia e a área onde foi usado. */ campanhaIds: string[]; area: number }[];
  porAeronave: { aeronaveId: string; area: number; minEfetivo: number; minTotal: number; ops: number }[];
  climaInicial: LeituraClima | null;
  climaFinal: LeituraClima | null;
  turnos: string[];
  lideres: string[];
  campanhas: string[];
  impedidas: number;
  eventos: EventoLinhaTempo[];
  observacoes: { aeronave: string; texto: string; opIds: string[]; original?: string }[];
  // Campanha até o dia
  planejadoEscopo: number;
  obstaculosEscopo: number;
  acumuladoAteDia: number;
  diasOperacaoAteDia: number;
  areaPorDiaAteDia: { data: string; area: number }[];
  /** Progresso por campanha em andamento no dia (aplicou no dia ou ainda não terminou); a filtrada, se houver filtro. */
  progressoCampanhas: ProgressoCampanhaDia[];
}

export interface ProgressoCampanhaDia {
  campanhaId: string; aplicouNoDia: boolean; areaDia: number;
  planejado: number; obstaculos: number; acumuladoAteDia: number; diasOperacao: number;
  areaPorDia: { data: string; area: number }[];
}

export function datasComOperacao(ds: Dataset, f: FiltroDia): string[] {
  const lanc = f.turnoId || f.liderId ? [] : (ds.lancamentos ?? []).filter((l) => !f.campanhaId || l.campanhaId === f.campanhaId);
  return [...new Set([...ds.operacoes.filter((o) => passa(o, f)), ...lanc].map((o) => o.data))].sort();
}

const passa = (o: Operacao, f: FiltroDia) =>
  (!f.turnoId || o.turnoId === f.turnoId) && (!f.liderId || o.liderId === f.liderId) && (!f.campanhaId || o.campanhaId === f.campanhaId);

export function resumoDia(ds: Dataset, idx: Indices, data: string, f: FiltroDia): ResumoDia {
  const ops = ds.operacoes.filter((o) => o.data === data && passa(o, f) && idx.os.get(o.osId)?.status !== 'cancelada')
    .sort((a, b) => inicioNoDiaMin(ds, a) - inicioNoDiaMin(ds, b));
  const lancDia = (ds.lancamentos ?? []).filter((l) => l.data === data && (!f.campanhaId || l.campanhaId === f.campanhaId) && !f.turnoId && !f.liderId && idx.os.get(l.osId)?.status !== 'cancelada');
  const areaLancadaDia = lancDia.reduce((s, l) => s + areaOperacao(l), 0);
  const areaDia = ops.reduce((s, o) => s + areaOperacao(o), 0) + areaLancadaDia;

  let inicioMin: number | null = null;
  let fimMin: number | null = null;
  let minEfetivoSoma = 0, minParadoSoma = 0, minTotalSoma = 0;
  const janelas: [number, number][] = [], ativos: [number, number][] = [];
  const eventos: EventoLinhaTempo[] = [];
  const baseDia = isoLocalParaMin(`${data}T00:00`) ?? 0;
  const relativo = (iso: string) => (isoLocalParaMin(iso) ?? baseDia) - baseDia;
  const hhmm = (abs: number) => `${String(Math.floor((abs % 1440) / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;

  for (const op of ops) {
    const ac = ds.aeronaves.find((a) => a.id === op.aeronaveId)?.identificacao ?? '—';
    const ini = inicioNoDiaMin(ds, op); // voo da madrugada de turno noturno: depois da meia-noite (+24 h)
    const tot = duracaoTotalMin(op.horaInicio, op.horaFim) ?? 0;
    const fim = ini + tot;
    inicioMin = inicioMin === null ? ini : Math.min(inicioMin, ini);
    fimMin = fimMin === null ? fim : Math.max(fimMin, fim);
    const paradas = (idx.paradasPorOp.get(op.id) ?? []).slice().sort((a, b) => a.inicio.localeCompare(b.inicio));
    minEfetivoSoma += op.tempoEfetivoMin;
    // intervalos: janela do voo e trechos aplicando (janela − paradas)
    if (tot > 0 && op.status !== 'impedida_clima') {
      janelas.push([ini, fim]);
      let cur = ini;
      const ps = paradas.map((p) => [Math.max(ini, relativo(p.inicio)), Math.min(fim, p.fim ? relativo(p.fim) : fim)] as [number, number]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
      for (const [a, b] of ps) { if (a > cur) ativos.push([cur, a]); cur = Math.max(cur, b); }
      if (fim > cur) ativos.push([cur, fim]);
    }
    minParadoSoma += somaParadasMin(paradas);
    minTotalSoma += tot;
    if (op.status === 'impedida_clima') {
      eventos.push({ minutoAbs: ini, hora: hhmm(ini), tipo: 'impedida', texto: `Operação impedida — ${paradas[0]?.motivo ?? 'clima'}`, aeronave: ac, climatico: true, refs: [{ opId: op.id, aeronave: ac }] });
      continue;
    }
    eventos.push({ minutoAbs: ini, hora: hhmm(ini), tipo: 'inicio', texto: 'Início da aplicação', aeronave: ac, climatico: false, refs: [{ opId: op.id, aeronave: ac }] });
    for (const p of paradas) {
      // abastecimento/reabastecimento é rotina do voo: não polui a linha do tempo
      if (p.motivo === 'Abastecimento/reabastecimento') continue;
      const a = relativo(p.inicio);
      const climatico = MOTIVOS_CLIMATICOS.includes(p.motivo as MotivoParada);
      eventos.push({ minutoAbs: a, hora: hhmm(a), tipo: 'pausa', texto: p.motivo + (p.observacoes ? ` — ${p.observacoes}` : ''), aeronave: ac, climatico, refs: [{ opId: op.id, paradaId: p.id, aeronave: ac }] });
      if (p.fim && duracaoParadaMin(p) !== null && relativo(p.fim) < fim) {
        const b = relativo(p.fim);
        eventos.push({ minutoAbs: b, hora: hhmm(b), tipo: 'retomada', texto: climatico ? 'Condições restabelecidas' : 'Retomada da aplicação', aeronave: ac, climatico: false, refs: [{ opId: op.id, paradaId: p.id, aeronave: ac }] });
      }
    }
    eventos.push({ minutoAbs: fim, hora: hhmm(fim), tipo: 'fim', texto: 'Fim da aplicação', aeronave: ac, climatico: false, refs: [{ opId: op.id, aeronave: ac }] });
  }
  // mesmo evento, mesma hora, em vários drones → um só item com os drones juntos (mesmo que intercalados)
  // no mesmo minuto: retomada e fim do voo anterior vêm antes do início do voo seguinte; o início vem antes de uma parada que começa junto
  const ORDEM_EV: Record<string, number> = { retomada: 0, fim: 1, inicio: 2, impedida: 2, pausa: 3 };
  const juntos = new Map<string, EventoLinhaTempo>();
  for (const ev of eventos) {
    const k = `${ev.minutoAbs}|${ev.tipo}|${ev.texto}`;
    const j = juntos.get(k);
    if (j) { j.aeronave = `${j.aeronave}, ${ev.aeronave}`; j.refs = [...j.refs, ...ev.refs]; } else juntos.set(k, { ...ev, refs: [...ev.refs] });
  }
  eventos.length = 0;
  eventos.push(...[...juntos.values()].sort((a, b) => a.minutoAbs - b.minutoAbs || ORDEM_EV[a.tipo] - ORDEM_EV[b.tipo] || a.aeronave.localeCompare(b.aeronave)));

  // Fazendas
  const mf = new Map<string, { fazendaId: string; area: number; talhoes: Set<string>; os: Set<string> }>();
  for (const op of [...ops, ...lancDia]) {
    const os = idx.os.get(op.osId);
    if (!os) continue;
    for (const it of op.itens) {
      const r = mf.get(os.fazendaId) ?? { fazendaId: os.fazendaId, area: 0, talhoes: new Set(), os: new Set() };
      r.area += it.areaHa; r.talhoes.add(it.talhaoId); r.os.add(os.numero);
      mf.set(os.fazendaId, r);
    }
  }
  const fazendas = [...mf.values()].map((r) => ({ fazendaId: r.fazendaId, area: r.area, talhoes: r.talhoes.size, os: [...r.os] })).sort((a, b) => b.area - a.area);

  // Produtos: dose ponderada pela área (se doses diferirem entre operações) e quantidade total do dia
  const mp = new Map<string, { produtoId: string; somaDoseArea: number; area: number; unidade: UnidadeDose; lotes: Set<string>; camps: Set<string> }>();
  for (const op of ops) {
    for (const p of op.calda.produtos) {
      const a = areaComProduto(ds, op, p.produtoId);
      if (!(a > 0)) continue;
      const r = mp.get(p.produtoId) ?? { produtoId: p.produtoId, somaDoseArea: 0, area: 0, unidade: p.unidade, lotes: new Set(), camps: new Set() };
      r.camps.add(op.campanhaId);
      r.somaDoseArea += (p.doseReal ?? p.dosePlanejada) * a; r.area += a;
      if (p.lote) r.lotes.add(p.lote);
      mp.set(p.produtoId, r);
    }
  }
  const produtos = [...mp.values()].map((r) => {
    const dose = r.area > 0 ? r.somaDoseArea / r.area : 0;
    return { produtoId: r.produtoId, dose, unidade: r.unidade, quantidade: quantidadeTotal(dose, r.unidade, r.area), lotes: [...r.lotes], campanhaIds: [...r.camps], area: r.area };
  });

  const ma = new Map<string, { aeronaveId: string; area: number; minEfetivo: number; minTotal: number; ops: number }>();
  for (const op of ops) {
    const r = ma.get(op.aeronaveId) ?? { aeronaveId: op.aeronaveId, area: 0, minEfetivo: 0, minTotal: 0, ops: 0 };
    r.area += areaOperacao(op); r.minEfetivo += op.tempoEfetivoMin; r.minTotal += duracaoTotalMin(op.horaInicio, op.horaFim) ?? 0; r.ops++;
    ma.set(op.aeronaveId, r);
  }

  const leituras = ops.flatMap((o) => o.clima);
  const climaInicial = ops[0]?.clima.find((l) => l.momento === 'inicio') ?? leituras[0] ?? null;
  const ultimaOp = ultimo([...ops].sort((a, b) => (inicioNoDiaMin(ds, a) + (duracaoTotalMin(a.horaInicio, a.horaFim) ?? 0)) - (inicioNoDiaMin(ds, b) + (duracaoTotalMin(b.horaInicio, b.horaFim) ?? 0))));
  const climaFinal = (ultimaOp ? ultimo(ultimaOp.clima.filter((l) => l.momento === 'fim')) : undefined) ?? ultimo(leituras) ?? null;

  // Campanha até o dia (escopo = campanhas do dia, ou a campanha filtrada)
  const campanhas = [...new Set([...ops, ...lancDia].map((o) => o.campanhaId))];
  const escopoCamp = f.campanhaId ? [f.campanhaId] : campanhas;
  const ordens = ds.ordens.filter((o) => o.status !== 'cancelada' && escopoCamp.includes(o.campanhaId));
  const opsAte = [...ds.operacoes, ...(ds.lancamentos ?? [])].filter((o) => escopoCamp.includes(o.campanhaId) && o.data <= data && idx.os.get(o.osId)?.status !== 'cancelada');
  const porDia = new Map<string, number>();
  for (const o of opsAte) porDia.set(o.data, (porDia.get(o.data) ?? 0) + areaOperacao(o));

  // Campanhas em andamento no dia: começaram até o dia e (aplicaram no dia, ou têm OS em aberto, ou ainda aplicaram depois do dia).
  const aplPorItem = aplicadoPorItem(aplicacoes(ds));
  const todasApl = [...ds.operacoes, ...(ds.lancamentos ?? [])].filter((o) => idx.os.get(o.osId)?.status !== 'cancelada');
  const progressoCampanhas: ProgressoCampanhaDia[] = (f.campanhaId ? ds.campanhas.filter((c) => c.id === f.campanhaId) : ds.campanhas).flatMap((c) => {
    const os = ds.ordens.filter((o) => o.campanhaId === c.id && o.status !== 'cancelada');
    if (!os.length) return [];
    const apl = todasApl.filter((o) => o.campanhaId === c.id);
    const aplicouNoDia = campanhas.includes(c.id);
    const emAberto = os.some((o) => o.status !== 'concluida');
    const aplicouDepois = apl.some((o) => o.data > data);
    const comecou = (c.inicio || '') <= data || apl.some((o) => o.data <= data);
    if (!f.campanhaId && !aplicouNoDia && !(comecou && (emAberto || aplicouDepois))) return [];
    const ate = apl.filter((o) => o.data <= data);
    const pd = new Map<string, number>();
    for (const o of ate) pd.set(o.data, (pd.get(o.data) ?? 0) + areaOperacao(o));
    return [{
      campanhaId: c.id, aplicouNoDia,
      areaDia: [...ops, ...lancDia].filter((o) => o.campanhaId === c.id).reduce((s, o) => s + areaOperacao(o), 0),
      planejado: os.reduce((s, o) => s + areaPlanejadaOS(o), 0),
      obstaculos: os.reduce((s, o) => s + areaObstaculo(o, aplPorItem), 0),
      acumuladoAteDia: ate.reduce((s, o) => s + areaOperacao(o), 0),
      diasOperacao: [...pd.values()].filter((v) => v > 0).length,
      areaPorDia: [...pd.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, area]) => ({ data: d, area })),
    }];
  }).sort((a, b) => Number(b.aplicouNoDia) - Number(a.aplicouNoDia) || (ds.campanhas.find((c) => c.id === a.campanhaId)?.inicio ?? '').localeCompare(ds.campanhas.find((c) => c.id === b.campanhaId)?.inicio ?? ''));

  return {
    data, ops, areaDia, areaLancadaDia, inicioMin, fimMin,
    jornadaMin: inicioMin === null || fimMin === null ? 0 : fimMin - inicioMin,
    minEfetivoSoma, minParadoSoma, minTotalSoma,
    minEfetivoOperacao: duracaoUniao(ativos),
    minParadoOperacao: minutosParadasRelogio(ops.flatMap((o) => idx.paradasPorOp.get(o.id) ?? [])),
    fazendas, produtos, porAeronave: [...ma.values()].sort((a, b) => b.area - a.area),
    climaInicial, climaFinal,
    turnos: [...new Set(ops.map((o) => o.turnoId))],
    lideres: [...new Set(ops.map((o) => o.liderId))],
    campanhas,
    impedidas: ops.filter((o) => o.status === 'impedida_clima').length,
    eventos,
    observacoes: observacoesDigitadas(ds, ops),
    planejadoEscopo: ordens.reduce((s, o) => s + areaPlanejadaOS(o), 0),
    obstaculosEscopo: ordens.reduce((s, o) => s + areaObstaculo(o, aplicadoPorItem(aplicacoes(ds))), 0),
    acumuladoAteDia: opsAte.reduce((s, o) => s + areaOperacao(o), 0),
    diasOperacaoAteDia: [...porDia.values()].filter((v) => v > 0).length,
    areaPorDiaAteDia: [...porDia.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, area]) => ({ data: d, area })),
    progressoCampanhas,
  };
}

/** Notas que o próprio app escreve (não foram digitadas): ficam no registro da operação, mas não no Diário. */
const NOTA_AUTOMATICA = /^(Data corrigida:|Fechamento do dia\b|Importad[oa] d[oe] |Gerad[oa] (pelo|a partir))/i;

/**
 * Só o que foi digitado (observações do operador / da ficha), sem as notas técnicas automáticas.
 * Texto igual em vários voos do dia aparece uma vez, com os drones juntos.
 */
const partesObs = (txt: string) => txt.split(/\s+·\s+|\n+/);
const limparParte = (p: string) => p.replace(/^Encerramento:\s*/i, '').trim();
const ehAuto = (p: string) => NOTA_AUTOMATICA.test(limparParte(p));

/** Texto digitado (sem notas automáticas) de uma observação gravada — um texto por voo. */
export function textosDigitados(txt: string | undefined): string[] {
  const partes = partesObs(txt ?? '').filter((p) => p.trim() && !ehAuto(p)).map(limparParte);
  // "drone que não operou" é sempre uma observação à parte (uma por drone)
  const t = partes.filter((p) => !RE_NAO_OPEROU.test(p)).join(' · ');
  return [...(t ? [t] : []), ...partes.filter((p) => RE_NAO_OPEROU.test(p))];
}

/** Marca do texto de "drone que não operou no dia": "<drone> não operou — <motivo>[: detalhe]" (sem " · " no nome). */
export const RE_NAO_OPEROU = /^([^·]+?) não operou — (.+)$/;
export const MOTIVOS_NAO_OPEROU = ['Manutenção', 'Quebra / falha', 'Falta de piloto', 'Sem programação para os dois', 'Reserva', 'Clima', 'Outro'] as const;

export function observacoesDigitadas(ds: Dataset, ops: Operacao[]): { aeronave: string; texto: string; opIds: string[]; original?: string }[] {
  const porTexto = new Map<string, { acs: Set<string>; ids: string[] }>();
  for (const o of ops) {
    const ac = ds.aeronaves.find((a) => a.id === o.aeronaveId)?.identificacao ?? '—';
    for (const t of textosDigitados(o.observacoesOperador)) {
      const x = porTexto.get(t) ?? porTexto.set(t, { acs: new Set(), ids: [] }).get(t)!;
      x.acs.add(ac); x.ids.push(o.id);
    }
  }
  // "drone que não operou": aparece com o nome do drone parado, não do voo onde a nota ficou guardada
  return [...porTexto.entries()].map(([texto, x]) => {
    const m = RE_NAO_OPEROU.exec(texto);
    return m ? { aeronave: m[1], texto: `Não operou — ${m[2]}`, opIds: x.ids, original: texto } : { aeronave: [...x.acs].join(', '), texto, opIds: x.ids };
  }).sort((a, b) => Number(RE_NAO_OPEROU.test(b.original ?? '')) - Number(RE_NAO_OPEROU.test(a.original ?? '')));
}

/** Registra que um drone não operou no dia, com o motivo. Fica guardado no 1º voo do dia (de qualquer drone). */
export function adicionarDroneNaoOperou(ds: Dataset, opIdsDoDia: string[], aeronaveId: string, motivo: string, detalhe: string): string | null {
  const ac = ds.aeronaves.find((a) => a.id === aeronaveId);
  if (!ac) return 'Escolha o drone que não operou.';
  if (!motivo) return 'Escolha o motivo.';
  const voos = ds.operacoes.filter((o) => opIdsDoDia.includes(o.id));
  if (voos.some((o) => o.aeronaveId === aeronaveId)) return `${ac.identificacao} tem voo neste dia: use "Drones que operaram".`;
  const alvo = [...voos].sort((a, b) => (a.horaInicio ?? '').localeCompare(b.horaInicio ?? '') || a.id.localeCompare(b.id))[0];
  if (!alvo) return 'Nenhum voo neste dia para guardar a observação.';
  const d = detalhe.trim().replace(/\s*·\s*/g, ', ');
  const t = `${ac.identificacao} não operou — ${motivo}${d ? `: ${d}` : ''}`;
  if (textosDigitados(alvo.observacoesOperador).includes(t)) return 'Essa observação já está registrada.';
  alvo.observacoesOperador = [...partesObs(alvo.observacoesOperador ?? '').map((p) => p.trim()).filter(Boolean), t].join(' · ');
  registrar(ds, { entidade: 'operacao', entidadeId: alvo.id, acao: 'editar', resumo: `Observação adicionada: "${t}"`, depois: t });
  return null;
}

/**
 * Edita (novo texto) ou exclui (null) uma observação digitada nos voos indicados. As notas automáticas
 * ficam como estão. Retorna erro ou null.
 */
export function editarObservacao(ds: Dataset, opIds: string[], antigo: string, novo: string | null): string | null {
  const n = novo?.trim() ?? null;
  if (novo !== null && !n) return 'Escreva a observação ou use Excluir.';
  let mudou = 0;
  for (const o of ds.operacoes) {
    if (!opIds.includes(o.id) || !o.observacoesOperador) continue;
    const textos = textosDigitados(o.observacoesOperador);
    if (!textos.includes(antigo)) continue;
    const auto = partesObs(o.observacoesOperador).filter((p) => p.trim() && ehAuto(p)).map((p) => p.trim());
    const outros = textos.filter((t) => t !== antigo);
    o.observacoesOperador = [...auto, ...outros, ...(n ? [n] : [])].join(' · ');
    mudou++;
  }
  if (!mudou) return 'Observação não encontrada (talvez já tenha sido alterada). Atualize a tela.';
  registrar(ds, { entidade: 'operacao', entidadeId: opIds[0], acao: n ? 'editar' : 'excluir', resumo: n ? `Observação editada: "${antigo}" → "${n}"` : `Observação excluída: "${antigo}"`, antes: antigo, depois: n ?? undefined });
  return null;
}

/**
 * Adiciona uma observação digitada no dia, para os drones escolhidos. Grava num voo de cada drone:
 * de preferência um que ainda não tenha texto digitado (assim vira uma linha própria no Diário); se todos
 * tiverem, junta ao último voo do drone. Retorna erro ou null.
 */
export function adicionarObservacao(ds: Dataset, opIdsDoDia: string[], aeronaveIds: string[], texto: string): string | null {
  const t = texto.trim();
  if (!t) return 'Escreva a observação.';
  if (!aeronaveIds.length) return 'Escolha pelo menos um drone.';
  const gravados: string[] = [];
  for (const aid of aeronaveIds) {
    const voos = ds.operacoes.filter((o) => opIdsDoDia.includes(o.id) && o.aeronaveId === aid)
      .sort((a, b) => (a.horaFim ?? '').localeCompare(b.horaFim ?? '') || a.id.localeCompare(b.id));
    if (!voos.length) continue;
    const alvo = voos.find((o) => !textosDigitados(o.observacoesOperador).length) ?? voos[voos.length - 1];
    alvo.observacoesOperador = [...partesObs(alvo.observacoesOperador ?? '').map((p) => p.trim()).filter(Boolean), t].join(' · ');
    gravados.push(alvo.id);
  }
  if (!gravados.length) return 'Nenhum voo desses drones neste dia.';
  registrar(ds, { entidade: 'operacao', entidadeId: gravados[0], acao: 'editar', resumo: `Observação adicionada: "${t}"`, depois: t });
  return null;
}

/** Duração da união de intervalos (minutos), sem contar duas vezes o que se sobrepõe. */
export function duracaoUniao(iv: [number, number][]): number {
  const o = iv.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let tot = 0, ini = -Infinity, fim = -Infinity;
  for (const [a, b] of o) {
    if (a > fim) { if (fim > ini) tot += fim - ini; ini = a; fim = b; } else fim = Math.max(fim, b);
  }
  if (fim > ini) tot += fim - ini;
  return tot;
}

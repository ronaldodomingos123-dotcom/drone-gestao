/**
 * Programação mensal da safra: quanto cabe em cada mês e quanto é preciso aplicar para cumprir a meta.
 *
 * Método (combinado com a operação):
 *   ha/dia realista = drones × horas por dia × ha por hora efetiva × aproveitamento
 *                     (o resto do aproveitamento é abastecimento, mudança de área etc.)
 *   dias aptos      = dias do mês que faltam − dias perdidos por clima
 *                     (horas paradas por vento + chuva por equipamento no histórico ÷ 24,
 *                      proporcional aos dias que faltam no mês) − perda extra do drone (opcional)
 *   capacidade      = dias aptos × ha/dia realista            → "meta programável"
 *   meta necessária = o que falta × capacidade do mês ÷ capacidade de todos os meses que faltam
 *
 * Real, automático: programado = área das OS que saíram no mês (data de emissão); aplicado = lançamentos.
 */
import { addDias, areaOperacao, round, safeDiv } from './calc';
import { resumoDias, resumoSafra, type ResumoSafra } from './dias';
import { MOTIVOS_CLIMATICOS, type Dataset, type MotivoParada } from './types';

export interface ParamProgramacao {
  drones: number;
  horasDia: number;
  haHoraEfetiva: number;
  /** 0–1: parte das horas que vira aplicação (o resto: abastecimento, mudança de área…) */
  aproveitamento: number;
  /** horas paradas por equipamento em cada mês (jan…dez), histórico */
  ventoH: number[];
  chuvaH: number[];
  /** 0–1: dias perdidos a mais pelo drone (umidade, orvalho, temperatura…), sobre os dias do mês */
  perdaExtraDrone: number;
  fonteClima?: string;
}

/** Histórico das Uniports sem 2026 (vento 940 e chuva 904, horas por equipamento por mês; jan–abr só 2025). */
export const PARAM_PROGRAMACAO_PADRAO: ParamProgramacao = {
  drones: 2, horasDia: 16, haHoraEfetiva: 15, aproveitamento: 0.63,
  ventoH: [11.3, 0.4, 1.0, 0.0, 6.7, 7.1, 34.8, 58.4, 48.4, 53.1, 33.5, 17.0],
  chuvaH: [24.8, 34.6, 19.7, 0.3, 15.2, 30.6, 8.1, 5.0, 0.9, 25.1, 102.3, 87.4],
  perdaExtraDrone: 0,
  fonteClima: 'Apontamento das Uniports, mai/2024–dez/2025 (sem 2026): operações 940 (vento) e 904 (chuva).',
};

export function paramProgramacao(ds: Dataset): ParamProgramacao {
  const p = (ds.metas as { programacao?: Partial<ParamProgramacao> }).programacao ?? {};
  const d = PARAM_PROGRAMACAO_PADRAO;
  const arr = (v: unknown, padrao: number[]) => (Array.isArray(v) && v.length === 12 && v.every((x) => typeof x === 'number' && x >= 0) ? v as number[] : padrao);
  const num = (v: unknown, padrao: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : padrao);
  return {
    drones: num(p.drones, ds.metas.dronesFrota || d.drones), horasDia: num(p.horasDia, d.horasDia), haHoraEfetiva: num(p.haHoraEfetiva, d.haHoraEfetiva),
    aproveitamento: Math.min(1, num(p.aproveitamento, d.aproveitamento)), ventoH: arr(p.ventoH, d.ventoH), chuvaH: arr(p.chuvaH, d.chuvaH),
    perdaExtraDrone: Math.min(0.9, num(p.perdaExtraDrone, d.perdaExtraDrone)), fonteClima: typeof p.fonteClima === 'string' ? p.fonteClima : d.fonteClima,
  };
}

export function validarParamProgramacao(p: ParamProgramacao): string | null {
  if (!(p.drones >= 1 && p.drones <= 50)) return 'Drones: de 1 a 50.';
  if (!(p.horasDia > 0 && p.horasDia <= 24)) return 'Horas por dia: de 1 a 24.';
  if (!(p.haHoraEfetiva > 0 && p.haHoraEfetiva <= 200)) return 'ha por hora efetiva: maior que zero.';
  if (!(p.aproveitamento > 0 && p.aproveitamento <= 1)) return 'Aproveitamento: entre 1% e 100%.';
  if (!(p.perdaExtraDrone >= 0 && p.perdaExtraDrone < 0.9)) return 'Perda extra do drone: de 0% a 89%.';
  for (const [i, h] of [...p.ventoH, ...p.chuvaH].entries()) if (!(h >= 0 && h <= 744)) return `Horas paradas inválidas (posição ${i + 1}).`;
  return null;
}

export const haDiaRealista = (p: ParamProgramacao) => round(p.drones * p.horasDia * p.haHoraEfetiva * p.aproveitamento, 1);

export type FaseMes = 'passado' | 'atual' | 'futuro';
export interface MesProg {
  chave: string; rotulo: string; de: string; ate: string; fase: FaseMes;
  diasNoPeriodo: number; diasPassados: number; diasFuturos: number;
  perdidosVento: number; perdidosChuva: number; perdidosExtra: number; diasAptos: number;
  capacidade: number; capacidadeReal: number | null; metaNecessaria: number; metaMes: number;
  /** dias já corridos (desde o início real) − perda média de clima, e o que dava para aplicar neles no ha/dia realista */
  diasAptosPassados: number; capacidadePassada: number;
  programado: number; aplicado: number; diasComAplicacao: number; diasParadosClima: number;
  diferenca: number | null;
}
export interface PlanoProg {
  safra: ResumoSafra; param: ParamProgramacao; haDia: number; hoje: string; amanha: string;
  meses: MesProg[]; diasAptosFuturos: number; saldoOS: number; faltaProgramar: number; osAbertas: number; capacidadeFutura: number; falta: number;
  cargaPct: number | null; necessarioDiaApto: number | null;
  ritmo: { de: string; ate: string; haDiaCorrido: number | null; haDiaAplicacao: number | null; diasNecessarios: number | null; dataPrevista: string | null; cumpre: boolean | null };
  diag: Diagnostico;
  /** cenário "pelo real": ha por dia com aplicação e perda por clima medidos na safra */
  real: { haDia: number | null; perdaClima: number | null; capacidade: number | null; cargaPct: number | null };
  /** quantos dias aptos as OS já liberadas garantem */
  cobertura: { diasAptos: number | null; ate: string | null; alvoDias: number; necessarioAlvo: number; liberarHa: number; liberarAte: string | null };
  semanas: SemanaProg[];
}
export interface SemanaProg { de: string; ate: string; dias: number; diasAptos: number; meta: number; liberado: number; faltaLiberar: number }
export interface Diagnostico {
  de: string; ate: string; corridos: number; comAplicacao: number; dias2Turnos: number; dias1Turno: number;
  haDia2Turnos: number | null; haDia1Turno: number | null; melhorDia: { data: string; area: number } | null;
  paradosClima: number; paradosProgramacao: number; paradosOutros: number; semRegistro: number;
  porMotivo: { motivo: MotivoParada; dias: number }[]; perdaClimaRealPct: number | null; area: number;
}

const NOMES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const ultimoDia = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();
const iso = (a: number, m: number, d: number) => `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const nDias = (de: string, ate: string) => (de > ate ? 0 : Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000) + 1);
const maxS = (a: string, b: string) => (a > b ? a : b), minS = (a: string, b: string) => (a < b ? a : b);

export function planoProgramacao(ds: Dataset, hoje: string): PlanoProg {
  const sf = resumoSafra(ds, hoje);
  const s = sf.safra;
  const p = paramProgramacao(ds);
  const haDia = haDiaRealista(p);
  const amanha = addDias(hoje, 1);
  const inicioReal = sf.de;   // início efetivo (1ª campanha da safra)
  const meses: MesProg[] = [];
  let [a, m] = [Number(s.inicio.slice(0, 4)), Number(s.inicio.slice(5, 7))];
  const [af, mf] = [Number(s.fim.slice(0, 4)), Number(s.fim.slice(5, 7))];
  const osAtivas = ds.ordens.filter((o) => o.status !== 'cancelada');
  while (a < af || (a === af && m <= mf)) {
    const de = maxS(iso(a, m, 1), s.inicio), ate = minS(iso(a, m, ultimoDia(a, m)), s.fim);
    const dm = ultimoDia(a, m);
    const pasDe = maxS(de, inicioReal), pasAte = minS(ate, hoje);
    const futDe = maxS(de, amanha);
    const diasPassados = nDias(pasDe, pasAte), diasFuturos = nDias(futDe, ate);
    const r = diasPassados ? resumoDias(ds, pasDe, pasAte, null) : null;
    const pv = round(p.ventoH[m - 1] / 24 * diasFuturos / dm, 2), pc = round(p.chuvaH[m - 1] / 24 * diasFuturos / dm, 2), pe = round(diasFuturos * p.perdaExtraDrone, 2);
    const diasAptos = Math.max(0, round(diasFuturos - pv - pc - pe, 2));
    const perdaDia = (p.ventoH[m - 1] + p.chuvaH[m - 1]) / 24 / dm + p.perdaExtraDrone;
    const diasAptosPassados = Math.max(0, round(diasPassados * (1 - perdaDia), 2));
    const programado = round(osAtivas.filter((o) => o.emissao >= de && o.emissao <= ate).reduce((t, o) => t + o.itens.reduce((x, i) => x + i.areaPlanejadaHa, 0), 0), 2);
    meses.push({
      chave: `${a}-${String(m).padStart(2, '0')}`, rotulo: `${NOMES[m - 1]}/${String(a).slice(2)}`, de, ate,
      fase: ate <= hoje ? 'passado' : de > hoje ? 'futuro' : 'atual',
      diasNoPeriodo: nDias(de, ate), diasPassados, diasFuturos, perdidosVento: pv, perdidosChuva: pc, perdidosExtra: pe, diasAptos,
      capacidade: round(diasAptos * haDia, 1), capacidadeReal: null, diasAptosPassados, capacidadePassada: round(diasAptosPassados * haDia, 1), metaNecessaria: 0, metaMes: 0, programado,
      aplicado: round(r?.area ?? 0, 2), diasComAplicacao: r?.comAplicacao ?? 0, diasParadosClima: r?.paradosClima ?? 0, diferenca: null,
    });
    m++; if (m > 12) { m = 1; a++; }
  }
  const capF = meses.reduce((t, x) => t + x.capacidade, 0);
  const falta = sf.falta;
  for (const x of meses) {
    x.metaNecessaria = capF > 0 ? round(falta * x.capacidade / capF, 1) : 0;
    x.metaMes = round(x.aplicado + x.metaNecessaria, 1);
    x.diferenca = x.fase === 'atual' ? round(x.programado - x.metaMes, 1) : null;
  }
  // OS já liberadas e ainda não aplicadas (saldo programado à frente)
  const aplPorOS = new Map<string, number>();
  for (const o of [...ds.operacoes, ...(ds.lancamentos ?? [])]) if (o.osId) aplPorOS.set(o.osId, (aplPorOS.get(o.osId) ?? 0) + areaOperacao(o));
  let saldo = 0, abertas = 0;
  for (const o of osAtivas) {
    if (o.status === 'concluida' || o.concluidaManual) continue;
    const prog = o.itens.reduce((x, i) => x + i.areaPlanejadaHa - (i.naoAplicadoHa ?? 0), 0);
    const sd = Math.max(0, prog - (aplPorOS.get(o.id) ?? 0));
    if (sd > 0.005) { saldo += sd; abertas++; }
  }
  const diasAptosF = round(meses.reduce((t, x) => t + x.diasAptos, 0), 1);
  // ritmo atual: últimos 30 dias da safra
  const rDe = maxS(addDias(hoje, -29), inicioReal);
  const rr = rDe <= hoje ? resumoDias(ds, rDe, hoje, null) : null;
  const ritmoCorrido = rr?.haDiaCorrido ?? null;
  const diasNec = ritmoCorrido && ritmoCorrido > 0 ? Math.ceil(falta / ritmoCorrido) : null;
  const dataPrev = diasNec === null ? null : addDias(hoje, diasNec);
  // cenário pelo real
  const dg = diagnostico(ds, inicioReal, minS(hoje, s.fim));
  const haReal = dg.comAplicacao >= 3 ? round(dg.area / dg.comAplicacao, 1) : null;
  const perdaReal = dg.perdaClimaRealPct === null ? null : Math.min(0.9, dg.perdaClimaRealPct / 100);
  let capReal: number | null = null;
  if (haReal !== null && perdaReal !== null) {
    capReal = 0;
    for (const x of meses) { x.capacidadeReal = round(x.diasFuturos * (1 - perdaReal) * haReal, 1); capReal += x.capacidadeReal; }
    capReal = round(capReal, 1);
  }
  // fração apta de cada dia futuro e meta por dia (meta necessária distribuída pelos dias aptos)
  const necApto = safeDiv(falta, diasAptosF) ?? 0;
  const fracApta = (d: string) => {
    const a = Number(d.slice(0, 4)), mm = Number(d.slice(5, 7)), dmes = ultimoDia(a, mm);
    return Math.max(0, 1 - (p.ventoH[mm - 1] + p.chuvaH[mm - 1]) / 24 / dmes - p.perdaExtraDrone);
  };
  // cobertura: até quando as OS liberadas dão trabalho
  let acum = 0, ateCob: string | null = null;
  if (necApto > 0) {
    for (let d = amanha, i = 0; d <= s.fim && i < 400; d = addDias(d, 1), i++) {
      acum += fracApta(d) * necApto;
      if (acum >= saldo) { ateCob = d; break; }
    }
  }
  const ALVO = 14;
  let need = 0;
  for (let i = 0; i < ALVO; i++) { const d = addDias(amanha, i); if (d <= s.fim) need += fracApta(d) * necApto; }
  const semanas: SemanaProg[] = [];
  let resto = saldo;
  for (let w = 0; w < 2; w++) {
    const de = addDias(amanha, w * 7), ate = minS(addDias(de, 6), s.fim);
    if (de > s.fim) break;
    let apt = 0; for (let d = de; d <= ate; d = addDias(d, 1)) apt += fracApta(d);
    const meta = round(apt * necApto, 1), lib = round(Math.min(resto, meta), 1);
    resto = Math.max(0, resto - meta);
    semanas.push({ de, ate, dias: nDias(de, ate), diasAptos: round(apt, 1), meta, liberado: lib, faltaLiberar: round(meta - lib, 1) });
  }
  return {
    real: { haDia: haReal, perdaClima: perdaReal, capacidade: capReal, cargaPct: capReal ? safeDiv(falta * 100, capReal) : null },
    cobertura: { diasAptos: necApto > 0 ? round(saldo / necApto, 1) : null, ate: ateCob, alvoDias: ALVO, necessarioAlvo: round(need, 1), liberarHa: round(Math.max(0, need - saldo), 1), liberarAte: saldo < need ? (ateCob ?? amanha) : null },
    semanas,
    safra: sf, param: p, haDia, hoje, amanha, meses, diasAptosFuturos: diasAptosF, saldoOS: round(saldo, 1), faltaProgramar: round(Math.max(0, falta - saldo), 1), osAbertas: abertas, capacidadeFutura: round(capF, 1), falta,
    cargaPct: safeDiv(falta * 100, capF), necessarioDiaApto: safeDiv(falta, diasAptosF),
    ritmo: { de: rDe, ate: hoje, haDiaCorrido: ritmoCorrido, haDiaAplicacao: rr?.haDiaEfetivo ?? null, diasNecessarios: diasNec, dataPrevista: dataPrev, cumpre: dataPrev === null ? null : dataPrev <= s.fim },
    diag: dg,
  };
}

export function diagnostico(ds: Dataset, de: string, ate: string): Diagnostico {
  const r = resumoDias(ds, de, ate, null);
  const turnos = new Map<string, Set<string>>();
  for (const o of ds.operacoes) if (o.data >= de && o.data <= ate && areaOperacao(o) > 0) {
    const s = turnos.get(o.data) ?? new Set<string>(); s.add(o.turnoId); turnos.set(o.data, s);
  }
  const ap = r.dias.filter((d) => d.tipo === 'aplicacao');
  const d2 = ap.filter((d) => (turnos.get(d.data)?.size ?? 0) >= 2), d1 = ap.filter((d) => (turnos.get(d.data)?.size ?? 0) < 2);
  const media = (l: typeof ap) => (l.length ? round(l.reduce((t, d) => t + d.area, 0) / l.length, 1) : null);
  const melhor = ap.reduce<typeof ap[number] | null>((b, d) => (!b || d.area > b.area ? d : b), null);
  const prog = r.porMotivo['Aguardando programação'] ?? 0;
  return {
    de, ate, corridos: r.corridos, comAplicacao: r.comAplicacao, dias2Turnos: d2.length, dias1Turno: d1.length,
    haDia2Turnos: media(d2), haDia1Turno: media(d1), melhorDia: melhor ? { data: melhor.data, area: round(melhor.area, 1) } : null,
    paradosClima: r.paradosClima, paradosProgramacao: prog, paradosOutros: r.parados - r.paradosClima - prog, semRegistro: r.semRegistro,
    porMotivo: (Object.entries(r.porMotivo) as [MotivoParada, number][]).map(([motivo, dias]) => ({ motivo, dias })).sort((x, y) => y.dias - x.dias),
    perdaClimaRealPct: safeDiv(r.paradosClima * 100, r.corridos - prog), area: r.area,
  };
}

export const ehClimatico = (m: MotivoParada) => MOTIVOS_CLIMATICOS.includes(m);

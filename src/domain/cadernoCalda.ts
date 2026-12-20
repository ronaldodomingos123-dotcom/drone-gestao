/**
 * Caderno de calda: registro de cada calda preparada no turno (hectares, OS, horário, temperatura, umidade, vento)
 * e, no fim do turno, o texto do relatório de calda (WhatsApp), o informativo por OS e a tabela para o Excel.
 * Fica salvo no próprio dataset (chave `cadernoCalda`), então sincroniza com a nuvem do app como o resto.
 */
export interface CaldaReg { id: string; ha: string; os: string; rec: string; hora: string; t: string; ur: string; v: string; real: string }
export interface OSCaderno { id: string; os: string; faz: string; zona: string; area: string; vol: string; ins: string }
export interface TurnoCalda {
  id: string; dia: string; per: 'Noturno' | 'Diurno'; lider: string; taxa: string; titulo: string;
  sobraHa: string; sobraDe: string; sobraRec: string; sobraL: string; obs: string;
  caldas: CaldaReg[]; os: OSCaderno[]; atualizado: string;
}

/** Número digitado (aceita vírgula); NaN se vazio/inválido. */
export const num = (x: unknown): number => { const v = parseFloat(String(x ?? '').replace(',', '.')); return Number.isFinite(v) ? v : NaN; };
const f = (x: number, d = 2) => (Number.isFinite(x) ? x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
const fHa = (x: number) => f(x, x % 1 ? 2 : 0);

/** Delta T = temperatura − temperatura de bulbo úmido (Stull, 2011), em °C. */
export function deltaT(T: number, UR: number): number {
  if (!Number.isFinite(T) || !Number.isFinite(UR)) return NaN;
  const tw = T * Math.atan(0.151977 * Math.sqrt(UR + 8.313659)) + Math.atan(T + UR) - Math.atan(UR - 1.676331)
    + 0.00391838 * UR ** 1.5 * Math.atan(0.023101 * UR) - 4.686035;
  return T - tw;
}
/** Faixa do Delta T para pulverização (2 a 8 = bom). */
export function classeDeltaT(x: number): { cor: string; txt: string; nivel: 'nd' | 'baixo' | 'bom' | 'limite' | 'parar' } {
  if (!Number.isFinite(x)) return { cor: '#8a94a3', txt: '—', nivel: 'nd' };
  if (x < 2) return { cor: '#c98a00', txt: 'baixo: risco de deriva fina', nivel: 'baixo' };
  if (x <= 8) return { cor: '#1d8a4e', txt: 'bom', nivel: 'bom' };
  if (x <= 10) return { cor: '#c98a00', txt: 'limite', nivel: 'limite' };
  return { cor: '#e2552d', txt: 'parar', nivel: 'parar' };
}

export function novoTurno(id: string, dia: string, anterior?: TurnoCalda): TurnoCalda {
  const taxa = anterior?.taxa || '15';
  const sobra = anterior && num(anterior.sobraL) > 0 ? (num(anterior.sobraL) / (num(taxa) || 15)).toFixed(2) : '';
  return { id, dia, per: anterior?.per ?? 'Noturno', lider: anterior?.lider ?? '', taxa, titulo: anterior?.titulo || 'RELATÓRIO DE CALDA',
    sobraHa: sobra, sobraDe: sobra ? anterior?.lider ?? '' : '', sobraRec: '', sobraL: '', obs: '', caldas: [], os: [], atualizado: new Date().toISOString() };
}

/** Meta acumulada (sobra + caldas) até a calda i (inclusive); sem i = total do turno. */
export function metaAcumulada(t: TurnoCalda, i = t.caldas.length - 1): number {
  let m = num(t.sobraHa) || 0;
  t.caldas.slice(0, i + 1).forEach((c) => { m += num(c.ha) || 0; });
  return m;
}
/** Último "real acumulado (DJI)" informado. */
export function realInformado(t: TurnoCalda): number {
  const r = t.caldas.map((c) => num(c.real)).filter(Number.isFinite);
  return r.length ? r[r.length - 1] : NaN;
}

/** Hectares de calda (insumos) por OS: calda com várias OS ("4325/4326") é dividida igualmente entre elas. */
export function insumosPorOS(t: TurnoCalda): Record<string, number> {
  const m: Record<string, number> = {};
  t.caldas.forEach((c) => {
    const l = String(c.os || '').split(/[/,;+ ]+/).filter(Boolean);
    l.forEach((o) => { m[o] = (m[o] || 0) + (num(c.ha) || 0) / l.length; });
  });
  return m;
}
export function linhaOS(t: TurnoCalda, o: OSCaderno, m = insumosPorOS(t)) {
  const ins = o.ins !== '' && Number.isFinite(num(o.ins)) ? num(o.ins) : (m[o.os] || 0);
  const area = num(o.area), vol = num(o.vol);
  return { ins, area, vol, taxa: vol / area, erro: ((ins - area) / area) * 100 };
}

const dataCurta = (iso: string) => { const [y, m, d] = (iso || '').split('-'); return d ? `${d}/${m}/${y.slice(2)}` : '__/__/__'; };

/** Texto do relatório de calda para o WhatsApp (mesmo formato do caderno de papel). */
export function textoWhatsApp(t: TurnoCalda): string {
  const tx = num(t.taxa) || 15;
  let meta = 0;
  const L = [`*${(t.titulo || 'RELATÓRIO DE CALDA').toUpperCase()} ${dataCurta(t.dia)} – ${(t.lider || '').toUpperCase()}*`, ''];
  if (num(t.sobraHa)) {
    meta = num(t.sobraHa);
    L.push(`Calda pra ${fHa(meta)}ha (sobra${t.sobraDe ? ' do ' + t.sobraDe : ''}${t.sobraRec ? ' – ' + t.sobraRec : ''})`, `Meta ${fHa(meta)}ha`, '');
  }
  t.caldas.forEach((c) => {
    meta += num(c.ha) || 0;
    const x = deltaT(num(c.t), num(c.ur));
    L.push(`Calda pra ${c.ha || '__'}ha${c.rec || c.os ? ` (${[c.rec, c.os && 'OS ' + c.os].filter(Boolean).join(' – ')})` : ''}`, `Meta ${fHa(meta)}`,
      `Real: ${c.real ? String(c.real).replace(',', '.') : ''}`, `Temperatura ${c.t || '__'}°`, `Umidade: ${c.ur || '__'}%`, `Vento ${c.v || '__'}km/h`,
      `Delta T: ${Number.isFinite(x) ? f(x, 1) : '__'}`, `Horário: ${c.hora || '__:__'}`, '');
  });
  if (num(t.sobraL)) L.push(`Sobra na bomba: ${t.sobraL} L (${f(num(t.sobraL) / tx)}ha)`);
  if (t.obs) L.push('Obs: ' + t.obs);
  return L.join('\n').trim();
}

/** Informativo do turno: pulverização por OS + condições por calda. */
export function informativo(t: TurnoCalda): string {
  const m = insumosPorOS(t);
  const I = [`Informativo de aplicação — ${dataCurta(t.dia)} · ${t.per} · ${t.lider || ''}`, '', '1. Pulverização do período'];
  t.os.forEach((o) => { const r = linhaOS(t, o, m); I.push(`OS ${o.os} · ${o.faz} (zona ${o.zona}) — área ${f(r.area)} ha · calda ${f(r.vol)} L · taxa ${f(r.taxa)} L/ha · insumos ${f(r.ins)} ha · erro ${f(r.erro)}%`); });
  I.push('', '2. Condições por calda');
  t.caldas.forEach((c, i) => I.push(`${c.hora || '--:--'} · Calda ${i + 1} · OS ${c.os || '-'} · ${c.t || '-'}°C · ${c.ur || '-'}% · ${c.v || '-'} km/h · Delta T ${f(deltaT(num(c.t), num(c.ur)), 1)}`));
  return I.join('\n');
}

/** Tabela (separada por tabulação) para colar no Excel. */
export function tabelaExcel(t: TurnoCalda): string {
  const m = insumosPorOS(t), dd = dataCurta(t.dia);
  const T: (string | number)[][] = [['Dia', 'Período', 'OS', 'Fazenda', 'Zona', 'Área aplicada', 'Vol. calda', 'Taxa', 'Insumos (ha)', 'Erro %']];
  t.os.forEach((o) => { const r = linhaOS(t, o, m); T.push([dd, t.per, o.os, o.faz, o.zona, f(r.area), f(r.vol), f(r.taxa), f(r.ins), f(r.erro)]); });
  T.push([], ['Dia', 'Horário', 'Evento', 'OS', 'Temperatura', 'Umidade', 'Vento (km/h)', 'Delta T']);
  t.caldas.forEach((c, i) => T.push([dd, c.hora, 'Calda ' + (i + 1), c.os, c.t, c.ur, c.v, f(deltaT(num(c.t), num(c.ur)), 1)]));
  return T.map((r) => r.join('\t')).join('\n');
}

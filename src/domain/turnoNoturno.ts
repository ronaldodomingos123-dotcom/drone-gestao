/**
 * Turno que passa da meia-noite (ex.: 18:40 → 05:00): no fechamento do dia todos os voos ficam no dia da ficha
 * (dia em que o turno começou), mas os voos da madrugada aconteceram no dia seguinte. Regra única:
 *  1) voo gravado com `diaSeguinte` (fechamentos a partir da v1.16.3);
 *  2) voos já gravados: no mesmo fechamento (mesma data, ficha e hora de gravação), se algum voo atravessa a
 *     meia-noite, os que começam antes do horário de início dele são da madrugada — vale qualquer que seja o turno;
 *  3) sem voo que atravesse: turno cadastrado que passa da meia-noite e voo que começa antes do início do turno.
 */
import { addDias, hhmmParaMin } from './calc';
import type { Dataset, Operacao } from './types';

type OpHora = Pick<Operacao, 'horaInicio'> & Partial<Pick<Operacao, 'horaFim' | 'turnoId' | 'fechamentoDia' | 'data' | 'criadoEm' | 'diaSeguinte'>>;
type DsNoturno = Pick<Dataset, 'turnos'> & Partial<Pick<Dataset, 'operacoes'>>;

const cache = new WeakMap<object, Map<string, string>>();
const chave = (o: OpHora) => `${o.data}|${o.fechamentoDia}|${o.criadoEm}`;
/** Por fechamento: o menor horário de início entre os voos que atravessam a meia-noite. */
function viradas(ops: readonly Operacao[]): Map<string, string> {
  let m = cache.get(ops);
  if (!m) {
    m = new Map();
    for (const o of ops) {
      if (!o.fechamentoDia || !o.horaFim || !(o.horaFim < o.horaInicio)) continue;
      const k = chave(o), atual = m.get(k);
      if (!atual || o.horaInicio < atual) m.set(k, o.horaInicio);
    }
    cache.set(ops, m);
  }
  return m;
}

/** O voo é da madrugada de um turno que passou da meia-noite (aconteceu no dia seguinte ao da ficha). */
export function ehMadrugadaDoTurno(ds: DsNoturno, op: OpHora): boolean {
  if (op.diaSeguinte) return true;
  if (!op.fechamentoDia) return false;
  if (ds.operacoes) {
    const v = viradas(ds.operacoes).get(chave(op));
    if (v) return op.horaInicio < v;
  }
  const tn = ds.turnos.find((t) => t.id === op.turnoId);
  return !!tn && tn.horaFim < tn.horaInicio && op.horaInicio < tn.horaInicio && op.horaInicio <= tn.horaFim;
}

/** Minuto de início contado a partir da 0h do dia da operação (voo da madrugada: + 1440). */
export function inicioNoDiaMin(ds: DsNoturno, op: OpHora): number {
  return (hhmmParaMin(op.horaInicio) ?? 0) + (ehMadrugadaDoTurno(ds, op) ? 1440 : 0);
}

/** Data em que o voo realmente começou (voo da madrugada: dia seguinte ao da ficha). */
export function dataInicioReal(ds: DsNoturno, op: OpHora & { data: string }): string {
  return ehMadrugadaDoTurno(ds, op) ? addDias(op.data, 1) : op.data;
}

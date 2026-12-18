/**
 * Turno noturno (ex.: 15:50–05:00): no fechamento do dia todos os voos ficam no dia da ficha (dia em que o turno
 * começou), mas o voo da madrugada aconteceu no dia seguinte. Esta regra única diz quando somar 24 h ao horário.
 */
import { addDias, hhmmParaMin } from './calc';
import type { Dataset, Operacao } from './types';

type OpHora = Pick<Operacao, 'horaInicio'> & { turnoId?: string; fechamentoDia?: string; data?: string };

/** O voo é da madrugada de um turno que passa da meia-noite (começa antes do início do turno e até o fim dele). */
export function ehMadrugadaDoTurno(ds: Pick<Dataset, 'turnos'>, op: OpHora): boolean {
  if (!op.fechamentoDia) return false;
  const tn = ds.turnos.find((t) => t.id === op.turnoId);
  return !!tn && tn.horaFim < tn.horaInicio && op.horaInicio < tn.horaInicio && op.horaInicio <= tn.horaFim;
}

/** Minuto de início contado a partir da 0h do dia da operação (voo da madrugada do turno noturno: + 1440). */
export function inicioNoDiaMin(ds: Pick<Dataset, 'turnos'>, op: OpHora): number {
  return (hhmmParaMin(op.horaInicio) ?? 0) + (ehMadrugadaDoTurno(ds, op) ? 1440 : 0);
}

/** Data em que o voo realmente começou (voo da madrugada do turno noturno: dia seguinte ao da ficha). */
export function dataInicioReal(ds: Pick<Dataset, 'turnos'>, op: OpHora & { data: string }): string {
  return ehMadrugadaDoTurno(ds, op) ? addDias(op.data, 1) : op.data;
}

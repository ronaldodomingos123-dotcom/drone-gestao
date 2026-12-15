/**
 * Corrigir a dose de um produto numa campanha: troca a dose na calda da campanha, na calda de cada OS da
 * campanha e na calda de cada aplicação já lançada (o Fechamento copia a calda para a operação).
 * Só troca onde a dose atual é a informada (ex.: 0,020 → 0,030), para não mexer em doses diferentes de propósito.
 */
import { registrar } from './base';
import type { Calda, Dataset } from './types';

const igual = (a: number | null | undefined, b: number) => a !== null && a !== undefined && Math.abs(a - b) < 1e-9;

/** Doses atuais de um produto na campanha (planejada e real), com onde aparecem. */
export function dosesNaCampanha(ds: Dataset, campanhaId: string, produtoId: string) {
  const m = new Map<string, { dose: number; unidade: string; campanha: number; os: number; operacoes: number }>();
  const anota = (c: Calda | undefined, onde: 'campanha' | 'os' | 'operacoes') => {
    for (const p of c?.produtos ?? []) {
      if (p.produtoId !== produtoId) continue;
      for (const d of [p.dosePlanejada, p.doseReal]) {
        if (d === null || d === undefined) continue;
        const k = `${d}|${p.unidade}`;
        const x = m.get(k) ?? m.set(k, { dose: d, unidade: p.unidade, campanha: 0, os: 0, operacoes: 0 }).get(k)!;
        x[onde]++;
        if (p.doseReal === p.dosePlanejada) break; // mesma dose nos dois campos conta uma vez
      }
    }
  };
  anota(ds.campanhas.find((c) => c.id === campanhaId)?.calda, 'campanha');
  for (const o of ds.ordens) if (o.campanhaId === campanhaId) anota(o.calda, 'os');
  for (const op of ds.operacoes) if (op.campanhaId === campanhaId) anota(op.calda, 'operacoes');
  return [...m.values()].sort((a, b) => b.operacoes + b.os - (a.operacoes + a.os));
}

/** Troca a dose (planejada e, se igual, a real). Retorna quantas caldas mudaram em cada lugar. */
export function corrigirDose(ds: Dataset, p: { campanhaId: string; produtoId: string; doseAtual: number; doseNova: number; motivo: string; simular?: boolean }) {
  const r = { campanha: 0, os: 0, operacoes: 0, erro: null as string | null };
  if (!(p.doseNova > 0)) { r.erro = 'Informe a dose nova (maior que zero).'; return r; }
  if (igual(p.doseNova, p.doseAtual)) { r.erro = 'A dose nova é igual à atual.'; return r; }
  if (!p.simular && !p.motivo.trim()) { r.erro = 'Informe o motivo da correção (fica no Histórico).'; return r; }
  const troca = (c: Calda | undefined): boolean => {
    let mudou = false;
    for (const x of c?.produtos ?? []) {
      if (x.produtoId !== p.produtoId) continue;
      if (igual(x.dosePlanejada, p.doseAtual)) { if (!p.simular) x.dosePlanejada = p.doseNova; mudou = true; }
      if (igual(x.doseReal, p.doseAtual)) { if (!p.simular) x.doseReal = p.doseNova; mudou = true; }
    }
    return mudou;
  };
  const camp = ds.campanhas.find((c) => c.id === p.campanhaId);
  if (troca(camp?.calda)) r.campanha++;
  for (const o of ds.ordens) if (o.campanhaId === p.campanhaId && troca(o.calda)) r.os++;
  for (const op of ds.operacoes) if (op.campanhaId === p.campanhaId && troca(op.calda)) r.operacoes++;
  if (!r.campanha && !r.os && !r.operacoes) { r.erro = 'Nenhuma calda desta campanha tem esse produto com essa dose.'; return r; }
  if (!p.simular) {
    const nomeP = ds.produtos.find((x) => x.id === p.produtoId)?.nome ?? p.produtoId;
    registrar(ds, { entidade: 'campanha', entidadeId: p.campanhaId, acao: 'corrigir', resumo: `Dose de ${nomeP} corrigida de ${p.doseAtual} para ${p.doseNova} (campanha ${r.campanha}, OS ${r.os}, aplicações ${r.operacoes}). Motivo: ${p.motivo.trim()}`, antes: String(p.doseAtual), depois: String(p.doseNova), motivo: p.motivo.trim() });
  }
  return r;
}

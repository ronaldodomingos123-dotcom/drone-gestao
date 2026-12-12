/** Programação: meta da safra mês a mês (capacidade × meta necessária × programado × aplicado), ritmo atual e diagnóstico. */
import { gerarRelatorio } from '../domain/relatorios';
import { haDiaRealista, paramProgramacao, planoProgramacao, validarParamProgramacao, type MesProg, type ParamProgramacao, type PlanoProg } from '../domain/programacao';
import { numeroBR } from '../domain/importacao';
import { ehGestor } from '../data/nuvem';
import { alterar, estado, redesenhar } from '../state';
import { abrirFormulario } from '../ui/form';
import { aviso, cabecalhoPagina } from '../ui/components';
import { esc, fmtData, fmtNum, hojeISO, toast } from '../ui/dom';
import { icone } from '../ui/icons';
import { CORES, legenda, linhas } from '../ui/charts';
import { botoesExportar, exportarRelatorio, responsavelAtual } from './relatorios';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const ha = (v: number | null | undefined, c = 0) => (v === null || v === undefined ? '—' : `${fmtNum(v, c)} ha`);
const n1 = (v: number) => fmtNum(v, 1);
const agoraLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString();

export function renderProgramacao(raiz: HTMLElement) {
  const hoje = hojeISO();
  const pl = planoProgramacao(estado.ds, hoje);
  const s = pl.safra.safra;
  const acoes = `${ehGestor() ? `<button type="button" class="btn btn-sec" data-prog-param>${icone('config', 15)} Premissas</button>` : ''}<a class="btn btn-sec" href="#/planejamento">${icone('meta', 15)} Meta e prazo da safra</a>`;
  raiz.innerHTML = `${cabecalhoPagina('Programação', `${s.nome} · meta ${fmtNum(s.metaHa, 0)} ha até ${fmtData(s.fim)} · quanto cabe em cada mês, quanto é preciso programar e o que foi feito`, acoes)}
    ${faixaRitmo(pl)}
    ${cartoes(pl)}
    <section class="cartao">
      <header class="cartao-cab"><div><h2>Mês a mês</h2><p>Dias aptos × ${esc(fmtNum(pl.haDia, 0))} ha/dia realista = o que cabe no mês. Programado e aplicado entram sozinhos (OS que saíram e lançamentos).</p></div>${botoesExportar()}</header>
      <div class="prog-tab-wrap">${tabela(pl)}</div>
    </section>
    <section class="cartao">
      <header class="cartao-cab"><div><h2>Acumulado da safra</h2><p>Aplicado e programado reais × caminho necessário para fechar a meta no prazo</p></div>${legenda([{ nome: 'Aplicado', cor: CORES.realizado }, { nome: 'Programado (OS que saíram)', cor: CORES.categoricas[3] }, { nome: 'Caminho necessário', cor: CORES.planejado, tracejada: true }, { nome: 'Meta da safra', cor: '#c0261b', pontilhada: true }])}</header>
      <div class="grafico" id="g-prog-acum"></div>
    </section>
    ${diagnostico(pl)}
    ${premissas(pl)}`;
  desenharGrafico(raiz.querySelector('#g-prog-acum') as HTMLElement, pl);
  const wrap = raiz.querySelector('.prog-tab-wrap') as HTMLElement | null, atual = raiz.querySelector('.prog-tab thead th.fase-atual') as HTMLElement | null;
  if (wrap && atual && wrap.scrollWidth > wrap.clientWidth) { const col1 = (raiz.querySelector('.prog-tab thead th') as HTMLElement).offsetWidth; wrap.scrollLeft = Math.max(0, atual.offsetLeft - col1 - 8); }
  if (raiz.dataset.progLigado) return;
  raiz.dataset.progLigado = '1';
  raiz.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-prog-param]')) { editarPremissas(); return; }
    const b = t.closest('[data-exp]') as HTMLButtonElement | null;
    if (b) void exportarRelatorio(gerarRelatorio(estado.ds, 'programacao', estado.filtros, responsavelAtual(), agoraLocal(), {}, estado.idx), b.dataset.exp as 'csv' | 'xlsx' | 'pdf', b);
  });
}

function faixaRitmo(pl: PlanoProg) {
  const r = pl.ritmo, s = pl.safra.safra;
  if (pl.falta <= 0.005) return aviso('info', '<b>Meta da safra cumprida.</b>');
  if (r.haDiaCorrido === null || r.haDiaCorrido <= 0) return aviso('atencao', `<b>Sem aplicação nos últimos 30 dias</b> — não dá para projetar o término pelo ritmo atual. Para fechar a meta: <b>${esc(ha(pl.safra.necessarioDia, 0))} por dia corrido</b>.`);
  const txt = `No ritmo atual (<b>${esc(ha(r.haDiaCorrido, 0))} por dia corrido</b>, média de ${esc(fmtData(r.de))} a ${esc(fmtData(r.ate))}) faltam <b>${r.diasNecessarios} dias</b>: término em <b>${esc(fmtData(r.dataPrevista))}</b>`;
  return r.cumpre ? aviso('info', `${txt} — <b>dentro do prazo</b> (${esc(fmtData(s.fim))}).`)
    : aviso('critico', `${txt} — <b>depois do prazo</b> (${esc(fmtData(s.fim))}). Para fechar no prazo: <b>${esc(ha(pl.safra.necessarioDia, 0))} por dia corrido</b> (${esc(ha(pl.necessarioDiaApto, 0))} por dia apto).`);
}

function cartoes(pl: PlanoProg) {
  const sf = pl.safra;
  const c = (rot: string, val: string, sub: string, cls = '') => `<div class="prog-kpi ${cls}"><span>${esc(rot)}</span><b>${val}</b><small>${sub}</small></div>`;
  const carga = pl.cargaPct;
  return `<div class="prog-kpis">
    ${c('Falta aplicar', esc(ha(pl.falta)), `aplicado ${esc(ha(sf.aplicado))} de ${esc(ha(sf.safra.metaHa))} (${esc(fmtNum(sf.pct ?? 0, 1))}%)`)}
    ${c('Dias até o prazo', String(sf.diasRestantes), `${esc(n1(pl.diasAptosFuturos))} dias aptos (sem vento e chuva)`)}
    ${c('Capacidade até o prazo', esc(ha(pl.capacidadeFutura)), carga === null ? '—' : `a meta usa <b>${esc(fmtNum(carga, 0))}%</b> da capacidade`, carga !== null && carga > 90 ? 'alerta' : '')}
    ${c('OS liberadas a aplicar', esc(ha(pl.saldoOS)), `${pl.osAbertas} OS em aberto · <b>falta programar ${esc(ha(pl.faltaProgramar))}</b>`, pl.saldoOS < pl.haDia * 5 && pl.falta > 0 ? 'alerta' : '')}
    ${c('Necessário por dia apto', esc(ha(pl.necessarioDiaApto, 0)), `capacidade: ${esc(fmtNum(pl.haDia, 0))} ha/dia (2 turnos)`)}
    ${c('Ritmo atual', pl.ritmo.haDiaCorrido === null ? '—' : esc(ha(pl.ritmo.haDiaCorrido, 0)), `por dia corrido (30 dias) · necessário ${esc(ha(sf.necessarioDia, 0))}`, pl.ritmo.cumpre === false ? 'alerta' : pl.ritmo.cumpre ? 'ok' : '')}
    ${c('Dias necessários no ritmo atual', pl.ritmo.diasNecessarios === null ? '—' : String(pl.ritmo.diasNecessarios), pl.ritmo.dataPrevista ? `término ${esc(fmtData(pl.ritmo.dataPrevista))} · prazo ${esc(fmtData(sf.safra.fim))}` : 'sem ritmo recente', pl.ritmo.cumpre === false ? 'alerta' : pl.ritmo.cumpre ? 'ok' : '')}
  </div>`;
}

function tabela(pl: PlanoProg) {
  const ms = pl.meses;
  const cab = ms.map((m) => `<th class="fase-${m.fase}">${esc(m.rotulo)}<small>${m.fase === 'passado' ? 'fechado' : m.fase === 'atual' ? 'em andamento' : 'a vir'}</small></th>`).join('');
  const tot = (f: (m: MesProg) => number) => ms.reduce((t, m) => t + f(m), 0);
  const lin = (rot: string, f: (m: MesProg) => string, total: string, cls = '') => `<tr class="${cls}"><th>${rot}</th>${ms.map((m) => `<td class="fase-${m.fase}">${f(m)}</td>`).join('')}<td class="tot">${total}</td></tr>`;
  const fut = (m: MesProg, v: number, c = 1) => (m.diasFuturos ? esc(fmtNum(v, c)) : '—');
  const sec = (t: string) => `<tr class="sec"><th colspan="${ms.length + 2}">${esc(t)}</th></tr>`;
  return `<table class="prog-tab"><thead><tr><th>Indicador</th>${cab}<th class="tot">Total</th></tr></thead><tbody>
    ${sec('Dias que faltam')}
    ${lin('Dias que faltam', (m) => String(m.diasFuturos || '—'), String(tot((m) => m.diasFuturos)), 'b')}
    ${lin('Dias perdidos por vento', (m) => fut(m, m.perdidosVento), esc(n1(tot((m) => m.perdidosVento))), 'cl')}
    ${lin('Dias perdidos por chuva', (m) => fut(m, m.perdidosChuva), esc(n1(tot((m) => m.perdidosChuva))), 'cl')}
    ${pl.param.perdaExtraDrone > 0 ? lin('Perda extra do drone (dias)', (m) => fut(m, m.perdidosExtra), esc(n1(tot((m) => m.perdidosExtra))), 'cl') : ''}
    ${lin('Dias aptos', (m) => fut(m, m.diasAptos), esc(n1(pl.diasAptosFuturos)), 'cl b')}
    ${sec('Meta')}
    ${lin('Meta programável — capacidade (ha)', (m) => fut(m, m.capacidade, 0), esc(fmtNum(pl.capacidadeFutura, 0)), 'ca b')}
    ${lin('Meta necessária (ha)', (m) => fut(m, m.metaNecessaria, 0), esc(fmtNum(tot((m) => m.metaNecessaria), 0)), 'ca b meta')}
    ${lin('Meta do mês (aplicado + necessário)', (m) => esc(fmtNum(m.metaMes, 0)), esc(fmtNum(tot((m) => m.metaMes), 0)), 'ca')}
    ${sec('Real (automático)')}
    ${lin('Programado — OS que saíram (ha)', (m) => (m.programado || m.fase !== 'futuro' ? esc(fmtNum(m.programado, 0)) : '—'), esc(fmtNum(tot((m) => m.programado), 0)), 're')}
    ${lin('Aplicado (ha)', (m) => (m.fase === 'futuro' ? '—' : esc(fmtNum(m.aplicado, 0))), esc(fmtNum(tot((m) => m.aplicado), 0)), 're b')}
    ${lin('Programado no mês − meta do mês (ha)', (m) => (m.diferenca === null ? '—' : `<span class="${m.diferenca < 0 ? 'neg' : 'pos'}">${m.diferenca > 0 ? '+' : ''}${esc(fmtNum(m.diferenca, 0))}</span>`), '', 're')}
    ${lin('Dias com aplicação', (m) => (m.fase === 'futuro' ? '—' : String(m.diasComAplicacao)), String(tot((m) => m.diasComAplicacao)), 're')}
    ${lin('Dias parados por clima', (m) => (m.fase === 'futuro' ? '—' : String(m.diasParadosClima)), String(tot((m) => m.diasParadosClima)), 're')}
  </tbody></table>`;
}

function desenharGrafico(host: HTMLElement, pl: PlanoProg) {
  const ms = pl.meses;
  let ap = 0, pr = 0, nec = 0;
  const aplic: (number | null)[] = [], prog: (number | null)[] = [], cam: (number | null)[] = [], meta: number[] = [];
  for (const m of ms) {
    ap += m.aplicado; pr += m.programado; nec += m.metaMes;
    aplic.push(m.fase === 'futuro' ? null : ap);
    prog.push(m.fase === 'futuro' && !m.programado ? null : pr);
    cam.push(nec); meta.push(pl.safra.safra.metaHa);
  }
  linhas(host, ms.map((m) => m.rotulo), [
    { nome: 'Aplicado', cor: CORES.realizado, valores: aplic },
    { nome: 'Programado (OS que saíram)', cor: CORES.categoricas[3], valores: prog },
    { nome: 'Caminho necessário', cor: CORES.planejado, valores: cam, tracejada: true },
    { nome: 'Meta da safra', cor: '#c0261b', valores: meta, pontilhada: true },
  ], { unidade: 'ha', rotuloX: (r, i) => (host.clientWidth < 640 && i % 2 ? null : r), titulo: (r) => `Acumulado até ${r}` });
}

function diagnostico(pl: PlanoProg) {
  const d = pl.diag;
  if (!d.corridos) return '';
  const it = (rot: string, val: string, sub = '') => `<div><span>${esc(rot)}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const mot = d.porMotivo.slice(0, 6).map((x) => `<li><span>${esc(x.motivo)}</span><b>${x.dias} dia${x.dias > 1 ? 's' : ''}</b></li>`).join('');
  return `<section class="cartao">
    <header class="cartao-cab"><div><h2>O que explica o ritmo</h2><p>Período real da safra: ${esc(fmtData(d.de))} a ${esc(fmtData(d.ate))} (${d.corridos} dias)</p></div></header>
    <div class="prog-diag">
      ${it('Dias com aplicação', String(d.comAplicacao), `${d.dias2Turnos} com 2 turnos · ${d.dias1Turno} com 1 turno`)}
      ${it('ha por dia com 2 turnos', ha(d.haDia2Turnos, 0), `capacidade usada no plano: ${esc(fmtNum(pl.haDia, 0))} ha`)}
      ${it('ha por dia com 1 turno', ha(d.haDia1Turno, 0))}
      ${it('Melhor dia', d.melhorDia ? ha(d.melhorDia.area, 0) : '—', d.melhorDia ? esc(fmtData(d.melhorDia.data)) : '')}
      ${it('Parados por clima', `${d.paradosClima} dias`, d.perdaClimaRealPct === null ? '' : `${esc(fmtNum(d.perdaClimaRealPct, 1))}% dos dias (sem os de programação)`)}
      ${it('Aguardando programação', `${d.paradosProgramacao} dias`, 'sem OS liberada')}
      ${it('Outros motivos', `${d.paradosOutros} dias`)}
      ${it('Sem registro', `${d.semRegistro} dias`)}
    </div>
    ${mot ? `<ul class="prog-motivos">${mot}</ul>` : ''}
  </section>`;
}

function premissas(pl: PlanoProg) {
  const p = pl.param;
  return `<p class="nota"><b>Premissas:</b> ha/dia realista = ${p.drones} drones × ${esc(fmtNum(p.horasDia, 0))} h × ${esc(fmtNum(p.haHoraEfetiva, 1))} ha/h × ${esc(fmtNum(p.aproveitamento * 100, 0))}% de aproveitamento (o resto é abastecimento, mudança de área etc.) = <b>${esc(fmtNum(pl.haDia, 0))} ha</b>.
    Dias perdidos por clima = horas paradas por vento + chuva por equipamento no mês ÷ 24, proporcional aos dias que faltam${p.perdaExtraDrone > 0 ? ` + ${esc(fmtNum(p.perdaExtraDrone * 100, 1))}% de perda extra do drone` : ''}. ${esc(p.fonteClima ?? '')}
    Meta necessária = o que falta distribuído pela capacidade dos meses que faltam. Programado = área das OS (não canceladas) pela data em que saíram.</p>`;
}

function editarPremissas() {
  const p = paramProgramacao(estado.ds);
  const campos = [
    { k: 'drones', rot: 'Drones', obrig: true, tipo: 'numero' as const },
    { k: 'horasDia', rot: 'Horas por dia (2 turnos)', obrig: true, tipo: 'numero' as const, unidade: 'h' },
    { k: 'haHoraEfetiva', rot: 'ha por hora efetiva de cada drone', obrig: true, tipo: 'numero' as const, unidade: 'ha/h', dica: 'Registros 19/10–23/11/2026: 15,0' },
    { k: 'aproveitamento', rot: 'Aproveitamento', obrig: true, tipo: 'numero' as const, unidade: '%', dica: 'O resto é abastecimento, mudança de área etc.' },
    { k: 'perdaExtraDrone', rot: 'Perda extra do drone', obrig: true, tipo: 'numero' as const, unidade: '% dos dias', dica: '0 = só o clima histórico. Out–nov/2026: drone 36,8% × Uniports 8,9% → 27,9' },
    ...MESES.map((m, i) => ({ k: `v${i}`, rot: `Vento ${m} (h)`, tipo: 'numero' as const })),
    ...MESES.map((m, i) => ({ k: `c${i}`, rot: `Chuva ${m} (h)`, tipo: 'numero' as const })),
  ];
  const valores: Record<string, string | number> = { drones: p.drones, horasDia: p.horasDia, haHoraEfetiva: p.haHoraEfetiva, aproveitamento: Math.round(p.aproveitamento * 1000) / 10, perdaExtraDrone: Math.round(p.perdaExtraDrone * 1000) / 10 };
  p.ventoH.forEach((h, i) => { valores[`v${i}`] = h; }); p.chuvaH.forEach((h, i) => { valores[`c${i}`] = h; });
  abrirFormulario({
    titulo: 'Premissas da programação', largura: 'lg', campos, valores,
    extraHTML: `<p class="nota">Horas paradas por equipamento em cada mês (histórico). Hoje: ${esc(p.fonteClima ?? '')} ha/dia realista atual: <b>${esc(fmtNum(haDiaRealista(p), 0))} ha</b>.</p>`,
    aoSalvar: (v) => {
      const nb = (k: string) => numeroBR(String(v[k] ?? '')) ?? NaN;
      const novo: ParamProgramacao = {
        drones: nb('drones'), horasDia: nb('horasDia'), haHoraEfetiva: nb('haHoraEfetiva'), aproveitamento: nb('aproveitamento') / 100, perdaExtraDrone: nb('perdaExtraDrone') / 100,
        ventoH: MESES.map((_, i) => nb(`v${i}`)), chuvaH: MESES.map((_, i) => nb(`c${i}`)), fonteClima: p.fonteClima,
      };
      const e = validarParamProgramacao(novo);
      if (e) return e;
      const erro = alterar((d) => { d.metas = { ...d.metas, programacao: novo } as typeof d.metas; });
      if (erro) return erro;
      toast('Premissas da programação gravadas.', 'ok'); redesenhar(); return null;
    },
  });
}

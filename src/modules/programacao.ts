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
import { CORES, barrasAgrupadas, legenda, linhas } from '../ui/charts';
import { botoesExportar, exportarRelatorio, responsavelAtual } from './relatorios';
import { exportarPNG } from '../ui/exportar';
import { PREFIXO } from '../data/repository';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const ha = (v: number | null | undefined, c = 0) => (v === null || v === undefined ? '—' : `${fmtNum(v, c)} ha`);
const n1 = (v: number) => fmtNum(v, 1);
const agoraLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString();

const K_ABERTOS = `${PREFIXO}prog-abertos`;
const lerAbertos = (): string[] => { try { return JSON.parse(localStorage.getItem(K_ABERTOS) ?? '[]') as string[]; } catch { return []; } };

/** Bloco recolhível ("ver mais"): abre ao tocar; a escolha fica lembrada no aparelho. */
function mais(id: string, titulo: string, sub: string, html: string, abertos: string[]) {
  if (!html) return '';
  return `<details class="prog-mais" data-mais="${id}"${abertos.includes(id) ? ' open' : ''}><summary><span><b>${esc(titulo)}</b><small>${sub}</small></span>${icone('dir', 16)}</summary><div class="prog-mais-corpo">${html}</div></details>`;
}

export function renderProgramacao(raiz: HTMLElement) {
  const hoje = hojeISO();
  const pl = planoProgramacao(estado.ds, hoje);
  const s = pl.safra.safra;
  const ab = lerAbertos();
  const acoes = `${ehGestor() ? `<button type="button" class="btn btn-sec" data-prog-param>${icone('config', 15)} Premissas</button>` : ''}<a class="btn btn-sec" href="#/planejamento">${icone('meta', 15)} Meta e prazo da safra</a><button type="button" class="btn btn-sec" data-prog-img="resumo">${icone('camadas', 15)} Imagem: resumo</button><button type="button" class="btn btn-sec" data-prog-img="completa">${icone('camadas', 15)} Imagem completa</button>`;
  raiz.innerHTML = `${cabecalhoPagina('Programação', `${s.nome} · meta ${fmtNum(s.metaHa, 0)} ha até ${fmtData(s.fim)} · fechamos no prazo, quanto liberar agora e se a programação acompanha o que a equipe dá conta`, acoes)}
    <div id="prog-img">
    <div class="prog-img-cab"><div><h1>Programação e ritmo</h1><p>${esc(s.nome)} · meta ${esc(fmtNum(s.metaHa, 0))} ha · ${esc(fmtData(s.inicio))} a ${esc(fmtData(s.fim))}</p></div><small data-prog-gerado></small></div>
    ${faixaRitmo(pl)}
    ${cartoes(pl)}
    ${blocoSemanas(pl)}
    <section class="cartao">
      <header class="cartao-cab"><div><h2>Potencial de aplicação por mês</h2><p>O que dá para programar em cada mês e a equipe dá conta: dias aptos (dias − clima médio) × ${esc(fmtNum(pl.haDia, 0))} ha/dia. Embaixo de cada mês, em cinza, o potencial acumulado desde o início da safra, em mil ha (no celular, os valores das barras também em mil ha).</p></div>${legenda([{ nome: 'Potencial de aplicação', cor: COR_POT }, { nome: 'Programado (OS que saíram)', cor: CORES.categoricas[3] }, { nome: 'Aplicado', cor: CORES.realizado }])}</header>
      <div class="grafico" id="g-prog-mes"></div>
    </section>
    <div class="prog-extras">
      <h3 class="prog-extras-tit">Detalhes e cálculo</h3>
      ${mais('tabela', 'Cálculo mês a mês', 'dias aptos, capacidade, meta necessária, programado e aplicado de cada mês · exportar CSV, Excel e PDF', `<div class="prog-mais-acoes">${botoesExportar()}</div><div class="prog-tab-wrap">${tabela(pl)}</div>`, ab)}
      ${mais('acumulado', 'Acumulado da safra', 'potencial até hoje × programado × aplicado × caminho necessário', `${legenda([{ nome: 'Potencial de aplicação', cor: COR_POT }, { nome: 'Aplicado', cor: CORES.realizado }, { nome: 'Programado (OS que saíram)', cor: CORES.categoricas[3] }, { nome: 'Caminho necessário', cor: CORES.planejado, tracejada: true }, { nome: 'Meta da safra', cor: '#c0261b', pontilhada: true }])}<div class="grafico" id="g-prog-acum"></div>${resumoCapacidade(pl)}`, ab)}
      ${mais('cenarios', 'Capacidade até o prazo', 'a meta cabe pelas premissas e pelo desempenho real?', blocoCenarios(pl), ab)}
      ${mais('indicadores', 'Mais indicadores', 'dias até o prazo, dias aptos, ritmo, capacidade, falta programar', maisIndicadores(pl), ab)}
      ${mais('diagnostico', 'O que explica o ritmo', 'dias com 2 e 1 turno, melhor dia, parados por motivo', diagnostico(pl), ab)}
      ${mais('premissas', 'Premissas', 'como o ha/dia realista e os dias aptos são calculados', premissas(pl), ab)}
    </div>
    </div>`;
  desenharMensal(raiz.querySelector('#g-prog-mes') as HTMLElement, pl);
  desenharGrafico(raiz.querySelector('#g-prog-acum') as HTMLElement, pl);
  rolarTabela(raiz);
  raiz.querySelectorAll('details.prog-mais').forEach((d) => d.addEventListener('toggle', () => {
    const det = d as HTMLDetailsElement, id = det.dataset.mais ?? '';
    if (raiz.querySelector('#prog-img.exportando')) return; // abertura temporária da imagem não fica lembrada
    const set = new Set(lerAbertos()); if (det.open) set.add(id); else set.delete(id);
    try { localStorage.setItem(K_ABERTOS, JSON.stringify([...set])); } catch { /* opcional */ }
    if (det.open && id === 'tabela') rolarTabela(raiz);
  }));
  if (raiz.dataset.progLigado) return;
  raiz.dataset.progLigado = '1';
  raiz.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-prog-param]')) { editarPremissas(); return; }
    const bi = t.closest('[data-prog-img]') as HTMLButtonElement | null;
    if (bi) { void salvarImagem(raiz, bi, bi.dataset.progImg === 'completa'); return; }
    const b = t.closest('[data-exp]') as HTMLButtonElement | null;
    if (b) void exportarRelatorio(gerarRelatorio(estado.ds, 'programacao', estado.filtros, responsavelAtual(), agoraLocal(), {}, estado.idx), b.dataset.exp as 'csv' | 'xlsx' | 'pdf', b);
  });
}

/** Tabela mês a mês: rola até o mês atual quando não cabe na tela. */
function rolarTabela(raiz: HTMLElement) {
  const wrap = raiz.querySelector('.prog-tab-wrap') as HTMLElement | null, atual = raiz.querySelector('.prog-tab thead th.fase-atual') as HTMLElement | null;
  if (wrap && atual && wrap.scrollWidth > wrap.clientWidth) { const col1 = (raiz.querySelector('.prog-tab thead th') as HTMLElement).offsetWidth; wrap.scrollLeft = Math.max(0, atual.offsetLeft - col1 - 8); }
}

/** PNG em largura de computador (≥ 1200 px). Resumo: só as três respostas; completa: com todos os detalhes abertos. */
async function salvarImagem(raiz: HTMLElement, b: HTMLButtonElement, completa: boolean) {
  const el = raiz.querySelector('#prog-img') as HTMLElement | null;
  if (!el) return;
  const agora = new Date();
  const ger = el.querySelector('[data-prog-gerado]') as HTMLElement | null;
  if (ger) ger.innerHTML = `Gerado em ${esc(agora.toLocaleDateString('pt-BR'))} ${esc(agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}${estado.ds.origemBase === 'propria' ? '' : '<br><b>DADOS DE DEMONSTRAÇÃO — fictícios</b>'}`;
  const dets = [...el.querySelectorAll('details.prog-mais')] as HTMLDetailsElement[];
  const estavam = dets.map((d) => d.open);
  const wrap = el.querySelector('.prog-tab-wrap') as HTMLElement | null, rol = wrap?.scrollLeft ?? 0;
  el.style.setProperty('--larg-tela', `${Math.round(el.getBoundingClientRect().width)}px`);
  el.classList.add('exportando');
  el.classList.toggle('img-resumo', !completa);
  if (completa) dets.forEach((d) => { d.open = true; });
  // os gráficos se redesenham na nova largura antes da captura
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 150))));
  try {
    await exportarPNG(el, `programacao-${completa ? 'completa' : 'resumo'}-${hojeISO()}.png`, 'Programação e ritmo', b, ['rel-export', 'g-alvo', 'g-cruz', 'g-tip', ...(completa ? [] : ['prog-extras'])]);
  } finally {
    el.classList.remove('exportando', 'img-resumo');
    dets.forEach((d, i) => { d.open = estavam[i]; });
    if (wrap) wrap.scrollLeft = rol;
  }
}

function faixaRitmo(pl: PlanoProg) {
  const r = pl.ritmo, s = pl.safra.safra;
  if (pl.falta <= 0.005) return aviso('info', '<b>Meta da safra cumprida.</b>');
  if (r.haDiaCorrido === null || r.haDiaCorrido <= 0) return aviso('atencao', `<b>Sem aplicação nos últimos 30 dias</b> — não dá para projetar o término pelo ritmo atual. Para fechar a meta: <b>${esc(ha(pl.safra.necessarioDia, 0))} por dia corrido</b>.`);
  const txt = `No ritmo atual (<b>${esc(ha(r.haDiaCorrido, 0))} por dia corrido</b>, média de ${esc(fmtData(r.de))} a ${esc(fmtData(r.ate))}) faltam <b>${r.diasNecessarios} dias</b>: término em <b>${esc(fmtData(r.dataPrevista))}</b>`;
  return r.cumpre ? aviso('info', `${txt} — <b>dentro do prazo</b> (${esc(fmtData(s.fim))}).`)
    : aviso('critico', `${txt} — <b>depois do prazo</b> (${esc(fmtData(s.fim))}). Para fechar no prazo: <b>${esc(ha(pl.safra.necessarioDia, 0))} por dia corrido</b> (${esc(ha(pl.necessarioDiaApto, 0))} por dia apto).`);
}

/** As três perguntas: fechamos no prazo? quanto liberar agora? a programação acompanha o potencial? */
function cartoes(pl: PlanoProg) {
  const sf = pl.safra, r = pl.ritmo, cb = pl.cobertura, cp = capacidadeAteHoje(pl);
  const c = (perg: string, rot: string, val: string, sub: string, cls = '') => `<div class="prog-kpi ${cls}"><em>${esc(perg)}</em><span>${esc(rot)}</span><b>${val}</b><small>${sub}</small></div>`;
  const q1cls = r.cumpre === false ? 'alerta' : r.cumpre ? 'ok' : '';
  const q1val = r.dataPrevista ? `${esc(fmtData(r.dataPrevista))}` : '—';
  const q1sub = `Falta aplicar ${esc(ha(pl.falta))} · aplicado ${esc(ha(sf.aplicado))} de ${esc(ha(sf.safra.metaHa))} · prazo ${esc(fmtData(sf.safra.fim))}${r.haDiaCorrido ? ` · ritmo ${esc(ha(r.haDiaCorrido, 0))}/dia corrido (30 dias)` : ' · sem aplicação nos últimos 30 dias'} · precisa ${esc(ha(pl.necessarioDiaApto, 0))} por dia apto`;
  const liberar = cb.liberarHa > 0.5;
  const q2cls = cb.diasAptos === null ? '' : cb.diasAptos < 5 ? 'alerta' : liberar ? 'atencao' : 'ok';
  const q2val = liberar ? `Liberar ${esc(ha(cb.liberarHa))}` : '2 semanas garantidas';
  const q2sub = `${liberar ? `até ${esc(fmtData(cb.liberarAte))} · ` : ''}${esc(ha(pl.saldoOS))} em ${pl.osAbertas} OS abertas · cobrem ${cb.diasAptos === null ? '—' : `${esc(fmtNum(cb.diasAptos, 1))} dias aptos`}${cb.ate ? ` (até ${esc(fmtData(cb.ate))})` : ''}`;
  const q3 = cp ? (cp.aplicadoMaior ? { val: '—', sub: 'aplicado passou do programado: confira a data de saída (Emissão) das OS', cls: 'atencao' }
    : { val: `${esc(fmtNum(cp.prog / cp.cap * 100, 0))}% do potencial`, sub: `programado ${esc(ha(cp.prog, 0))} de ${esc(ha(cp.cap, 0))} possíveis até hoje · aplicado ${esc(ha(cp.apl, 0))} (${esc(fmtNum(cp.apl / cp.cap * 100, 0))}%)`, cls: cp.prog < cp.cap * 0.7 ? 'alerta' : cp.prog < cp.cap * 0.9 ? 'atencao' : 'ok' })
    : { val: '—', sub: 'sem dias corridos na safra ainda', cls: '' };
  return `<div class="prog-kpis prog-q">
    ${c('Fechamos no prazo?', 'Término no ritmo atual', q1val, q1sub, q1cls)}
    ${c('Quanto liberar agora?', 'Cobertura da programação', q2val, q2sub, q2cls)}
    ${c('A programação acompanha a equipe?', 'Programado até hoje', q3.val, q3.sub, q3.cls)}
  </div>`;
}

function maisIndicadores(pl: PlanoProg) {
  const sf = pl.safra, r = pl.ritmo;
  const det = (rot: string, val: string) => `<div><span>${esc(rot)}</span><b>${val}</b></div>`;
  return `<div class="prog-det-grade">
    ${det('Falta aplicar', esc(ha(pl.falta)))}${det('Dias até o prazo', String(sf.diasRestantes))}${det('Dias aptos até o prazo', esc(n1(pl.diasAptosFuturos)))}${det('Necessário por dia apto', esc(ha(pl.necessarioDiaApto, 0)))}
    ${det('Necessário por dia corrido', esc(ha(sf.necessarioDia, 0)))}${det('Ritmo atual — por dia com aplicação', esc(ha(r.haDiaAplicacao, 0)))}${det('Dias necessários no ritmo atual', r.diasNecessarios === null ? '—' : String(r.diasNecessarios))}${det('ha/dia realista', esc(ha(pl.haDia, 0)))}
    ${det('Capacidade — referência', esc(ha(pl.capacidadeFutura)))}${det('Capacidade — pelo real', esc(ha(pl.real.capacidade)))}${det('OS liberadas a aplicar', esc(ha(pl.saldoOS)))}${det('Falta programar (até a meta)', esc(ha(pl.faltaProgramar)))}
  </div>`;
}

function blocoSemanas(pl: PlanoProg) {
  if (!pl.semanas.length || pl.falta <= 0.005) return '';
  const lin = pl.semanas.map((w, i) => `<tr><th>${i === 0 ? 'Próxima semana' : 'Semana seguinte'}<small>${esc(fmtData(w.de))} a ${esc(fmtData(w.ate))}</small></th><td>${esc(n1(w.diasAptos))}</td><td><b>${esc(fmtNum(w.meta, 0))}</b></td><td>${esc(fmtNum(w.liberado, 0))}</td><td class="${w.faltaLiberar > 0.5 ? 'neg' : 'pos'}">${w.faltaLiberar > 0.5 ? esc(fmtNum(w.faltaLiberar, 0)) : 'ok'}</td></tr>`).join('');
  return `<section class="cartao"><header class="cartao-cab"><div><h2>Próximas 2 semanas</h2><p>Meta de cada semana e quanto das OS já liberadas cobre essa meta</p></div></header>
    <table class="prog-sem"><thead><tr><th></th><th>Dias aptos</th><th>Meta (ha)</th><th>Já liberado (ha)</th><th>Falta liberar (ha)</th></tr></thead><tbody>${lin}</tbody></table></section>`;
}

function blocoCenarios(pl: PlanoProg) {
  const r = pl.real;
  const lin = (nome: string, como: string, cap: number | null, carga: number | null) => {
    const cls = carga === null ? '' : carga > 100 ? 'neg' : carga > 85 ? 'atencao' : 'pos';
    return `<div class="prog-cen"><div><b>${esc(nome)}</b><small>${como}</small></div><div class="dir"><b>${esc(ha(cap))}</b><small class="${cls}">${carga === null ? 'sem dados' : carga > 100 ? `não cabe: a meta pede ${esc(fmtNum(carga, 0))}%` : `a meta usa ${esc(fmtNum(carga, 0))}%`}</small></div></div>`;
  };
  return `<section class="cartao"><header class="cartao-cab"><div><h2>Capacidade até o prazo</h2><p>A meta precisa caber nos dois cenários para ter segurança</p></div></header>
    ${lin('Referência', `${esc(fmtNum(pl.haDia, 0))} ha/dia (2 turnos, ${esc(fmtNum(pl.param.aproveitamento * 100, 0))}%) × ${esc(n1(pl.diasAptosFuturos))} dias aptos (clima histórico)`, pl.capacidadeFutura, pl.cargaPct)}
    ${lin('Pelo real', r.haDia === null ? 'precisa de pelo menos 3 dias com aplicação' : `${esc(fmtNum(r.haDia, 0))} ha por dia com aplicação × ${esc(fmtNum((1 - (r.perdaClima ?? 0)) * 100, 0))}% dos dias (perda real por clima ${esc(fmtNum((r.perdaClima ?? 0) * 100, 1))}%)`, r.capacidade, r.cargaPct)}
  </section>`;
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
    ${lin('Capacidade — referência (ha)', (m) => fut(m, m.capacidade, 0), esc(fmtNum(pl.capacidadeFutura, 0)), 'ca b')}
    ${pl.real.capacidade === null ? '' : lin('Capacidade — pelo real (ha)', (m) => (m.capacidadeReal === null || !m.diasFuturos ? '—' : esc(fmtNum(m.capacidadeReal, 0))), esc(fmtNum(pl.real.capacidade, 0)), 'ca')}
    ${lin('Meta necessária (ha)', (m) => fut(m, m.metaNecessaria, 0), esc(fmtNum(tot((m) => m.metaNecessaria), 0)), 'ca b meta')}
    ${lin('Meta do mês (aplicado + necessário)', (m) => esc(fmtNum(m.metaMes, 0)), esc(fmtNum(tot((m) => m.metaMes), 0)), 'ca')}
    ${sec('Real (automático)')}
    ${lin('Programado — OS que saíram (ha)', (m) => (m.programado || m.fase !== 'futuro' ? esc(fmtNum(m.programado, 0)) : '—'), esc(fmtNum(tot((m) => m.programado), 0)), 're')}
    ${lin('Aplicado (ha)', (m) => (m.fase === 'futuro' ? '—' : esc(fmtNum(m.aplicado, 0))), esc(fmtNum(tot((m) => m.aplicado), 0)), 're b')}
    ${lin('Dias com aplicação', (m) => (m.fase === 'futuro' ? '—' : String(m.diasComAplicacao)), String(tot((m) => m.diasComAplicacao)), 're')}
    ${lin('Dias parados por clima', (m) => (m.fase === 'futuro' ? '—' : String(m.diasParadosClima)), String(tot((m) => m.diasParadosClima)), 're')}
  </tbody></table>`;
}

const COR_POT = '#7c5cbf';
/** Potencial do mês inteiro = dias aptos já corridos + dias aptos que faltam, × ha/dia realista. */
export const potencialMes = (m: MesProg) => m.capacidadePassada + m.capacidade;

function desenharMensal(host: HTMLElement, pl: PlanoProg) {
  const ms = pl.meses;
  let ac = 0;
  const acum = ms.map((m) => (ac += potencialMes(m)));
  const iAtual = ms.findIndex((m) => m.fase === 'atual');
  barrasAgrupadas(host, ms.map((m) => m.rotulo), [
    { nome: 'Potencial de aplicação', cor: COR_POT, valores: ms.map(potencialMes), rotular: true, contorno: true },
    { nome: 'Programado (OS que saíram)', cor: CORES.categoricas[3], valores: ms.map((m) => m.programado || null) },
    { nome: 'Aplicado', cor: CORES.realizado, valores: ms.map((m) => (m.fase === 'futuro' ? null : m.aplicado || null)) },
  ], {
    unidade: 'ha', destaque: iAtual >= 0 ? iAtual : undefined,
    subRotulo: (i, curto) => (curto ? fmtNum(acum[i] / 1000, 0) : `${fmtNum(acum[i] / 1000, 1)} mil`),
    titulo: (r, i) => `${r} · ${fmtNum(ms[i].diasAptosPassados + ms[i].diasAptos, 1)} dias aptos · potencial acumulado ${fmtNum(acum[i], 0)} ha`,
  });
}

function desenharGrafico(host: HTMLElement, pl: PlanoProg) {
  const ms = pl.meses;
  let ap = 0, pr = 0, nec = 0, cp = 0;
  const cap: (number | null)[] = [];
  const aplic: (number | null)[] = [], prog: (number | null)[] = [], cam: (number | null)[] = [], meta: number[] = [];
  for (const m of ms) {
    ap += m.aplicado; pr += m.programado; nec += m.metaMes; cp += m.capacidadePassada;
    cap.push(m.fase === 'futuro' ? null : cp);
    aplic.push(m.fase === 'futuro' ? null : ap);
    prog.push(m.fase === 'futuro' && !m.programado ? null : pr);
    cam.push(nec); meta.push(pl.safra.safra.metaHa);
  }
  linhas(host, ms.map((m) => m.rotulo), [
    { nome: 'Potencial de aplicação', cor: COR_POT, valores: cap },
    { nome: 'Aplicado', cor: CORES.realizado, valores: aplic },
    { nome: 'Programado (OS que saíram)', cor: CORES.categoricas[3], valores: prog },
    { nome: 'Caminho necessário', cor: CORES.planejado, valores: cam, tracejada: true },
    { nome: 'Meta da safra', cor: '#c0261b', valores: meta, pontilhada: true },
  ], { unidade: 'ha', rotuloX: (r, i) => (host.clientWidth < 640 && i % 2 ? null : r), titulo: (r) => `Acumulado até ${r}` });
}

/** Até hoje: potencial (dias corridos − perda média de clima × ha/dia realista) × programado × aplicado. */
function capacidadeAteHoje(pl: PlanoProg) {
  const ms = pl.meses.filter((m) => m.fase !== 'futuro');
  const cap = ms.reduce((t, m) => t + m.capacidadePassada, 0), apt = ms.reduce((t, m) => t + m.diasAptosPassados, 0);
  const corr = ms.reduce((t, m) => t + m.diasPassados, 0);
  if (!corr || cap <= 0) return null;
  const prog = ms.reduce((t, m) => t + m.programado, 0), apl = ms.reduce((t, m) => t + m.aplicado, 0);
  return { cap, apt, corr, prog, apl, aplicadoMaior: apl > prog * 1.05 + 1 };
}

export function resumoCapacidade(pl: PlanoProg) {
  const c = capacidadeAteHoje(pl);
  if (!c) return '';
  const { cap, apt, corr, prog, apl } = c;
  const pct = (v: number) => `${fmtNum((v / cap) * 100, 0)}%`;
  const gargalo = c.aplicadoMaior
    ? `O aplicado passou do programado: há OS sem a data em que saíram, ou com data fora do período. Confira a "Emissão" das OS para esta comparação valer.`
    : prog < cap * 0.9
    ? `A programação liberou <b>${esc(pct(prog))}</b> do potencial de aplicação: potencial não programado de <b>${esc(ha(cap - prog, 0))}</b>.`
    : apl < prog * 0.9 ? `A programação acompanhou o potencial; o aplicado ficou em <b>${esc(pct(apl))}</b> dele.` : 'Programado e aplicado acompanharam o potencial de aplicação.';
  return `<div class="prog-cap">
    <div><span>Potencial de aplicação até hoje</span><b>${esc(ha(cap, 0))}</b><small>${esc(fmtNum(corr, 0))} dias corridos − clima médio = ${esc(fmtNum(apt, 1))} dias aptos × ${esc(fmtNum(pl.haDia, 0))} ha/dia</small></div>
    <div><span>Programado (OS que saíram)</span><b>${esc(ha(prog, 0))}</b><small>${esc(pct(prog))} do potencial</small></div>
    <div><span>Aplicado</span><b>${esc(ha(apl, 0))}</b><small>${esc(pct(apl))} do potencial</small></div>
    <p>${gargalo} Estimativa: usa o clima médio do histórico e as premissas atuais, não o clima real de cada dia.</p>
  </div>`;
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

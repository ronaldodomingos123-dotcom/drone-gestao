/**
 * Diário de aplicações — mesma organização da tela de Acompanhamento Diário já usada em campo,
 * mas montada automaticamente a partir dos registros de operação.
 */
import { areaOperacao, ultimo, formatarDuracao, intervaloDatas, produtividadeEfetiva, produtividadeOperacional, safeDiv } from '../domain/calc';
import { adicionarDroneNaoOperou, adicionarObservacao, MOTIVOS_NAO_OPEROU, datasComOperacao, editarObservacao, resumoDia, type FiltroDia } from '../domain/diario';
import { adicionarParada, conteudoTurnoDia, editarTurnoDia, editarEvento, excluirEvento, excluirTurnoDia, excluirVoos, voosNaHora } from '../domain/linhaTempo';
import { novoId } from '../data/repository';
import { tempoPorDrone, vooNoPeriodo, type TempoDrone } from '../domain/vooApp';
import { jornadaFrente } from '../domain/analytics';
import { somaParadasMin } from '../domain/calc';
import { MOTIVOS_PARADA, type MotivoParada } from '../domain/types';
import { podeGravar } from '../data/nuvem';
import { formVooApp } from './cadastros';
import { metaDiaria } from '../domain/metas';
import { preverTermino } from '../domain/previsao';
import type { LeituraClima, Operacao } from '../domain/types';
import { contextoClima } from '../domain/estacao';
import { avaliarLeitura } from '../domain/validation';
import { PREFIXO } from '../data/repository';
import { alterar, estado, nome } from '../state';
import { aviso } from '../ui/components';
import { abrirModal, confirmar, esc, fmtData, fmtHa, fmtNum, fmtPct, hojeISO, toast } from '../ui/dom';
import { exportarPNG } from '../ui/exportar';
import { icone } from '../ui/icons';
import { botoesExportar, exportarRelatorio, responsavelAtual } from './relatorios';
import type { Relatorio } from '../domain/relatorios';

const CHAVE = `${PREFIXO}diario`;
let dia = '';
let evAtuais: import('../domain/diario').EventoLinhaTempo[] = [];
let opsAtuais: Operacao[] = [];
let obsAtuais: { aeronave: string; texto: string; opIds: string[]; original?: string }[] = [];
let filtro: FiltroDia = { turnoId: '', liderId: '', campanhaId: '' };

const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const diaSemana = (d: string) => { const [y, m, dd] = d.split('-').map(Number); return DIAS[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]; };
const hhmm = (min: number | null) => (min === null ? '—' : `${String(Math.floor((min % 1440) / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`);

export function renderDiario(raiz: HTMLElement) {
  try { const s = JSON.parse(localStorage.getItem(CHAVE) ?? 'null'); if (s) { filtro = { ...filtro, ...s.filtro }; dia = s.dia ?? ''; } } catch { /* opcional */ }
  const datas = datasComOperacao(estado.ds, filtro);
  if (!dia || !datas.includes(dia)) dia = ultimo(datas) ?? estado.filtros.ate;
  raiz.innerHTML = `<div id="diario"></div>`;
  const host = raiz.querySelector('#diario') as HTMLElement;
  host.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-nav]') as HTMLElement | null;
    if (b) {
      const ds = datasComOperacao(estado.ds, filtro);
      const i = ds.indexOf(dia);
      if (b.dataset.nav === 'ant') dia = i > 0 ? ds[i - 1] : (ultimo(ds.filter((d) => d < dia)) ?? dia);
      if (b.dataset.nav === 'prox') dia = i >= 0 && i < ds.length - 1 ? ds[i + 1] : (ds.find((d) => d > dia) ?? dia);
      if (b.dataset.nav === 'ultimo') dia = ultimo(ds) ?? dia;
      desenhar(host);
    }
    if ((e.target as HTMLElement).closest('[data-acao="imprimir"]')) window.print();
    const ex = (e.target as HTMLElement).closest('[data-exp]') as HTMLButtonElement | null;
    if (ex) void exportarRelatorio(relDiario(), ex.dataset.exp as 'csv' | 'xlsx' | 'pdf', ex);
    const bev = (e.target as HTMLElement).closest('[data-ev-editar]') as HTMLElement | null;
    if (bev) { editarEventoTela(host, evAtuais[Number(bev.dataset.evEditar)]); return; }
    if ((e.target as HTMLElement).closest('[data-ev-nova]')) { novaParadaTela(host); return; }
    if ((e.target as HTMLElement).closest('[data-obs-nova]')) { novaObservacaoTela(host); return; }
    if ((e.target as HTMLElement).closest('[data-turno-excluir]')) { excluirTurnoTela(host); return; }
    if ((e.target as HTMLElement).closest('[data-turno-trocar]')) { trocarTurnoTela(host); return; }
    const tdr = (e.target as HTMLElement).closest('[data-tdr-editar]') as HTMLElement | null;
    if (tdr) {
      const aid = tdr.dataset.tdrEditar!;
      const regs = (estado.ds.voosApp ?? []).filter((x) => x.aeronaveId === aid && x.de <= dia && dia <= x.ate);
      const reg = regs.find((x) => filtro.turnoId && x.turnoId === filtro.turnoId) ?? regs[0];
      if (regs.length > 1 && !filtro.turnoId) toast(`Este dia tem horas em voo de ${regs.length} turnos para este drone: abrindo o do ${reg.turnoId ? nome.turno(reg.turnoId) : 'primeiro registro'}. Para o outro, escolha o turno no filtro do Diário.`, 'info');
      const t = ultimoTempos.find((x) => x.aeronaveId === aid);
      formVooApp(null, reg, reg ? undefined : { aeronaveId: aid, de: dia, ate: dia, horasVoo: t?.vooMin ? t.vooMin / 60 : undefined, areaHa: t?.areaVoo ?? t?.area, voos: t?.voos ?? undefined, litros: t?.litros ?? undefined }, () => desenhar(host));
      if (reg && (reg.de !== dia || reg.ate !== dia)) toast(`Este registro vale de ${fmtData(reg.de)} a ${fmtData(reg.ate)}: a correção muda o período todo.`, 'info');
      return;
    }
    const be = (e.target as HTMLElement).closest('[data-obs-editar],[data-obs-excluir]') as HTMLElement | null;
    if (be) { void acaoObservacao(host, be); return; }
    const bi = (e.target as HTMLElement).closest('[data-acao="imagem"],[data-acao="pdf"]') as HTMLButtonElement | null;
    if (bi) void exportarPNG(host, `diario-aplicacoes-${dia}.png`, `Diário de aplicações ${fmtData(dia)}`, bi, ['dia-barra'], '.dia-cab', bi.dataset.acao === 'pdf' ? 'pdf' : 'png');
  });
  host.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.k === 'dia' && el.value) dia = el.value;
    if (el.dataset.k === 'turnoId') { filtro.turnoId = el.value; filtro.liderId = ''; }
    if (el.dataset.k === 'liderId') filtro.liderId = el.value;
    if (el.dataset.k === 'campanhaId') filtro.campanhaId = el.value;
    desenhar(host);
  });
  desenhar(host);
}

/** O Diário como relatório exportável (mesmos números da tela). */
function relDiario(): Relatorio {
  const { ds, idx } = estado;
  const r = resumoDia(ds, idx, dia, filtro);
  obsAtuais = r.observacoes; evAtuais = r.eventos; opsAtuais = r.ops;
  const meta = metaDiaria(ds.metas, { umDrone: false, umTurno: !!(filtro.turnoId || filtro.liderId) });
  const filtros = [filtro.campanhaId ? `Campanha: ${nome.campanha(filtro.campanhaId)}` : '', filtro.turnoId ? `Turno: ${nome.turno(filtro.turnoId)}` : '', filtro.liderId ? `Líder: ${nome.colaborador(filtro.liderId)}` : ''].filter(Boolean);
  const leitura = (l: LeituraClima | null) => (l ? `${l.hora} · ${l.temperaturaC ?? '—'} °C · UR ${l.umidadePct ?? '—'}% · vento ${l.ventoKmh ?? '—'} km/h` : '—');
  return {
    id: 'diario', titulo: `Diário de aplicações — ${fmtData(dia)}`, periodo: { de: dia, ate: dia }, filtros: filtros.length ? filtros : ['Sem filtros'],
    geradoEm: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString(), responsavel: responsavelAtual(),
    indicadores: [{ rotulo: 'Área do dia', valor: r.areaDia, tipo: 'ha' }, { rotulo: 'Meta do dia', valor: meta, tipo: 'ha' }, { rotulo: 'ha/h efetivo da frente', valor: produtividadeEfetiva(r.areaDia - r.areaLancadaDia, r.minEfetivoOperacao), tipo: 'hah' }, { rotulo: 'ha/h da jornada da frente', valor: produtividadeOperacional(r.areaDia - r.areaLancadaDia, r.jornadaMin), tipo: 'hah' }, { rotulo: 'ha/h efetivo por drone', valor: produtividadeEfetiva(r.areaDia - r.areaLancadaDia, r.minEfetivoSoma), tipo: 'hah' }, { rotulo: 'Jornada', valor: r.jornadaMin, tipo: 'min' }, { rotulo: 'Efetivo da operação', valor: r.minEfetivoOperacao, tipo: 'min' }, { rotulo: 'Parado (relógio)', valor: r.minParadoOperacao, tipo: 'min' }, { rotulo: 'Acumulado da campanha', valor: r.acumuladoAteDia, tipo: 'ha' }, { rotulo: 'Executado', valor: safeDiv(r.acumuladoAteDia * 100, r.planejadoEscopo), tipo: 'pct' }],
    secoes: [
      { titulo: 'Resumo do dia', ficha: true, colunas: [{ titulo: 'Campo', tipo: 'texto' }, { titulo: 'Valor', tipo: 'texto' }], linhas: [
        ['Início / fim', `${hhmm(r.inicioMin)} – ${hhmm(r.fimMin)}`], ['Turnos', r.turnos.map(nome.turno).join(', ') || '—'], ['Líderes', r.lideres.map(nome.colaborador).join(', ') || '—'],
        ['Clima inicial', leitura(r.climaInicial)], ['Clima final', leitura(r.climaFinal)], ['Operações impedidas por clima', String(r.impedidas)],
        ...(r.areaLancadaDia > 0.005 ? [['Lançado sem voo (sequência/ficha)', `${fmtNum(r.areaLancadaDia, 2)} ha`]] : []),
      ] },
      { titulo: 'Fazendas aplicadas', colunas: [{ titulo: 'Fazenda', tipo: 'texto' }, { titulo: 'OS', tipo: 'texto' }, { titulo: 'Talhões', tipo: 'int', total: 'soma' }, { titulo: 'Área (ha)', tipo: 'ha', total: 'soma' }],
        linhas: r.fazendas.map((f) => [nome.fazenda(f.fazendaId), f.os.join(', '), f.talhoes, f.area]), totais: ['Total', null, r.fazendas.reduce((s, f) => s + f.talhoes, 0), r.fazendas.reduce((s, f) => s + f.area, 0)] },
      { titulo: 'Produtos', colunas: [{ titulo: 'Produto', tipo: 'texto' }, { titulo: 'Campanha', tipo: 'texto' }, { titulo: 'Área (ha)', tipo: 'ha' }, { titulo: 'Dose', tipo: 'dose' }, { titulo: 'Unidade', tipo: 'texto' }, { titulo: 'Quantidade total', tipo: 'num', casas: 2 }, { titulo: 'Un.', tipo: 'texto' }, { titulo: 'Lotes', tipo: 'texto' }],
        linhas: r.produtos.map((p) => [nome.produto(p.produtoId), p.campanhaIds.map((c) => estado.ds.campanhas.find((x) => x.id === c)?.nome ?? '—').join(' / '), p.area, p.dose, p.unidade, p.quantidade?.valor ?? null, p.quantidade?.unidade ?? '', p.lotes.join(', ')]) },
      { titulo: 'Por drone', colunas: [{ titulo: 'Drone', tipo: 'texto' }, { titulo: 'Operações', tipo: 'int', total: 'soma' }, { titulo: 'Área (ha)', tipo: 'ha', total: 'soma' }, { titulo: 'Tempo efetivo', tipo: 'min', total: 'soma' }, { titulo: 'Tempo total', tipo: 'min', total: 'soma' }, { titulo: 'ha/h efetivo', tipo: 'hah' }],
        linhas: r.porAeronave.map((a) => [nome.aeronave(a.aeronaveId), a.ops, a.area, a.minEfetivo, a.minTotal, produtividadeEfetiva(a.area, a.minEfetivo)]) },
      { titulo: 'Linha do tempo', colunas: [{ titulo: 'Hora', tipo: 'texto' }, { titulo: 'Drone', tipo: 'texto' }, { titulo: 'Evento', tipo: 'texto' }], linhas: r.eventos.map((ev) => [ev.hora, ev.aeronave, ev.texto]) },
      { titulo: 'Observações', colunas: [{ titulo: 'Drone', tipo: 'texto' }, { titulo: 'Observação', tipo: 'texto' }], linhas: r.observacoes.map((o) => [o.aeronave, o.texto]) },
    ],
    notas: ['Dia da operação = dia em que começou (aplicação noturna que passa da meia-noite conta no dia de início).'],
  };
}

function climaCard(rot: string, valor: number | null, un: string, ic: string, fora: boolean, sub: string) {
  return `<div class="dia-mini ${fora ? 'fora' : ''}"><span class="dia-ic">${icone(ic, 16)}</span><div><span class="dia-rot">${esc(rot)}</span><b>${valor === null ? '—' : esc(fmtNum(valor, valor % 1 ? 1 : 0))}<small>${esc(un)}</small></b><small>${esc(sub)}${fora ? ' · fora do limite' : ''}</small></div></div>`;
}

function desenhar(host: HTMLElement) {
  try { localStorage.setItem(CHAVE, JSON.stringify({ dia, filtro })); } catch { /* opcional */ }
  const { ds, idx } = estado;
  const r = resumoDia(ds, idx, dia, filtro);
  obsAtuais = r.observacoes; evAtuais = r.eventos; opsAtuais = r.ops;
  const lim = ds.limites;
  const datas = datasComOperacao(ds, filtro);
  const iDia = datas.indexOf(dia);
  const opt = (v: string, t: string, sel: string) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`;
  const lideres = ds.colaboradores.filter((c) => c.funcao === 'Líder de turno');

  // ha/h da OPERAÇÃO (frente), no relógio: efetivo = área ÷ tempo em que pelo menos um drone aplicava (drones juntos contam uma vez);
  // jornada = área ÷ jornada (1º início ao último fim). Por drone fica só como referência embaixo.
  const areaVoos = r.areaDia - r.areaLancadaDia;
  const prodEf = produtividadeEfetiva(areaVoos, r.minEfetivoOperacao);
  const prodJornada = produtividadeOperacional(areaVoos, r.jornadaMin);
  const prodEfDrone = produtividadeEfetiva(areaVoos, r.minEfetivoSoma);
  // em voo (KML): base da meta por drone, que é por hora pulverizando
  const vd = vooNoPeriodo(ds, r.ops, dia, dia, filtro.turnoId || filtro.liderId ? [] : [...new Set(r.ops.map((o) => o.aeronaveId))]);
  const prodVoo = produtividadeEfetiva(vd.area, vd.minutos);
  const meta = metaDiaria(ds.metas, { umDrone: false, umTurno: !!(filtro.turnoId || filtro.liderId) });
  const pctMeta = safeDiv(r.areaDia * 100, meta);

  const progs = r.progressoCampanhas;

  const ci = r.climaInicial, cf = r.climaFinal;
  const fora = (l: LeituraClima | null) => (l ? avaliarLeitura(l, lim) : []);
  const fi = fora(ci).join(' '), ff = fora(cf).join(' ');

  const corpo = !r.ops.length
    ? `<section class="cartao">${aviso('info', `Nenhuma operação registrada em ${esc(fmtData(dia))}${filtro.turnoId || filtro.liderId ? ' para o turno/líder selecionado' : ''}. Use as setas para ir ao dia com operação mais próximo.`)}</section>`
    : `
    <section class="cartao dia-linha">
      <div class="dia-kpi"><span class="dia-ic">${icone('relogio', 18)}</span><div><span class="dia-rot">Hora inicial</span><b>${esc(hhmm(r.inicioMin))}</b><small class="dia-exp">Início das atividades</small></div></div>
      <div class="dia-kpi"><span class="dia-ic laranja">${icone('relogio', 18)}</span><div><span class="dia-rot">Hora final</span><b>${esc(hhmm(r.fimMin))}${r.fimMin !== null && r.fimMin >= 1440 ? '<small> +1 dia</small>' : ''}</b><small class="dia-exp">Término das atividades</small></div></div>
      <div class="dia-kpi"><span class="dia-ic">${icone('velocidade', 18)}</span><div><span class="dia-rot">Jornada</span><b>${esc(formatarDuracao(r.jornadaMin))}</b><small class="dia-exp">Do 1º início ao último fim</small></div></div>
      <div class="dia-kpi"><span class="dia-ic verde">${icone('area', 18)}</span><div><span class="dia-rot">Aplicação do dia</span><b>${esc(fmtNum(r.areaDia, 1))}<small>ha</small></b><small>meta ${esc(fmtNum(meta, 0))} ha · ${esc(fmtPct(pctMeta, 0))}</small></div></div>
      <div class="dia-kpi"><span class="dia-ic">${icone('aplicacao', 18)}</span><div><span class="dia-rot">ha/h efetivo da frente</span><b>${esc(fmtNum(prodEf, 2))}<small>ha/h</small></b><small class="dia-exp">área ÷ ${esc(formatarDuracao(r.minEfetivoOperacao))} com algum drone aplicando · efetivo por drone ${esc(fmtNum(prodEfDrone, 2))}${prodVoo !== null ? ` · em voo por drone ${esc(fmtNum(prodVoo, 2))} (meta ${esc(fmtNum(ds.metas.haHoraDrone, 0))})` : ''}</small></div></div>
      <div class="dia-kpi"><span class="dia-ic">${icone('parada', 18)}</span><div><span class="dia-rot">ha/h da jornada da frente</span><b>${esc(fmtNum(prodJornada, 2))}<small>ha/h</small></b><small class="dia-exp">área ÷ jornada no relógio (${esc(formatarDuracao(r.jornadaMin))}, com paradas) · frente parada ${esc(formatarDuracao(Math.max(0, r.jornadaMin - r.minEfetivoOperacao)))}</small></div></div>
    </section>

    <section class="cartao dia-linha clima">
      ${climaCard('Temp. inicial', ci?.temperaturaC ?? null, '°C', 'termometro', fi.includes('temperatura'), ci ? `${ci.hora} · ${ci.origem}` : 'sem leitura')}
      ${climaCard('Temp. final', cf?.temperaturaC ?? null, '°C', 'termometro', ff.includes('temperatura'), cf ? `${cf.hora}` : 'sem leitura')}
      ${climaCard('Umidade inicial', ci?.umidadePct ?? null, '%', 'gota', fi.includes('UR'), ci ? ci.hora : '')}
      ${climaCard('Umidade final', cf?.umidadePct ?? null, '%', 'gota', ff.includes('UR'), cf ? cf.hora : '')}
      ${climaCard('Vento inicial', ci?.ventoKmh ?? null, 'km/h', 'vento', fi.includes('vento'), ci?.direcaoVento ? `direção ${ci.direcaoVento}` : '')}
      ${climaCard('Vento final', cf?.ventoKmh ?? null, 'km/h', 'vento', ff.includes('vento'), cf?.direcaoVento ? `direção ${cf.direcaoVento}` : '')}
    </section>
    ${estacaoDoDia(r.ops)}

    <section class="cartao">
      <header class="cartao-cab"><div><h2 class="dia-tit">${icone('fazenda', 16)} Fazendas aplicadas</h2></div><span class="muted">${r.fazendas.length} fazenda(s)</span></header>
      <div class="dia-fazendas">${r.fazendas.map((f) => `<div class="dia-faz"><b>${esc(nome.fazenda(f.fazendaId))}</b><span><em>Área</em> ${esc(fmtNum(f.area, 2))} <small>ha</small></span><small>${f.talhoes} talhão(ões) · ${esc(f.os.join(', '))}</small></div>`).join('')}</div>
      <div class="dia-total"><span>Área total das fazendas</span><b>${esc(fmtHa(r.areaDia, 2))}</b></div>
    </section>

    <section class="cartao">
      <header class="cartao-cab"><div><h2 class="dia-tit">${icone('produto', 16)} Produtos aplicados</h2><p>Dose utilizada (média ponderada pela área quando houver mais de uma operação) e quantidade total do dia</p></div></header>
      <div class="dia-produtos">${r.produtos.map((p) => `<div class="dia-prod"><b>${esc(nome.produto(p.produtoId))}</b><em class="dia-prod-camp">${esc(p.campanhaIds.map((c) => ds.campanhas.find((x) => x.id === c)?.nome ?? '—').join(' / '))} · em ${esc(fmtNum(p.area, 2))} ha</em><span>${esc(fmtNum(p.dose, p.unidade === 'mL/ha' || p.unidade === 'g/ha' ? 0 : 3))} ${esc(p.unidade)}</span><small>Total: ${p.quantidade ? `${esc(fmtNum(p.quantidade.valor, 2))} ${p.quantidade.unidade}` : '—'}${p.lotes.length ? ` · lote ${esc(p.lotes.join(', '))}` : ''}</small></div>`).join('') || '<p class="vazio-txt">Sem produtos no dia.</p>'}</div>
    </section>

    <div class="dia-dupla dia-pilha">
      <section class="cartao">
        <header class="cartao-cab"><div><h2 class="dia-tit">${icone('drone', 16)} Resumo operacional</h2></div></header>
        <div class="dia-drones">
          ${r.porAeronave.map((a) => `<div class="dia-drone"><span class="dia-ic">${icone('drone', 16)}</span><span class="dia-rot">${esc(nome.aeronave(a.aeronaveId))}</span><b>${esc(fmtNum(a.area, 2))}</b><small>ha · ${esc(fmtNum(produtividadeEfetiva(a.area, a.minEfetivo), 1))} ha/h efetivo</small></div>`).join('')}
          <div class="dia-drone total"><span class="dia-ic verde">${icone('area', 16)}</span><span class="dia-rot">Área total aplicada</span><b>${esc(fmtNum(r.areaDia, 2))}</b><small>ha · total das aeronaves</small></div>
          <div class="dia-drone acum"><span class="dia-ic">${icone('meta', 16)}</span><span class="dia-rot">${r.campanhas.length > 1 ? 'Acumulado das campanhas do dia' : 'Acumulado da campanha'}</span><b>${esc(fmtNum(r.acumuladoAteDia, 1))}</b><small>ha · até ${esc(fmtData(dia))}</small></div>
        </div>
        <div class="dia-tempos"><span title="Tempo em que pelo menos um drone estava aplicando; drones ao mesmo tempo contam uma vez">Efetivo da operação <b>${esc(formatarDuracao(r.minEfetivoOperacao))}</b></span><span title="Paradas registradas no relógio: drones parados ao mesmo tempo contam uma vez">Parado <b>${esc(formatarDuracao(r.minParadoOperacao))}</b></span>${r.porAeronave.length > 1 ? `<span class="muted">por drone (somado): efetivo ${esc(formatarDuracao(r.minEfetivoSoma))} · parado ${esc(formatarDuracao(r.minParadoSoma))}</span>` : ''}${r.impedidas ? `<span class="txt-critico">${r.impedidas} operação(ões) impedida(s) por clima</span>` : ''}</div>
      </section>
      <section class="cartao" data-dia-progresso>
        <header class="cartao-cab"><div><h2 class="dia-tit">${icone('meta', 16)} Progresso ${progs.length > 1 ? 'das campanhas' : 'da campanha'}</h2><p>${progs.length > 1 ? 'Uma linha por campanha · produtos diferentes não se somam · some quando a campanha termina' : esc(progs.map((x) => nome.campanha(x.campanhaId)).join(' · '))}</p></div></header>
        ${progs.length ? blocoProgresso(progs) : '<p class="vazio-txt">Sem campanha em andamento neste dia.</p>'}
      </section>
    </div>

    ${blocoTempoDrones(tempoPorDrone(ds, r.ops, dia, (op) => somaParadasMin(idx.paradasPorOp.get(op.id) ?? []), jornadaFrente), ds.metas.haHoraDrone)}

    <div class="dia-dupla inv dia-final">
      <section class="cartao dia-obs-sec" ${r.observacoes.length ? '' : 'data-vazio'}>
        <header class="cartao-cab"><div><h2 class="dia-tit">${icone('info', 16)} Observações</h2><p>Anomalias, ocorrências e avisos do dia</p></div>${podeGravar() && r.ops.length ? `<button class="btn btn-sec btn-peq" data-obs-nova data-sem-exportar>${icone('mais', 14)} Adicionar observação</button>` : ''}</header>
        ${r.observacoes.length ? `<ul class="dia-obs">${r.observacoes.map((o, i) => `<li><b>${esc(o.aeronave)}</b> ${esc(o.texto)}${podeGravar() ? `<span class="dia-obs-acoes" data-sem-exportar><button class="btn-icone" data-obs-editar="${i}" title="Editar observação" aria-label="Editar observação">${icone('config', 13)}</button><button class="btn-icone" data-obs-excluir="${i}" title="Excluir observação" aria-label="Excluir observação">${icone('lixo', 13)}</button></span>` : ''}</li>`).join('')}</ul>` : '<p class="vazio-txt">Sem observações digitadas neste dia.</p>'}
      </section>
      <section class="cartao dia-tl-sec">
        <header class="cartao-cab"><div><h2 class="dia-tit">${icone('historico', 16)} Linha do tempo</h2><p>Gerada das paradas registradas · abastecimentos omitidos${podeGravar() ? '<span class="dia-dica" data-sem-exportar> · toque num evento para editar ou excluir</span>' : ''}</p></div>${podeGravar() && r.ops.some((o) => o.status !== 'impedida_clima') ? `<button class="btn btn-sec btn-peq" data-ev-nova data-sem-exportar>${icone('mais', 14)} Adicionar parada</button>` : ''}</header>
        <div class="dia-tempo ${podeGravar() ? 'editavel' : ''}">${r.eventos.map((ev, i) => `<div class="ev ev-${ev.tipo} ${ev.climatico ? 'ev-clima' : ''}" ${podeGravar() && ev.tipo !== 'impedida' ? `data-ev-editar="${i}" role="button" tabindex="0" title="Editar ou excluir"` : ''}>${podeGravar() && ev.tipo !== 'impedida' ? `<span class="ev-editar" data-sem-exportar aria-hidden="true">${icone('config', 12)}</span>` : ''}<span class="ev-ic">${icone(ev.tipo === 'inicio' ? 'dir' : ev.tipo === 'fim' ? 'ok' : ev.tipo === 'retomada' ? 'restaurar' : ev.tipo === 'impedida' ? 'alerta' : 'parada', 15)}</span><b>${esc(ev.hora)}</b><small>${esc(ev.aeronave)}</small><span class="ev-txt">${esc(ev.texto)}</span></div>`).join('')}</div>
      </section>
    </div>`;

  host.innerHTML = `
    <section class="dia-cab">
      <div class="dia-cab-tit"><span class="dia-cab-ic">${icone('drone', 22)}</span><div><small>Relatórios · aplicação com drone</small><h1>Diário de aplicações</h1><p>Montado automaticamente a partir dos registros de operação</p></div></div>
      <div class="dia-cab-chips">
        <div class="dia-chip dia-data">
          <button class="btn-icone" data-nav="ant" aria-label="Dia anterior com operação" ${iDia === 0 ? 'disabled' : ''}>${icone('esq', 18)}</button>
          <label><small>Data</small><input type="date" data-k="dia" value="${esc(dia)}"></label>
          <button class="btn-icone" data-nav="prox" aria-label="Próximo dia com operação" ${iDia === datas.length - 1 ? 'disabled' : ''}>${icone('dir', 18)}</button>
        </div>
        <div class="dia-chip"><small>Campanha${progs.length > 1 ? 's' : ''}</small><b>${progs.map((x) => x.aplicouNoDia ? esc(nome.campanha(x.campanhaId)) : `<span class="dia-camp-sem" title="Em andamento, sem aplicação neste dia">${esc(nome.campanha(x.campanhaId))} <small>(sem aplicação)</small></span>`).join('<span class="dia-camp-sep"> · </span>') || esc(r.campanhas.map(nome.campanha).join(' · ') || '—')}</b></div>
        <div class="dia-chip"><small>Turno · líder</small><b>${esc(r.turnos.map(nome.turno).join(', ') || '—')}${r.lideres.length ? ` · ${esc(r.lideres.map(nome.colaborador).join(', '))}` : ''}</b></div>
      </div>
    </section>
    <div class="dia-barra">
      <span class="muted">${esc(diaSemana(dia))}, ${esc(fmtData(dia))}</span>
      <label class="f-campo"><span>Campanha</span><select data-k="campanhaId">${opt('', 'Todas', filtro.campanhaId)}${ds.campanhas.map((c) => opt(c.id, c.nome, filtro.campanhaId)).join('')}</select></label>
      <label class="f-campo"><span>Turno</span><select data-k="turnoId">${opt('', 'Todos', filtro.turnoId)}${ds.turnos.map((t) => opt(t.id, t.nome, filtro.turnoId)).join('')}</select></label>
      <label class="f-campo"><span>Líder</span><select data-k="liderId">${opt('', 'Todos', filtro.liderId)}${lideres.map((l) => opt(l.id, l.nome, filtro.liderId)).join('')}</select></label>
      <button class="btn btn-sec btn-peq" data-nav="ultimo">${icone('calendario', 15)} Último dia</button>
      <button class="btn btn-sec btn-peq" data-acao="imagem">${icone('camadas', 15)} Exportar imagem</button>
      <button class="btn btn-sec btn-peq" data-acao="pdf">${icone('relatorio', 15)} Exportar PDF</button>
      <button class="btn btn-sec btn-peq" data-acao="imprimir">${icone('relatorio', 15)} Imprimir</button>
      ${podeGravar() && estado.ds.operacoes.some((o) => o.data === dia) ? `<button class="btn btn-sec btn-peq btn-perigo-txt" data-turno-excluir>${icone('lixo', 15)} Excluir turno</button><button class="btn btn-sec btn-peq" data-turno-trocar>${icone('calendario', 15)} Editar turno</button>` : ''}
      ${botoesExportar()}
    </div>
    ${corpo}
    <p class="nota dia-nota">${estado.ds.origemBase === 'propria' ? '' : 'Dados fictícios (demonstração). '}Dia da operação = dia em que começou (aplicação noturna que passa da meia-noite conta no dia de início).</p>`;
}

/** Clima da estação meteorológica para cada operação do dia (só aparece se houver estação ligada). */
function estacaoDoDia(ops: Operacao[]): string {
  const ls = ops.map((op) => ({ op, c: contextoClima(estado.ds, op) })).filter((x) => x.c).sort((a, b) => a.op.horaInicio.localeCompare(b.op.horaInicio));
  if (!ls.length) return '';
  const f = (v: number | null, k = 1) => (v === null ? '—' : esc(fmtNum(v, k)));
  return `<section class="cartao" data-dia-estacao>
    <header class="cartao-cab"><div><h2 class="dia-tit">${icone('clima', 16)} Estação meteorológica</h2><p>"voo" = horas que cobrem a operação · "dia" = resumo diário (não é o horário do voo)</p></div><a class="btn btn-sec btn-peq" href="#/estacoes">Estações</a></header>
    <div class="tabela-rolagem"><table class="tabela tabela-simples"><thead><tr><th>Horário</th><th>Fazenda</th><th>Drone</th><th>Estação</th><th>Base</th><th class="dir">Chuva</th><th class="dir">T máx.</th><th class="dir">UR mín.</th><th class="dir">Rajada</th><th class="dir">ΔT pior</th><th>Alertas</th></tr></thead><tbody>
    ${ls.map(({ op, c }) => { const al = c!.alertas.filter((a) => a !== 'estação sem sensor de vento'); return `<tr><td>${esc(op.horaInicio)}–${esc(op.horaFim ?? '…')}</td><td>${esc(nome.fazenda(estado.ds.ordens.find((o) => o.id === op.osId)?.fazendaId ?? ''))}</td><td>${esc(nome.aeronave(op.aeronaveId))}</td><td>PIC ${esc(c!.estacao.pic)}</td><td>${c!.diario ? '<span class="selo selo-neutro">dia</span>' : '<span class="selo selo-info">voo</span>'}</td><td class="dir">${f(c!.chuva)} mm</td><td class="dir">${f(c!.tmax)} °C</td><td class="dir">${f(c!.urmin, 0)}%</td><td class="dir">${c!.estacao.temVento ? `${f(c!.rajada)} km/h` : 'sem sensor'}</td><td class="dir">${f(c!.deltaTPior)} °C</td><td>${al.map((a) => `<span class="selo selo-atencao">${esc(a)}</span>`).join(' ') || '<span class="selo selo-ok">ok</span>'}</td></tr>`; }).join('')}
    </tbody></table></div></section>`;
}

/** Editar / excluir uma observação digitada (vale para todos os voos do dia que têm o mesmo texto). */
async function acaoObservacao(host: HTMLElement, b: HTMLElement) {
  const o = obsAtuais[Number(b.dataset.obsEditar ?? b.dataset.obsExcluir)];
  if (!o) return;
  if (b.dataset.obsExcluir !== undefined) {
    if (!(await confirmar('Excluir observação', `Excluir esta observação do dia ${fmtData(dia)} (${o.aeronave})?\n\n"${o.texto}"`, 'Excluir'))) return;
    const erro = alterar((ds) => editarObservacao(ds, o.opIds, o.original ?? o.texto, null));
    if (erro) toast(erro, 'erro'); else { toast('Observação excluída.', 'ok'); desenhar(host); }
    return;
  }
  const m = abrirModal('Editar observação', `<p class="nota">${esc(fmtData(dia))} · ${esc(o.aeronave)}</p><label class="campo"><span>Observação</span><textarea data-obs-txt rows="5">${esc(o.original ?? o.texto)}</textarea></label><div data-obs-msg></div>`,
    { rodapeHTML: `<button class="btn btn-sec" data-fechar>Cancelar</button><button class="btn btn-pri" data-obs-ok>Salvar</button>` });
  m.el.querySelector('[data-obs-ok]')!.addEventListener('click', () => {
    const novo = (m.el.querySelector('[data-obs-txt]') as HTMLTextAreaElement).value;
    const erro = alterar((ds) => editarObservacao(ds, o.opIds, o.original ?? o.texto, novo));
    if (erro) { (m.el.querySelector('[data-obs-msg]') as HTMLElement).innerHTML = aviso('critico', esc(erro)); return; }
    m.fechar(); toast('Observação salva.', 'ok'); desenhar(host);
  });
}

const ROT_EV: Record<string, string> = { inicio: 'Início da aplicação', fim: 'Fim da aplicação', pausa: 'Parada', retomada: 'Retomada (fim da parada)' };
/** Editar / excluir um evento da linha do tempo (horário do voo ou parada), nos drones marcados. */
function editarEventoTela(host: HTMLElement, ev: import('../domain/diario').EventoLinhaTempo | undefined) {
  if (!ev) return;
  const ehParada = ev.tipo === 'pausa' || ev.tipo === 'retomada';
  const p0 = ev.refs[0]?.paradaId ? estado.ds.paradas.find((x) => x.id === ev.refs[0].paradaId) : undefined;
  const m = abrirModal(`Editar — ${ROT_EV[ev.tipo] ?? ev.tipo}`, `
    <p class="nota">${esc(fmtData(dia))} · ${esc(ev.hora)} · ${esc(ev.texto)}</p>
    <fieldset class="campo"><legend>Aplicar nos drones</legend>${ev.refs.map((r, i) => `<label class="chk"><input type="checkbox" data-ev-ref="${i}" checked> ${esc(r.aeronave)}</label>`).join('')}</fieldset>
    <div class="form-grade">
      <label class="campo"><span>${ev.tipo === 'retomada' ? 'Hora da retomada' : ev.tipo === 'pausa' ? 'Hora da parada' : ev.tipo === 'inicio' ? 'Hora de início' : 'Hora do fim'}</span><input type="time" data-ev-hora value="${esc(ev.hora)}"></label>
      ${ev.tipo === 'pausa' ? `<label class="campo"><span>Motivo</span><select data-ev-motivo>${MOTIVOS_PARADA.map((x) => `<option ${x === p0?.motivo ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      <label class="campo"><span>Observação da parada</span><input data-ev-obs value="${esc(p0?.observacoes ?? '')}"></label>` : ''}
    </div>
    <p class="nota">${ehParada ? 'Mudar o horário da parada ajusta o tempo efetivo do voo. <b>Excluir</b> remove a parada inteira (parada e retomada).' : 'Mudar o horário do voo ajusta a jornada e o tempo efetivo. <b>Excluir voo</b> apaga o voo inteiro dos drones marcados (área, horário e paradas).'}</p>
    <div data-ev-msg></div>`,
  { rodapeHTML: `<button class="btn btn-sec" data-fechar>Cancelar</button>${ehParada ? '<button class="btn btn-perigo" data-ev-excluir>Excluir parada</button>' : '<button class="btn btn-perigo" data-ev-excluir-voo>Excluir voo</button>'}<button class="btn btn-pri" data-ev-ok>Salvar</button>` });
  const refs = () => [...m.el.querySelectorAll<HTMLInputElement>('[data-ev-ref]:checked')].map((x) => ev.refs[Number(x.dataset.evRef)]);
  const msg = (t: string) => { (m.el.querySelector('[data-ev-msg]') as HTMLElement).innerHTML = aviso('critico', esc(t)); };
  m.el.querySelector('[data-ev-ok]')!.addEventListener('click', () => {
    const hora = (m.el.querySelector('[data-ev-hora]') as HTMLInputElement).value;
    const motivo = (m.el.querySelector('[data-ev-motivo]') as HTMLSelectElement | null)?.value as MotivoParada | undefined;
    const obs = (m.el.querySelector('[data-ev-obs]') as HTMLInputElement | null)?.value;
    const erro = alterar((ds) => editarEvento(ds, ev.tipo, refs(), { hora: hora !== ev.hora ? hora : undefined, motivo, observacoes: obs }));
    if (erro) { msg(erro); return; }
    m.fechar(); toast('Linha do tempo atualizada.', 'ok'); desenhar(host);
  });
  m.el.querySelector('[data-ev-excluir-voo]')?.addEventListener('click', () => {
    const rs = refs();
    if (!rs.length) { msg('Escolha ao menos um drone.'); return; }
    const ops = rs.map((r) => estado.ds.operacoes.find((o) => o.id === r.opId)).filter((o): o is Operacao => !!o);
    m.fechar();
    const c = abrirModal('Excluir voo', `
      <div class="aviso aviso-critico">${icone('alerta', 18)}<div>Vai apagar ${ops.length === 1 ? 'este voo' : `estes ${ops.length} voos`} com a área e as paradas:<ul>${ops.map((o) => `<li><b>${esc(nome.aeronave(o.aeronaveId))}</b> ${esc(o.horaInicio)}–${esc(o.horaFim ?? '…')} · ${esc(fmtHa(areaOperacao(o), 2))} · ${(estado.ds.paradas.filter((p) => p.operacaoId === o.id)).length} parada(s)</li>`).join('')}</ul>Fica guardado na auditoria e nas versões anteriores da nuvem.</div></div>
      <label class="campo"><span>Motivo da exclusão</span><textarea data-ev-mot rows="3" placeholder="Ex.: lançado em dobro"></textarea></label><div data-ev-msg2></div>`,
    { rodapeHTML: `<button class="btn btn-sec" data-fechar>Cancelar</button><button class="btn btn-perigo" data-ev-ok2>Excluir voo</button>` });
    c.el.querySelector('[data-ev-ok2]')!.addEventListener('click', () => {
      const erro = alterar((ds) => excluirVoos(ds, ops.map((o) => o.id), (c.el.querySelector('[data-ev-mot]') as HTMLTextAreaElement).value));
      if (erro) { (c.el.querySelector('[data-ev-msg2]') as HTMLElement).innerHTML = aviso('critico', esc(erro)); return; }
      c.fechar(); toast('Voo excluído (registrado na auditoria).', 'ok'); desenhar(host);
    });
  });
  m.el.querySelector('[data-ev-excluir]')?.addEventListener('click', async () => {
    if (!(await confirmar('Excluir parada', `Excluir a parada das ${ev.hora} (${ev.texto}) em ${refs().map((r) => r.aeronave).join(', ') || 'nenhum drone'}?`, 'Excluir'))) return;
    const erro = alterar((ds) => excluirEvento(ds, ev.tipo, refs()));
    if (erro) { msg(erro); return; }
    m.fechar(); toast('Parada excluída.', 'ok'); desenhar(host);
  });
}

/** Adicionar observação do dia: sobre os drones que operaram, ou sobre um drone que não operou (com o motivo). */
function novaObservacaoTela(host: HTMLElement) {
  const drones = [...new Set(opsAtuais.map((o) => o.aeronaveId))];
  if (!drones.length) return;
  const parados = estado.ds.aeronaves.filter((a) => !drones.includes(a.id) && a.status !== 'indisponivel');
  const m = abrirModal('Adicionar observação', `
    <p class="nota">${esc(fmtData(dia))} · a observação aparece no Diário, na imagem, no PDF e no Excel do dia.</p>
    <fieldset class="campo obs-tipo"><legend>Sobre</legend>
      <label class="chk"><input type="radio" name="obs-tipo" value="voou" checked> Drones que operaram</label>
      <label class="chk"><input type="radio" name="obs-tipo" value="parado" ${parados.length ? '' : 'disabled'}> Drone que não operou no dia${parados.length ? '' : ' <small class="muted">(todos os drones cadastrados voaram)</small>'}</label>
    </fieldset>
    <div data-obs-voou>
      <fieldset class="campo"><legend>Drones</legend>${drones.map((aid) => `<label class="chk"><input type="checkbox" data-no-drone="${esc(aid)}" checked> ${esc(nome.aeronave(aid))}</label>`).join('')}</fieldset>
      <label class="campo"><span>Observação</span><textarea data-no-txt rows="5" placeholder="Ex.: drone DR-01 perdeu sinal no talhão 12; falha de bico; área com obstáculo não mapeado…"></textarea></label>
    </div>
    <div data-obs-parado hidden>
      <div class="form-grade">
        <label class="campo"><span>Drone que não operou</span><select data-np-ac>${parados.map((a) => `<option value="${esc(a.id)}">${esc(a.identificacao)}${a.modelo ? ` · ${esc(a.modelo)}` : ''}</option>`).join('')}</select></label>
        <label class="campo"><span>Motivo</span><select data-np-mot><option value="">Escolha…</option>${MOTIVOS_NAO_OPEROU.map((x) => `<option>${esc(x)}</option>`).join('')}</select></label>
      </div>
      <label class="campo"><span>Detalhe (opcional)</span><textarea data-np-det rows="3" placeholder="Ex.: troca da bomba de calda, volta amanhã; piloto de folga…"></textarea></label>
      <p class="nota">Aparece nas Observações como <b>"DR-02 · Não operou — Manutenção: …"</b>.</p>
    </div>
    <div data-no-msg></div>`,
    { rodapeHTML: `<button class="btn btn-sec" data-fechar>Cancelar</button><button class="btn btn-pri" data-no-ok>Salvar observação</button>` });
  const tipo = () => (m.el.querySelector('input[name="obs-tipo"]:checked') as HTMLInputElement).value;
  m.el.querySelectorAll('input[name="obs-tipo"]').forEach((r) => r.addEventListener('change', () => {
    (m.el.querySelector('[data-obs-voou]') as HTMLElement).hidden = tipo() !== 'voou';
    (m.el.querySelector('[data-obs-parado]') as HTMLElement).hidden = tipo() !== 'parado';
  }));
  m.el.querySelector('[data-no-ok]')!.addEventListener('click', () => {
    const opIds = opsAtuais.map((o) => o.id);
    let erro: string | null;
    if (tipo() === 'parado') {
      const q = <T extends HTMLElement>(s: string) => m.el.querySelector(s) as T;
      erro = alterar((ds) => adicionarDroneNaoOperou(ds, opIds, q<HTMLSelectElement>('[data-np-ac]').value, q<HTMLSelectElement>('[data-np-mot]').value, q<HTMLTextAreaElement>('[data-np-det]').value));
    } else {
      const ids = [...m.el.querySelectorAll<HTMLInputElement>('[data-no-drone]')].filter((c) => c.checked).map((c) => c.dataset.noDrone!);
      const txt = (m.el.querySelector('[data-no-txt]') as HTMLTextAreaElement).value;
      erro = alterar((ds) => adicionarObservacao(ds, opIds, ids, txt));
    }
    if (erro) { (m.el.querySelector('[data-no-msg]') as HTMLElement).innerHTML = aviso('critico', esc(erro)); return; }
    m.fechar(); toast('Observação adicionada.', 'ok'); desenhar(host);
  });
}

/** Adicionar parada na linha do tempo: drones, hora, retomada (em branco = até o fim do voo), motivo e observação. */
function novaParadaTela(host: HTMLElement) {
  const ops = opsAtuais.filter((o) => o.status !== 'impedida_clima');
  const drones = [...new Set(ops.map((o) => o.aeronaveId))];
  if (!drones.length) return;
  const voos = (aid: string) => ops.filter((o) => o.aeronaveId === aid).map((o) => `${o.horaInicio}–${o.horaFim}`).join(', ');
  const m = abrirModal('Adicionar parada', `
    <p class="nota">${esc(fmtData(dia))} · a parada entra no voo do drone que passa pelo horário informado.</p>
    <fieldset class="campo"><legend>Drones</legend>${drones.map((aid) => `<label class="chk"><input type="checkbox" data-np-drone="${esc(aid)}" checked> ${esc(nome.aeronave(aid))} <small class="muted">(voo ${esc(voos(aid))})</small></label>`).join('')}</fieldset>
    <div class="form-grade">
      <label class="campo"><span>Hora da parada</span><input type="time" data-np-hora></label>
      <label class="campo"><span>Hora da retomada</span><input type="time" data-np-ret><small class="muted">Em branco = parou até o fim do voo (fim de tarefa, troca de turno…)</small></label>
      <label class="campo"><span>Motivo</span><select data-np-motivo>${MOTIVOS_PARADA.map((x) => `<option>${esc(x)}</option>`).join('')}</select></label>
      <label class="campo"><span>Observação</span><input data-np-obs placeholder="opcional"></label>
    </div>
    <p class="nota">O tempo da parada sai do tempo efetivo do voo. Abastecimento/reabastecimento entra nos totais, mas não aparece na linha do tempo.</p>
    <div data-np-msg></div>`,
  { rodapeHTML: `<button class="btn btn-sec" data-fechar>Cancelar</button><button class="btn btn-pri" data-np-ok>Adicionar</button>` });
  const q = <T extends HTMLElement>(s: string) => m.el.querySelector(s) as T;
  q<HTMLButtonElement>('[data-np-ok]').addEventListener('click', () => {
    const aids = [...m.el.querySelectorAll<HTMLInputElement>('[data-np-drone]:checked')].map((x) => x.dataset.npDrone!);
    const hora = q<HTMLInputElement>('[data-np-hora]').value;
    const v = voosNaHora(estado.ds, ops, aids, hora);
    const msg = (t: string) => { q<HTMLElement>('[data-np-msg]').innerHTML = aviso('critico', esc(t)); };
    if (v.erro) { msg(v.erro); return; }
    const erro = alterar((ds) => adicionarParada(ds, v.opIds, { hora, horaRetomada: q<HTMLInputElement>('[data-np-ret]').value || undefined, motivo: q<HTMLSelectElement>('[data-np-motivo]').value as MotivoParada, observacoes: q<HTMLInputElement>('[data-np-obs]').value, responsavel: responsavelAtual() }, novoId));
    if (erro) { msg(erro); return; }
    m.fechar(); toast('Parada adicionada.', 'ok'); desenhar(host);
  });
}

/** Editar um turno já lançado no dia: data, turno e líder (ex.: gravado como 1º turno, era o 2º; ou na data errada). */
function trocarTurnoTela(host: HTMLElement) {
  const ds = estado.ds;
  const turnos = [...new Set(ds.operacoes.filter((o) => o.data === dia).map((o) => o.turnoId ?? ''))];
  if (!turnos.length) return;
  const rot = (t: string) => (t ? nome.turno(t) : 'Sem turno');
  const ini = filtro.turnoId && turnos.includes(filtro.turnoId) ? filtro.turnoId : turnos[0];
  const resumo = (t: string) => { const c = conteudoTurnoDia(ds, dia, t); return `${c.ops.length} voo(s) · ${fmtHa(c.area, 2)}`; };
  const lideres = ds.colaboradores.filter((c) => c.ativo !== false);
  const m = abrirModal('Editar turno do dia', `
    <label class="campo"><span>Turno lançado em ${esc(fmtData(dia))}</span><select data-tt-de>${turnos.map((t) => `<option value="${esc(t)}" ${t === ini ? 'selected' : ''}>${esc(rot(t))} — ${esc(resumo(t))}</option>`).join('')}</select></label>
    <div class="grade-2">
      <label class="campo"><span>Data certa</span><input type="date" data-tt-data value="${esc(dia)}" max="${esc(hojeISO())}"></label>
      <label class="campo"><span>Turno certo</span><select data-tt-para>${ds.turnos.map((t) => `<option value="${esc(t.id)}" ${t.id === ini ? 'selected' : ''}>${esc(t.nome)} (${esc(t.horaInicio)}–${esc(t.horaFim)})</option>`).join('')}</select></label>
    </div>
    <label class="campo"><span>Líder</span><select data-tt-lider><option value="">Manter (ou o do turno, se trocar o turno)</option>${lideres.map((c) => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('')}</select></label>
    <label class="campo"><span>Motivo (opcional)</span><input data-tt-mot placeholder="Ex.: lançado no dia errado / era o 2º turno"></label>
    <p class="nota">Leva junto os voos, as paradas e o "turno sem aplicação" desse turno. Áreas, horários e observações ficam iguais. Fica no Histórico.</p>
    <div data-tt-msg></div>`,
  { rodapeHTML: `<button class="btn btn-sec" data-fechar>Cancelar</button><button class="btn btn-pri" data-tt-ok>Salvar</button>` });
  const q = <T extends HTMLElement>(sel: string) => m.el.querySelector(sel) as T;
  q<HTMLSelectElement>('[data-tt-de]').addEventListener('change', (e) => { q<HTMLSelectElement>('[data-tt-para]').value = (e.target as HTMLSelectElement).value; });
  q<HTMLButtonElement>('[data-tt-ok]').addEventListener('click', () => {
    const de = q<HTMLSelectElement>('[data-tt-de]').value, para = q<HTMLSelectElement>('[data-tt-para]').value, nova = q<HTMLInputElement>('[data-tt-data]').value;
    const erro = alterar((d) => editarTurnoDia(d, dia, de, { turnoId: para, liderId: q<HTMLSelectElement>('[data-tt-lider]').value, novaData: nova }, q<HTMLInputElement>('[data-tt-mot]').value));
    if (erro) { q<HTMLElement>('[data-tt-msg]').innerHTML = aviso('critico', esc(erro)); return; }
    m.fechar();
    toast(`Turno salvo${nova !== dia ? `: agora em ${fmtData(nova)}` : ''}${para !== de ? ` · ${nome.turno(para)}` : ''}.`, 'ok');
    if (filtro.turnoId === de) filtro.turnoId = para;
    if (nova && nova !== dia) dia = nova;
    desenhar(host);
  });
}

/** Excluir o turno inteiro do dia (voos, paradas e "turno sem aplicação") para refazer no Fechamento do dia. */
function excluirTurnoTela(host: HTMLElement) {
  const ds = estado.ds;
  const turnos = [...new Set(ds.operacoes.filter((o) => o.data === dia).map((o) => o.turnoId ?? ''))];
  if (!turnos.length) return;
  const rot = (t: string) => (t ? nome.turno(t) : 'Sem turno');
  const ini = filtro.turnoId && turnos.includes(filtro.turnoId) ? filtro.turnoId : turnos[0];
  const lista = (t: string) => {
    const c = conteudoTurnoDia(ds, dia, t);
    return `<div class="aviso aviso-critico">${icone('alerta', 18)}<div>Vai apagar do dia <b>${esc(fmtData(dia))}</b>, turno <b>${esc(rot(t))}</b>:
      <ul>${c.ops.map((o) => `<li><b>${esc(nome.aeronave(o.aeronaveId))}</b> ${esc(o.horaInicio)}–${esc(o.horaFim ?? '…')} · ${esc(nome.os(o.osId))} · ${esc(fmtHa(areaOperacao(o), 2))}</li>`).join('')}</ul>
      Total: <b>${c.ops.length} voo(s) · ${esc(fmtHa(c.area, 2))}</b> · ${c.paradas.length} parada(s)${c.diasParados.length ? ` · ${c.diasParados.length} registro(s) de turno sem aplicação` : ''}, com as observações desses voos. Os outros turnos do dia não mudam.</div></div>`;
  };
  const m = abrirModal('Excluir turno do dia', `
    <label class="campo"><span>Turno</span><select data-tx-turno>${turnos.map((t) => `<option value="${esc(t)}" ${t === ini ? 'selected' : ''}>${esc(rot(t))}</option>`).join('')}</select></label>
    <div data-tx-lista>${lista(ini)}</div>
    <label class="campo"><span>Motivo da exclusão</span><textarea data-tx-mot rows="2" placeholder="Ex.: ficha lançada errada, vou refazer"></textarea></label>
    <label class="chk"><input type="checkbox" data-tx-ok> Entendi: esses voos e hectares saem do acumulado até eu lançar de novo</label>
    <p class="nota">Fica guardado na auditoria e nas versões anteriores da nuvem. Depois, refaça em <b>Fechamento do dia</b>.</p>
    <div data-tx-msg></div>`,
  { rodapeHTML: `<button class="btn btn-sec" data-fechar>Cancelar</button><button class="btn btn-perigo" data-tx-excluir>Excluir turno</button>` });
  const q = <T extends HTMLElement>(sel: string) => m.el.querySelector(sel) as T;
  q<HTMLSelectElement>('[data-tx-turno]').addEventListener('change', (e) => { q<HTMLElement>('[data-tx-lista]').innerHTML = lista((e.target as HTMLSelectElement).value); });
  q<HTMLButtonElement>('[data-tx-excluir]').addEventListener('click', () => {
    const msg = (t: string) => { q<HTMLElement>('[data-tx-msg]').innerHTML = aviso('critico', esc(t)); };
    if (!q<HTMLInputElement>('[data-tx-ok]').checked) { msg('Marque a confirmação para excluir.'); return; }
    const t = q<HTMLSelectElement>('[data-tx-turno]').value;
    const erro = alterar((d) => excluirTurnoDia(d, dia, t, q<HTMLTextAreaElement>('[data-tx-mot]').value));
    if (erro) { msg(erro); return; }
    m.fechar(); toast(`Turno ${rot(t)} de ${fmtData(dia)} excluído. Refaça em Fechamento do dia.`, 'ok');
    const r = abrirModal('Turno excluído', `<p>O turno <b>${esc(rot(t))}</b> de <b>${esc(fmtData(dia))}</b> foi apagado. Quer lançar de novo agora?</p>`,
      { rodapeHTML: `<button class="btn btn-sec" data-fechar>Depois</button><a class="btn btn-pri" href="#/fechamento" data-tx-ir>Ir para Fechamento do dia</a>` });
    r.el.querySelector('[data-tx-ir]')!.addEventListener('click', () => r.fechar());
    desenhar(host);
  });
}

/** Progresso das campanhas até o dia: uma linha por campanha (barra, feito, falta, programado, dias e término
 *  no ritmo real). Campanhas sem aplicação no dia ficam recolhidas numa linha, quando outra aplicou. */
function blocoProgresso(progs: import('../domain/diario').ProgressoCampanhaDia[]): string {
  const camps = estado.ds.campanhas;
  const nomeRep = (id: string) => { const c = camps.find((x) => x.id === id); return !!c && camps.filter((x) => x.nome.trim().toLowerCase() === c.nome.trim().toLowerCase()).length > 1; };
  const desde = (id: string) => { const ini = camps.find((x) => x.id === id)?.inicio; return ini ? `OS de ${ini.slice(8, 10)}/${ini.slice(5, 7)}` : ''; };
  const calc = (x: import('../domain/diario').ProgressoCampanhaDia) => {
    const pct = safeDiv(x.acumuladoAteDia * 100, x.planejado);
    const restante = Math.max(0, x.planejado - x.acumuladoAteDia - x.obstaculos);
    const mapa = new Map(x.areaPorDia.map((d) => [d.data, d.area]));
    const prev = preverTermino(restante, intervaloDatas(x.areaPorDia[0]?.data ?? dia, dia).map((d) => mapa.get(d) ?? 0), dia);
    const termino = prev.concluida ? 'Concluída' : !x.acumuladoAteDia ? 'sem aplicação ainda' : prev.data ? fmtData(prev.data) : '—';
    const rep = nomeRep(x.campanhaId) ? desde(x.campanhaId) : '';
    return { pct, restante, termino, rep };
  };
  const linha = (x: import('../domain/diario').ProgressoCampanhaDia) => {
    const c = calc(x);
    const larg = Math.max(0, Math.min(100, c.pct ?? 0));
    const sub = [c.rep, x.aplicouNoDia ? `aplicou ${fmtNum(x.areaDia, 2)} ha no dia` : 'sem aplicação no dia'].filter(Boolean).join(' · ');
    return `<div class="pc-lin" data-camp="${esc(x.campanhaId)}">
      <div class="pc-nome"><b>${esc(nome.campanha(x.campanhaId))}</b><small class="${x.aplicouNoDia ? 'pc-aplicou' : ''}">${esc(sub)}</small></div>
      <div class="pc-conc"><span class="pc-barra"><i style="width:${larg}%"></i></span><b>${esc(fmtNum(c.pct, 0))}%</b></div>
      <span class="pc-num" data-rot="Feito">${esc(fmtHa(x.acumuladoAteDia, 1))}</span>
      <span class="pc-num" data-rot="Falta">${esc(fmtHa(c.restante, 1))}</span>
      <span class="pc-num" data-rot="Programado">${esc(fmtHa(x.planejado, 1))}</span>
      <span class="pc-num" data-rot="Dias">${x.diasOperacao}</span>
      <span class="pc-num pc-term" data-rot="Término">${esc(c.termino)}</span>
    </div>`;
  };
  const cab = `<div class="pc-lin pc-cab"><span>Campanha</span><span>Concluído</span><span class="pc-num">Feito</span><span class="pc-num">Falta</span><span class="pc-num">Programado</span><span class="pc-num">Dias</span><span class="pc-num" title="Previsão no ritmo real até este dia">Término</span></div>`;
  const comDia = progs.filter((x) => x.aplicouNoDia);
  const principais = comDia.length && comDia.length < progs.length ? comDia : progs;
  const outras = principais === progs ? [] : progs.filter((x) => !x.aplicouNoDia);
  const resumoOutras = outras.map((x) => { const c = calc(x); return `${nome.campanha(x.campanhaId)}${c.rep ? ` (${c.rep})` : ''} · ${fmtNum(c.pct, 0)}% · falta ${fmtHa(c.restante, 1)} · término ${c.termino}`; }).join(' | ');
  return `<div class="pc-tab">${cab}${principais.map(linha).join('')}</div>
    ${outras.length ? `<details class="pc-outras"><summary><b>+${outras.length} campanha${outras.length > 1 ? 's' : ''} sem aplicação no dia</b> · ${esc(resumoOutras)}</summary><div class="pc-tab">${outras.map(linha).join('')}</div></details>` : ''}
    <p class="pc-nota">Término = previsão no ritmo real da campanha até este dia.</p>`;
}

// ---------------- Para onde foi o tempo de cada drone ----------------
const durTdr = (min: number) => formatarDuracao(Math.round(min));
let ultimoTempos: TempoDrone[] = [];
function blocoTempoDrones(ts: TempoDrone[], meta: number): string {
  ultimoTempos = ts;
  if (!ts.length) return '';
  const edita = podeGravar();
  const algumVoo = ts.some((t) => t.vooMin !== null);
  const barra = (t: TempoDrone) => {
    const J = Math.max(1, t.jornadaMin);
    const parte = (cls: string, rot: string, min: number) => min > 0.5 ? `<div class="tdr-${cls}" style="width:${(min / J) * 100}%" title="${esc(rot)} ${esc(durTdr(min))}"><span><em>${esc(rot)} </em>${esc(durTdr(min).replace(/ /g, ''))}<em> · ${Math.round((min / J) * 100)}%</em></span></div>` : '';
    return t.vooMin === null
      ? parte('ef', 'Aplicando', t.efetivoMin) + parte('par', 'Paradas', t.paradoMin)
      : parte('ar', 'No ar', t.vooMin) + parte('chao', 'Chão', t.chaoMin ?? 0) + parte('par', 'Paradas', t.paradoMin);
  };
  const lin = (t: TempoDrone) => {
    const hahVoo = t.vooMin ? (t.areaVoo ?? t.area) / (t.vooMin / 60) : null;
    const pctMeta = hahVoo !== null && meta ? hahVoo / meta : null;
    return `<tr><td class="tdr-dr"><b>${esc(nome.aeronave(t.aeronaveId))}</b></td>
      <td class="dir">${hahVoo === null ? '—' : `<b class="${pctMeta !== null && pctMeta < 0.995 ? 'tdr-baixo' : 'tdr-ok'}">${esc(fmtNum(hahVoo, 2))}</b><small class="bloco ${pctMeta !== null && pctMeta < 0.995 ? 'tdr-baixo' : 'muted'}">${pctMeta !== null ? `${esc(fmtPct(pctMeta * 100, 0))} da meta` : ''}</small>`}</td>
      <td class="dir">${esc(fmtNum(t.efetivoMin ? t.area / (t.efetivoMin / 60) : null, 2))}</td>
      <td class="dir">${esc(fmtNum(t.jornadaMin ? t.area / (t.jornadaMin / 60) : null, 2))}</td>
      <td class="dir">${t.voos ?? '—'}</td>
      <td class="dir">${t.voos ? esc(fmtNum((t.areaVoo ?? t.area) / t.voos, 2)) : '—'}</td>
      <td class="dir">${t.voos && t.chaoMin !== null ? `${esc(fmtNum(t.chaoMin / t.voos, 1))} min` : '—'}</td>
      <td class="dir">${t.litros ? `${esc(fmtNum(t.litros / (t.areaVoo ?? t.area), 1))} L/ha` : '—'}</td>${edita ? `<td class="dir" data-sem-exportar><button class="btn btn-sec btn-peq" data-tdr-editar="${esc(t.aeronaveId)}" title="Corrigir horas no ar, voos, área e calda do app do drone neste dia">${icone('config', 14)} Editar</button></td>` : ''}</tr>`;
  };
  return `<section class="cartao tdr">
    <header class="cartao-cab"><div><h2 class="dia-tit">${icone('relogio', 16)} Para onde foi o tempo de cada drone</h2><p>Jornada do drone = no ar (app do drone) + no chão (abastecer, trocar bateria, manobrar sem aplicar) + paradas lançadas. No ar, voos e calda: do app do drone (ou do KML) — corrija em <b>Editar</b>; jornada e paradas: do fechamento e da linha do tempo.</p></div></header>
    <div class="tdr-barras">${ts.map((t) => `<div class="tdr-linha"><div class="tdr-nome"><b>${esc(nome.aeronave(t.aeronaveId))}</b><small>${esc(fmtNum(t.area, 2))} ha · jornada ${esc(durTdr(t.jornadaMin))}</small></div><div class="tdr-barra">${barra(t)}</div></div>`).join('')}</div>
    <div class="tdr-leg">${algumVoo ? '<span><i class="tdr-ar"></i>No ar</span><span><i class="tdr-chao"></i>No chão (sem parada lançada)</span>' : '<span><i class="tdr-ef"></i>Aplicando (inclui o tempo no chão)</span>'}<span><i class="tdr-par"></i>Paradas lançadas</span>${ts.some((t) => t.vooMin === null) ? '<span class="muted" data-sem-exportar>Sem horas em voo: lance em Aeronaves → Horas em voo (app do drone)</span>' : ''}</div>
    <div class="tabela-rolagem"><table class="tabela tabela-simples tdr-tab"><thead><tr><th>Drone</th><th class="dir">ha/h em voo<small class="bloco">meta ${esc(fmtNum(meta, 0))}</small></th><th class="dir">ha/h efetivo<small class="bloco">tempo de campo</small></th><th class="dir">ha/h da jornada</th><th class="dir">Voos</th><th class="dir">ha por voo</th><th class="dir">Chão por voo</th><th class="dir">Calda real</th>${podeGravar() ? '<th data-sem-exportar></th>' : ''}</tr></thead>
    <tbody>${ts.map(lin).join('')}</tbody></table></div>
  </section>`;
}

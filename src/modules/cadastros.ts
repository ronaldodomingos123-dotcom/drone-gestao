/** Telas de cadastro (Fase 1: leitura sobre os dados de demonstração; edição entra na Fase 2). */
import { desempenhoPor, filtrarOperacoes } from '../domain/analytics';
import { aplicacoes, aplicadoPorItem, areaObstaculo, areaOperacao, areaPlanejadaOS, chaveItem, formatarDuracao, percentualExecutado, quantidadeTotal, somaParadasMin } from '../domain/calc';
import type { Aeronave, Campanha, ClasseProduto, Colaborador, Fazenda, OrdemServico, Produto, Turno, Unidade } from '../domain/types';
import { alterar, estado, nome } from '../state';
import { podeGravar } from '../data/nuvem';
import { novoId } from '../data/repository';
import { conferirComLancamentos, gravarRegistroVoo, lerHoras, removerRegistroVoo, type RegistroVooApp } from '../domain/vooApp';
import { aviso, barraFiltros, cabecalhoPagina, seloAeronave, seloOS, seloOperacao, rotuloStatusOS } from '../ui/components';
import { abrirModal, confirmar, esc, fmtData, fmtHa, fmtNum, fmtPct, hojeISO, toast } from '../ui/dom';
import { icone } from '../ui/icons';
import { tabela } from '../ui/table';
import { abrirDetalheOperacao } from './aplicacoes';
import { acoesLinha, trocarClasseProduto } from './edicao';
import { ehGestor } from '../data/nuvem';
import { corrigirDose, dosesNaCampanha } from '../domain/corrigirDose';
import { numeroBR } from '../domain/importacao';
const novo = (entidade: string, rotulo: string, extra = '') => `<button class="btn btn-pri" data-novo="${entidade}" ${extra}>${icone('mais', 16)} ${rotulo}</button>`;

const notaFase2 = '';

function barraProgresso(pct: number | null) {
  const v = Math.max(0, Math.min(100, pct ?? 0));
  return `<div class="mini-prog" title="${esc(fmtPct(pct))}"><div style="width:${v}%" class="${(pct ?? 0) > 100.05 ? 'excesso' : ''}"></div></div><small>${esc(fmtPct(pct, 0))}</small>`;
}

// ---------------- Ordens de serviço ----------------
export function renderOrdens(raiz: HTMLElement) {
  raiz.innerHTML = `${cabecalhoPagina('Ordens de serviço', 'Do pedido à execução: área planejada por talhão, calda prevista e andamento.', `<a class="btn btn-sec" href="#/relatorios/sequencia">${icone('camadas', 16)} Sequência / importar</a>${novo('ordem', 'Nova OS')}`)}${notaFase2}
    <div id="os-filtros"></div><section class="cartao"><div id="os-tab"></div></section>`;
  const host = raiz.querySelector('#os-tab') as HTMLElement;
  const desenhar = () => {
    const { ds, filtros } = estado;
    const apl = aplicadoPorItem(aplicacoes(ds));
    const aplOS = (o: OrdemServico) => o.itens.reduce((s, i) => s + (apl.get(chaveItem(o.id, i.talhaoId)) ?? 0), 0);
    const lista = ds.ordens.filter((o) => (!filtros.campanhaId || o.campanhaId === filtros.campanhaId) && (!filtros.unidadeId || o.unidadeId === filtros.unidadeId) && (!filtros.fazendaId || o.fazendaId === filtros.fazendaId));
    tabela<OrdemServico>(host, lista, [
      { id: 'num', titulo: 'OS', valor: (o) => o.numero, render: (o) => `<b>${esc(o.numero)}</b><small class="bloco">${esc(nome.campanha(o.campanhaId))}</small>` },
      { id: 'faz', titulo: 'Fazenda', valor: (o) => nome.fazenda(o.fazendaId), render: (o) => `${esc(nome.fazenda(o.fazendaId))}<small class="bloco">${esc(nome.unidade(o.unidadeId))}</small>` },
      { id: 'tipo', titulo: 'Tipo', valor: (o) => o.tipo, secundaria: true },
      { id: 'em', titulo: 'Emissão', valor: (o) => o.emissao, render: (o) => esc(fmtData(o.emissao)), secundaria: true },
      { id: 'plan', titulo: 'Planejada', alinhar: 'dir', valor: (o) => areaPlanejadaOS(o), render: (o) => `${esc(fmtHa(areaPlanejadaOS(o), 1))}<small class="bloco">${o.itens.length} talhões</small>` },
      { id: 'apl', titulo: 'Aplicada', alinhar: 'dir', valor: (o) => aplOS(o), render: (o) => esc(fmtHa(aplOS(o), 1)) },
      { id: 'pct', titulo: 'Execução', valor: (o) => percentualExecutado(aplOS(o), areaPlanejadaOS(o)), render: (o) => barraProgresso(percentualExecutado(aplOS(o), areaPlanejadaOS(o))) },
      { id: 'st', titulo: 'Status', valor: (o) => rotuloStatusOS(o.status), render: (o) => seloOS(o.status) + (o.concluidaManual ? ' <small class="bloco">manual</small>' : '') },
      { id: 'ac', titulo: '', valor: () => null, render: (o) => acoesLinha('ordem', o.id) },
    ], { aoClicar: detalheOS, placeholderBusca: 'Buscar OS, fazenda, campanha…', ordemInicial: { coluna: 'num', dir: 'asc' } });
  };
  barraFiltros(raiz.querySelector('#os-filtros') as HTMLElement, desenhar, ['campanhaId', 'unidadeId', 'fazendaId']);
  desenhar();
}

function detalheOS(o: OrdemServico) {
  const { ds } = estado;
  const apl = aplicadoPorItem(aplicacoes(ds));
  const ops = ds.operacoes.filter((x) => x.osId === o.id).sort((a, b) => a.data.localeCompare(b.data));
  const plan = areaPlanejadaOS(o);
  const aplicada = o.itens.reduce((s, i) => s + (apl.get(chaveItem(o.id, i.talhaoId)) ?? 0), 0);
  abrirModal(`${o.numero} · ${nome.fazenda(o.fazendaId)}`, `
    <div class="pag-acoes modal-acoes"><button class="btn btn-sec btn-peq" data-editar="ordem" data-id="${esc(o.id)}">${icone('config', 14)} Editar</button>${o.status !== 'cancelada' ? `<button class="btn btn-sec btn-peq" data-lancar-aplicado="${esc(o.id)}">${icone('area', 14)} Lançar aplicado</button>` : ''}<a class="btn btn-sec btn-peq" href="#/auditoria?os=${esc(o.id)}">${icone('historico', 14)} Rastrear</a>${o.status !== 'cancelada' ? `<button class="btn btn-sec btn-peq" data-concluir-os="${esc(o.id)}">${icone('ok', 14)} ${o.concluidaManual || o.status === 'concluida' ? 'Reabrir' : 'Concluir manualmente'}</button>` : ''}${o.status !== 'cancelada' && !ds.operacoes.some((x) => x.osId === o.id) ? `<button class="btn btn-sec btn-peq" data-cancelar-os="${esc(o.id)}">${icone('fechar', 14)} Cancelar OS</button>` : ''}</div>
    ${o.observacoes ? aviso('atencao', esc(o.observacoes)) : ''}
    <div class="chips-info"><span>Status ${seloOS(o.status)}</span><span>Campanha <b>${esc(nome.campanha(o.campanhaId))}</b></span><span>Tipo <b>${esc(o.tipo)}</b></span><span>Emissão <b>${esc(fmtData(o.emissao))}</b></span></div>
    <div class="chips-info"><span>Planejada <b>${esc(fmtHa(plan))}</b></span><span>Aplicada <b>${esc(fmtHa(aplicada))}</b></span><span>${o.concluidaManual ? 'Obstáculo' : 'Restante'} <b class="${plan - aplicada < -0.01 ? 'txt-critico' : ''}">${esc(fmtHa(plan - aplicada))}</b></span><span>Execução <b>${esc(fmtPct(percentualExecutado(aplicada, plan)))}</b></span></div>
    <h3 class="sec-tit">Calda prevista</h3>
    <p>${o.calda.tratamento ? `<b>${esc(o.calda.tratamento)}</b> · ` : ''}Taxa de aplicação: <b>${esc(fmtNum(o.calda.volumeLHa, 1))} L/ha</b> · ${o.calda.produtos.map((p) => `${esc(nome.produto(p.produtoId))} <b>${esc(fmtNum(p.dosePlanejada, 3))} ${esc(p.unidade)}</b>`).join(' · ')}</p>
    <h3 class="sec-tit">Talhões</h3>
    <div class="tabela-rolagem"><table class="tabela tabela-simples"><thead><tr><th>Zona</th><th>Talhão</th><th class="dir">Programado</th><th class="dir">Desc. previsto</th><th class="dir">Aplicado</th><th class="dir">${o.concluidaManual ? 'Obstáculo' : 'Saldo'}</th><th>Execução</th></tr></thead><tbody>
    ${o.itens.map((it) => { const t = estado.ds.talhoes.find((x) => x.id === it.talhaoId); const a = apl.get(chaveItem(o.id, it.talhaoId)) ?? 0; const pc = percentualExecutado(a, it.areaPlanejadaHa); return `<tr><td>${esc(t?.zona ?? '—')}</td><td>${esc(t?.codigo ?? '—')}</td><td class="dir">${esc(fmtNum(it.areaPlanejadaHa, 2))}</td><td class="dir">${it.naoAplicadoHa ? esc(fmtNum(it.naoAplicadoHa, 2)) : '—'}</td><td class="dir"><b>${esc(fmtNum(a, 2))}</b></td><td class="dir ${it.areaPlanejadaHa - a < -0.01 ? 'txt-critico' : ''}">${esc(fmtNum(it.areaPlanejadaHa - a, 2))}</td><td>${barraProgresso(pc)}</td></tr>`; }).join('')}
    </tbody><tfoot><tr><td></td><td>${o.itens.length} talhão(ões)</td><td class="dir">${esc(fmtNum(plan, 2))}</td><td class="dir">${esc(fmtNum(o.itens.reduce((s2, i) => s2 + (i.naoAplicadoHa ?? 0), 0), 2))}</td><td class="dir"><b>${esc(fmtNum(aplicada, 2))}</b></td><td class="dir">${esc(fmtNum(plan - aplicada, 2))}</td><td></td></tr></tfoot></table></div>
    <h3 class="sec-tit">Operações vinculadas (${ops.length})</h3>
    <div class="lista-ops">${ops.map((op) => `<button class="op-linha" data-op="${esc(op.id)}"><span class="op-data">${esc(fmtData(op.data))}<small>${esc(op.horaInicio)}</small></span><span class="op-info"><b>${esc(nome.aeronave(op.aeronaveId))} · ${esc(nome.colaborador(op.pilotoId))}</b><small>${op.itens.length} talhão(ões)</small></span><span class="op-area">${esc(fmtHa(areaOperacao(op), 1))}</span><span class="op-status">${seloOperacao(op.status)}</span></button>`).join('') || '<p class="vazio-txt">Nenhuma operação registrada para esta OS.</p>'}</div>`, { largura: 'lg' }).el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-op]') as HTMLElement | null;
    if (b) { const op = ds.operacoes.find((x) => x.id === b.dataset.op); if (op) abrirDetalheOperacao(op); }
  });
}

// ---------------- Aeronaves ----------------
export function renderAeronaves(raiz: HTMLElement) {
  const { ds, idx } = estado;
  raiz.innerHTML = `${cabecalhoPagina('Aeronaves e equipamentos', 'Situação atual, utilização e ocorrências por aeronave.', novo('aeronave', 'Nova aeronave'))}
    ${aviso('info', 'Horas e áreas vêm dos registros de operação do sistema. <b>Não há integração com telemetria do fabricante, RTK ou NTRIP</b> — essas integrações exigem estudo, documentação e autorização próprios.')}
    <div class="grade-cartoes" id="ac-grade"></div>
    <section class="cartao" id="ac-voo-app"></section>`;
  desenharVooApp(raiz.querySelector('#ac-voo-app') as HTMLElement);
  const grade = raiz.querySelector('#ac-grade') as HTMLElement;
  grade.innerHTML = ds.aeronaves.map((a) => {
    const ops = ds.operacoes.filter((o) => o.aeronaveId === a.id);
    const area = ops.reduce((s, o) => s + areaOperacao(o), 0);
    const minEf = ops.reduce((s, o) => s + o.tempoEfetivoMin, 0);
    const ocorr = ops.flatMap((o) => idx.paradasPorOp.get(o.id) ?? []).filter((p) => p.motivo === 'Manutenção' || p.motivo === 'Falha de equipamento');
    const ultima = ops.reduce((m, o) => (o.data > m ? o.data : m), '');
    return `<button class="cartao cartao-ac" data-ac="${esc(a.id)}">
      <div class="ac-topo"><span class="ac-ico">${icone('drone', 22)}</span><div><b>${esc(a.identificacao)}</b><small>${esc(a.modelo)} · ${esc(a.numeroSerie)}</small></div>${seloAeronave(a.status)}</div>
      <div class="ac-metricas">
        <div><span>Área aplicada</span><b>${esc(fmtHa(area, 1))}</b></div>
        <div><span>Tempo efetivo</span><b>${esc(formatarDuracao(minEf))}</b></div>
        <div><span>Operações</span><b>${ops.length}</b></div>
        <div><span>Ocorrências</span><b>${ocorr.length}</b></div>
      </div>
      <div class="ac-rodape"><span>${esc(nome.unidade(a.unidadeId))}</span><span>Último uso: ${esc(fmtData(ultima || null))}</span></div>
    </button>`;
  }).join('');
  grade.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-ac]') as HTMLElement | null;
    if (b) detalheAeronave(ds.aeronaves.find((a) => a.id === b.dataset.ac)!);
  });
}

function detalheAeronave(a: Aeronave) {
  const { ds, idx } = estado;
  const ops = ds.operacoes.filter((o) => o.aeronaveId === a.id).sort((x, y) => y.data.localeCompare(x.data));
  const minEf = ops.reduce((s, o) => s + o.tempoEfetivoMin, 0);
  const ocorr = ops.flatMap((o) => (idx.paradasPorOp.get(o.id) ?? []).map((p) => ({ p, o }))).filter(({ p }) => p.motivo === 'Manutenção' || p.motivo === 'Falha de equipamento');
  const m = abrirModal(`${a.identificacao} · ${a.modelo}`, `
    <div class="pag-acoes modal-acoes"><button class="btn btn-sec btn-peq" data-editar="aeronave" data-id="${esc(a.id)}">${icone('config', 14)} Editar</button><button class="btn btn-sec btn-peq" data-excluir="aeronave" data-id="${esc(a.id)}">${icone('lixo', 14)} Excluir / inativar</button></div>
    <div class="chips-info"><span>Status ${seloAeronave(a.status)}</span><span>Nº de série <b>${esc(a.numeroSerie)}</b></span><span>Unidade <b>${esc(nome.unidade(a.unidadeId))}</b></span></div>
    <div class="chips-info"><span>Horas anteriores (cadastro) <b>${esc(fmtNum(a.horasAnteriores, 1))} h</b></span><span>Horas efetivas registradas <b>${esc(fmtNum(minEf / 60, 1))} h</b></span><span>Total <b>${esc(fmtNum(a.horasAnteriores + minEf / 60, 1))} h</b></span></div>
    <h3 class="sec-tit">Ocorrências (manutenção e falhas) — ${ocorr.length}</h3>
    <div class="tabela-rolagem"><table class="tabela tabela-simples"><thead><tr><th>Data</th><th>Motivo</th><th class="dir">Duração</th><th>Fazenda</th></tr></thead><tbody>
    ${ocorr.map(({ p, o }) => `<tr><td>${esc(fmtData(p.inicio))}</td><td>${esc(p.motivo)}</td><td class="dir">${esc(formatarDuracao(somaParadasMin([p])))}</td><td>${esc(nome.fazenda(idx.os.get(o.osId)?.fazendaId ?? ''))}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Sem ocorrências registradas.</td></tr>'}
    </tbody></table></div>
    ${aviso('info', 'Histórico de manutenção preventiva (planos, peças, horas por componente) é um cadastro próprio previsto para a Fase 2.')}
    <h3 class="sec-tit">Histórico de utilização (${ops.length})</h3>
    <div class="lista-ops">${ops.slice(0, 30).map((op) => `<button class="op-linha" data-op="${esc(op.id)}"><span class="op-data">${esc(fmtData(op.data))}<small>${esc(op.horaInicio)}</small></span><span class="op-info"><b>${esc(nome.fazenda(idx.os.get(op.osId)?.fazendaId ?? ''))}</b><small>${esc(nome.os(op.osId))} · ${esc(nome.colaborador(op.pilotoId))}</small></span><span class="op-area">${esc(fmtHa(areaOperacao(op), 1))}</span><span class="op-status">${seloOperacao(op.status)}</span></button>`).join('') || '<p class="vazio-txt">Sem operações registradas.</p>'}</div>`, { largura: 'lg' });
  m.el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-op]') as HTMLElement | null;
    if (b) { const op = ds.operacoes.find((x) => x.id === b.dataset.op); if (op) abrirDetalheOperacao(op); }
  });
}

// ---------------- Pilotos e colaboradores ----------------
export function renderColaboradores(raiz: HTMLElement) {
  raiz.innerHTML = `${cabecalhoPagina('Pilotos e colaboradores', 'Equipe de campo e desempenho dos operadores no período filtrado.', novo('colaborador', 'Novo colaborador'))}${notaFase2}<div id="col-filtros"></div><section class="cartao"><div id="col-tab"></div></section>`;
  const host = raiz.querySelector('#col-tab') as HTMLElement;
  const desenhar = () => {
    const { ds, idx, filtros } = estado;
    const ops = filtrarOperacoes(ds, filtros, idx).filter((o) => o.status !== 'impedida_clima');
    const desemp = new Map(desempenhoPor(ops, idx, 'pilotoId', nome.colaborador).map((d) => [d.id, d]));
    const comoAux = (id: string) => ops.filter((o) => o.auxiliarIds.includes(id)).length;
    const comoLider = (id: string) => ops.filter((o) => o.liderId === id).length;
    const qtd = (c: Colaborador) => (c.funcao === 'Piloto' ? desemp.get(c.id)?.ops ?? 0 : c.funcao === 'Líder de turno' ? comoLider(c.id) : comoAux(c.id));
    const rotQtd = (c: Colaborador) => (c.funcao === 'Piloto' ? String(qtd(c)) : c.funcao === 'Líder de turno' ? `${qtd(c)} (líder)` : `${qtd(c)} (apoio)`);
    tabela<Colaborador>(host, ds.colaboradores.filter((c) => !filtros.unidadeId || c.unidadeId === filtros.unidadeId), [
      { id: 'nome', titulo: 'Nome', valor: (c) => c.nome, render: (c) => `<b>${esc(c.nome)}</b><small class="bloco">${esc(c.funcao)}</small>` },
      { id: 'un', titulo: 'Unidade', valor: (c) => nome.unidade(c.unidadeId), secundaria: true },
      { id: 'ops', titulo: 'Operações', alinhar: 'dir', valor: qtd, render: (c) => esc(rotQtd(c)) },
      { id: 'area', titulo: 'Área como operador', alinhar: 'dir', valor: (c) => desemp.get(c.id)?.area ?? null, render: (c) => esc(c.funcao === 'Piloto' ? fmtHa(desemp.get(c.id)?.area ?? 0, 1) : '—') },
      { id: 'ef', titulo: 'ha/h efetivo', alinhar: 'dir', valor: (c) => desemp.get(c.id)?.prodEfetiva ?? null, render: (c) => esc(fmtNum(desemp.get(c.id)?.prodEfetiva ?? null, 2)) },
      { id: 'op', titulo: 'ha/h c/ paradas', alinhar: 'dir', secundaria: true, valor: (c) => desemp.get(c.id)?.prodOperacional ?? null, render: (c) => esc(fmtNum(desemp.get(c.id)?.prodOperacional ?? null, 2)) },
      { id: 'at', titulo: 'Situação', valor: (c) => (c.ativo ? 'Ativo' : 'Inativo'), render: (c) => `<span class="selo ${c.ativo ? 'selo-ok' : 'selo-apagado'}">${c.ativo ? 'Ativo' : 'Inativo'}</span>`, secundaria: true },
      { id: 'ac', titulo: '', valor: () => null, render: (c) => acoesLinha('colaborador', c.id) },
    ], { ordemInicial: { coluna: 'area', dir: 'desc' } });
  };
  barraFiltros(raiz.querySelector('#col-filtros') as HTMLElement, desenhar, ['de', 'ate', 'campanhaId', 'unidadeId']);
  desenhar();
}

// ---------------- Fazendas e talhões ----------------
export function renderFazendas(raiz: HTMLElement) {
  const { ds } = estado;
  raiz.innerHTML = `${cabecalhoPagina('Fazendas e talhões', 'Base de localização: (unidade/empresa, opcional) → fazenda → talhão. O talhão é a unidade de controle de área.', `<button class="btn btn-sec" data-importar-talhoes>${icone('camadas', 16)} Importar talhões</button><button class="btn btn-sec" data-importar-mapa>${icone('rota', 16)} Importar mapa de talhões (KML)</button>${novo('fazenda', 'Nova fazenda')}`)}${notaFase2}
    <section class="cartao"><header class="cartao-cab"><div><h2>Unidades / empresas <small class="muted">(opcional)</small></h2><p>Agrupam fazendas, aeronaves e equipes. Não é obrigatório: fazendas podem ficar sem unidade.</p></div>${novo('unidade', 'Nova unidade / empresa').replace('btn-pri', 'btn-sec btn-peq')}</header><div id="un-tab"></div></section>
    <section class="cartao"><header class="cartao-cab"><div><h2>Fazendas</h2><p>Clique para ver os talhões</p></div></header><div id="fz-tab"></div></section>`;
  tabela<Unidade>(raiz.querySelector('#un-tab') as HTMLElement, ds.unidades, [
    { id: 'cod', titulo: 'Código', valor: (u) => u.codigo },
    { id: 'nome', titulo: 'Unidade', valor: (u) => u.nome, render: (u) => `<b>${esc(u.nome)}</b><small class="bloco">${esc(u.municipio)}</small>` },
    { id: 'faz', titulo: 'Fazendas', alinhar: 'dir', valor: (u) => ds.fazendas.filter((f) => f.unidadeId === u.id).length },
    { id: 'tal', titulo: 'Área total', alinhar: 'dir', valor: (u) => ds.talhoes.filter((t) => ds.fazendas.find((f) => f.id === t.fazendaId)?.unidadeId === u.id).reduce((a, t) => a + t.areaHa, 0), render: (u) => esc(fmtHa(ds.talhoes.filter((t) => ds.fazendas.find((f) => f.id === t.fazendaId)?.unidadeId === u.id).reduce((a, t) => a + t.areaHa, 0), 1)) },
    { id: 'ac', titulo: 'Aeronaves', alinhar: 'dir', valor: (u) => ds.aeronaves.filter((a) => a.unidadeId === u.id).length, secundaria: true },
    { id: 'acoes', titulo: '', valor: () => null, render: (u) => acoesLinha('unidade', u.id) },
  ], { porPagina: 10, vazio: 'Nenhuma unidade/empresa cadastrada (opcional).' });
  const apl = aplicadoPorItem(aplicacoes(ds));
  const aplFaz = (f: Fazenda) => ds.ordens.filter((o) => o.fazendaId === f.id && o.status !== 'cancelada').reduce((s, o) => s + o.itens.reduce((a, i) => a + (apl.get(chaveItem(o.id, i.talhaoId)) ?? 0), 0), 0);
  const ts = (f: Fazenda) => ds.talhoes.filter((t) => t.fazendaId === f.id);
  tabela<Fazenda>(raiz.querySelector('#fz-tab') as HTMLElement, ds.fazendas, [
    { id: 'cod', titulo: 'Nº', valor: (f) => f.codigo, render: (f) => `<b>${esc(f.codigo)}</b>` },
    { id: 'nome', titulo: 'Fazenda', valor: (f) => f.nome, render: (f) => `${esc(f.nome)}<small class="bloco">${esc(f.municipio)}</small>` },
    { id: 'un', titulo: 'Unidade', valor: (f) => nome.unidade(f.unidadeId), secundaria: true },
    { id: 'tal', titulo: 'Talhões', alinhar: 'dir', valor: (f) => ts(f).length },
    { id: 'area', titulo: 'Área total', alinhar: 'dir', valor: (f) => ts(f).reduce((s, t) => s + t.areaHa, 0), render: (f) => esc(fmtHa(ts(f).reduce((s, t) => s + t.areaHa, 0), 1)) },
    { id: 'apl', titulo: 'Aplicada (todas as OS)', alinhar: 'dir', valor: aplFaz, render: (f) => esc(fmtHa(aplFaz(f), 1)), secundaria: true },
    { id: 'acoes', titulo: '', valor: () => null, render: (f) => acoesLinha('fazenda', f.id) },
  ], {
    vazio: 'Nenhuma fazenda. Cadastre, importe a sequência (Relatórios → Sequência) ou importe talhões.',
    aoClicar: (f) => abrirModal(`${f.codigo} · ${f.nome}`, `<div class="pag-acoes modal-acoes"><button class="btn btn-sec btn-peq" data-novo="talhao" data-fazenda="${esc(f.id)}">${icone('mais', 14)} Novo talhão</button><button class="btn btn-sec btn-peq" data-editar="fazenda" data-id="${esc(f.id)}">${icone('config', 14)} Editar fazenda</button></div>
      <div class="tabela-rolagem"><table class="tabela tabela-simples"><thead><tr><th>Talhão</th><th class="dir">Área</th><th>OS vinculadas</th><th></th></tr></thead><tbody>${ts(f).map((t) => `<tr><td>${esc(t.codigo)}${t.geral ? ' <small class="muted">(geral, da importação)</small>' : ''}</td><td class="dir">${esc(fmtHa(t.areaHa))}</td><td>${esc(ds.ordens.filter((o) => o.itens.some((i) => i.talhaoId === t.id)).map((o) => o.numero).join(', ') || '—')}</td><td class="dir">${acoesLinha('talhao', t.id)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Sem talhões cadastrados.</td></tr>'}</tbody></table></div>`, { largura: 'md' }),
    rodape: (fl) => `<tr><td></td><td>Total</td><td class="sec"></td><td class="dir">${fl.reduce((s, f) => s + ts(f).length, 0)}</td><td class="dir"><b>${esc(fmtHa(fl.reduce((s, f) => s + ts(f).reduce((a, t) => a + t.areaHa, 0), 0), 1))}</b></td><td class="sec"></td></tr>`,
  });
}

// ---------------- Turnos e líderes ----------------
export function renderTurnos(raiz: HTMLElement) {
  raiz.innerHTML = `${cabecalhoPagina('Turnos e líderes', 'Turnos de trabalho, líder responsável e desempenho de cada turno no período filtrado.', novo('turno', 'Novo turno'))}${notaFase2}
    ${aviso('info', 'Cada operação registra o <b>turno</b> e o <b>líder do turno</b> que respondeu por ela. O líder padrão vem do cadastro do turno e pode ser trocado no registro em caso de substituição.')}
    <div id="tn-filtros"></div><section class="cartao"><div id="tn-tab"></div></section>
    <section class="cartao"><header class="cartao-cab"><div><h2>Desempenho por líder</h2><p>Operações em que o colaborador respondeu como líder do turno</p></div></header><div id="ld-tab"></div></section>`;
  const desenhar = () => {
    const { ds, idx, filtros } = estado;
    const ops = filtrarOperacoes(ds, { ...filtros, turnoId: '', liderId: '' }, idx);
    const comArea = ops.filter((o) => o.status !== 'impedida_clima');
    const porTurno = new Map(desempenhoPor(comArea, idx, 'turnoId', nome.turno).map((d) => [d.id, d]));
    const impedidas = (campo: 'turnoId' | 'liderId', id: string) => ops.filter((o) => o[campo] === id && o.status === 'impedida_clima').length;
    const parado = (campo: 'turnoId' | 'liderId', id: string) => ops.filter((o) => o[campo] === id).reduce((s, o) => s + somaParadasMin(idx.paradasPorOp.get(o.id) ?? []), 0);
    tabela<Turno>(raiz.querySelector('#tn-tab') as HTMLElement, ds.turnos, [
      { id: 'nome', titulo: 'Turno', valor: (t) => t.nome, render: (t) => `<b>${esc(t.nome)}</b><small class="bloco">${esc(t.periodo)} · ${esc(t.horaInicio)}–${esc(t.horaFim)}</small>` },
      { id: 'lider', titulo: 'Líder padrão', valor: (t) => nome.colaborador(t.liderId) },
      { id: 'ops', titulo: 'Operações', alinhar: 'dir', valor: (t) => porTurno.get(t.id)?.ops ?? 0, render: (t) => esc(`${porTurno.get(t.id)?.ops ?? 0}${impedidas('turnoId', t.id) ? ` + ${impedidas('turnoId', t.id)} impedidas` : ''}`) },
      { id: 'area', titulo: 'Área aplicada', alinhar: 'dir', valor: (t) => porTurno.get(t.id)?.area ?? 0, render: (t) => `<b>${esc(fmtHa(porTurno.get(t.id)?.area ?? 0, 1))}</b>` },
      { id: 'ef', titulo: 'ha/h efetivo', alinhar: 'dir', valor: (t) => porTurno.get(t.id)?.prodEfetiva ?? null, render: (t) => esc(fmtNum(porTurno.get(t.id)?.prodEfetiva ?? null, 2)) },
      { id: 'op', titulo: 'ha/h c/ paradas', alinhar: 'dir', valor: (t) => porTurno.get(t.id)?.prodOperacional ?? null, render: (t) => esc(fmtNum(porTurno.get(t.id)?.prodOperacional ?? null, 2)), secundaria: true },
      { id: 'par', titulo: 'Tempo parado', alinhar: 'dir', valor: (t) => parado('turnoId', t.id), render: (t) => esc(formatarDuracao(parado('turnoId', t.id))), secundaria: true },
      { id: 'at', titulo: 'Situação', valor: (t) => (t.ativo ? 'Ativo' : 'Inativo'), render: (t) => `<span class="selo ${t.ativo ? 'selo-ok' : 'selo-apagado'}">${t.ativo ? 'Ativo' : 'Inativo'}</span>`, secundaria: true },
      { id: 'ac', titulo: '', valor: () => null, render: (t) => acoesLinha('turno', t.id) },
    ], { vazio: 'Nenhum turno cadastrado.' });
    const lideres = ds.colaboradores.filter((c) => c.funcao === 'Líder de turno');
    const porLider = new Map(desempenhoPor(comArea, idx, 'liderId', nome.colaborador).map((d) => [d.id, d]));
    tabela<Colaborador>(raiz.querySelector('#ld-tab') as HTMLElement, lideres, [
      { id: 'nome', titulo: 'Líder', valor: (c) => c.nome, render: (c) => `<b>${esc(c.nome)}</b><small class="bloco">${esc(ds.turnos.filter((t) => t.liderId === c.id).map((t) => `Líder padrão do ${t.nome}`).join(', ') || 'Substituto')}</small>` },
      { id: 'ops', titulo: 'Operações', alinhar: 'dir', valor: (c) => porLider.get(c.id)?.ops ?? 0 },
      { id: 'area', titulo: 'Área aplicada', alinhar: 'dir', valor: (c) => porLider.get(c.id)?.area ?? 0, render: (c) => `<b>${esc(fmtHa(porLider.get(c.id)?.area ?? 0, 1))}</b>` },
      { id: 'ef', titulo: 'ha/h efetivo', alinhar: 'dir', valor: (c) => porLider.get(c.id)?.prodEfetiva ?? null, render: (c) => esc(fmtNum(porLider.get(c.id)?.prodEfetiva ?? null, 2)) },
      { id: 'par', titulo: 'Tempo parado', alinhar: 'dir', valor: (c) => parado('liderId', c.id), render: (c) => esc(formatarDuracao(parado('liderId', c.id))), secundaria: true },
    ], { ordemInicial: { coluna: 'area', dir: 'desc' } });
  };
  barraFiltros(raiz.querySelector('#tn-filtros') as HTMLElement, desenhar, ['de', 'ate', 'campanhaId', 'unidadeId', 'fazendaId', 'aeronaveId']);
  desenhar();
}

// ---------------- Produtos ----------------
export function renderProdutos(raiz: HTMLElement) {
  raiz.innerHTML = `${cabecalhoPagina('Produtos e insumos', 'Lista padronizada de produtos por classe (troque a classe direto na tabela). Consumo calculado pelas operações do período.', novo('produto', 'Novo produto'))}${notaFase2}<div id="pr-filtros"></div><section class="cartao"><div id="pr-tab"></div></section>
    <p class="nota">Dose por hectare = média das doses usadas no período, ponderada pela área de cada operação (quando a dose variou, aparece a menor e a maior). Consumo = Σ (dose utilizada — ou planejada, quando não informada — × área aplicada da operação), convertido para a unidade de estoque. Dose, volume de calda e quantidade total são grandezas distintas.</p>`;
  const host = raiz.querySelector('#pr-tab') as HTMLElement;
  const CLASSES: ClasseProduto[] = ['Inseticida', 'Fungicida', 'Fertilizante foliar', 'Adjuvante', 'Maturador', 'Herbicida'];
  host.addEventListener('change', (e) => {
    const el = e.target as HTMLSelectElement;
    if (el.dataset.classeProd) trocarClasseProduto(el.dataset.classeProd, el.value as ClasseProduto);
  });
  const desenhar = () => {
    const { ds, idx, filtros } = estado;
    const ops = filtrarOperacoes(ds, filtros, idx);
    const consumo = (p: Produto) => ops.reduce((s, o) => {
      const it = o.calda.produtos.find((x) => x.produtoId === p.id);
      if (!it) return s;
      const q = quantidadeTotal(it.doseReal ?? it.dosePlanejada, it.unidade, areaOperacao(o));
      return s + (q?.valor ?? 0);
    }, 0);
    const usos = (p: Produto) => ops.filter((o) => o.calda.produtos.some((x) => x.produtoId === p.id) && areaOperacao(o) > 0).length;
    // Dose por hectare do período: média ponderada pela área das operações que usaram o produto (dose real ou, sem ela, a planejada)
    const doseHa = new Map<string, { area: number; dose: number | null; min: number; max: number; unidade: string }>();
    for (const p of ds.produtos) {
      let area = 0, soma = 0, min = Infinity, max = -Infinity, areaDose = 0;
      for (const o of ops) {
        const it = o.calda.produtos.find((x) => x.produtoId === p.id);
        const a = areaOperacao(o);
        if (!it || a <= 0) continue;
        area += a;
        const d = it.doseReal ?? it.dosePlanejada;
        if (d == null || it.unidade !== p.unidadeDose) continue;
        soma += d * a; areaDose += a; min = Math.min(min, d); max = Math.max(max, d);
      }
      doseHa.set(p.id, { area, dose: areaDose > 0 ? soma / areaDose : null, min, max, unidade: p.unidadeDose });
    }
    const dh = (p: Produto) => doseHa.get(p.id)!;
    tabela<Produto>(host, ds.produtos, [
      { id: 'nome', titulo: 'Produto', valor: (p) => p.nome, render: (p) => `<b>${esc(p.nome)}</b>` },
      { id: 'cod', titulo: 'Código', valor: (p) => p.codigo ?? '', render: (p) => esc(p.codigo ?? '—') },
      { id: 'cl', titulo: 'Classe', valor: (p) => p.classe, render: (p) => `<select class="pr-classe" data-classe-prod="${esc(p.id)}" aria-label="Classe de ${esc(p.nome)}"${ehGestor() ? '' : ' disabled title="Só o Gestor altera a classe"'}>${CLASSES.map((c) => `<option${c === p.classe ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>` },
      { id: 'ops', titulo: 'Operações', alinhar: 'dir', valor: usos },
      { id: 'area', titulo: 'Área aplicada', alinhar: 'dir', valor: (p) => dh(p).area, render: (p) => dh(p).area > 0 ? esc(fmtHa(dh(p).area, 2)) : '—' },
      { id: 'dose', titulo: 'Dose por hectare', alinhar: 'dir', valor: (p) => dh(p).dose, render: (p) => { const x = dh(p); if (x.dose === null) return `<span class="muted">— ${esc(x.unidade)}</span>`; const varia = x.max - x.min > 1e-9; return `<b>${esc(fmtNum(x.dose, 3))}</b> ${esc(x.unidade)}${varia ? `<small class="bloco muted" title="Menor e maior dose usadas no período">de ${esc(fmtNum(x.min, 3))} a ${esc(fmtNum(x.max, 3))}</small>` : ''}`; } },
      { id: 'cons', titulo: 'Consumo no período', alinhar: 'dir', valor: consumo, render: (p) => `<b>${esc(fmtNum(consumo(p), 2))}</b> ${esc(p.unidadeTotal)}` },
      { id: 'ac', titulo: '', valor: () => null, render: (p) => acoesLinha('produto', p.id) },
    ], { ordemInicial: { coluna: 'cons', dir: 'desc' } });
  };
  barraFiltros(raiz.querySelector('#pr-filtros') as HTMLElement, desenhar, ['de', 'ate', 'campanhaId', 'unidadeId', 'fazendaId']);
  desenhar();
}

// ---------------- Campanhas ----------------
export function renderCampanhas(raiz: HTMLElement) {
  const { ds } = estado;
  raiz.innerHTML = `${cabecalhoPagina('Campanhas e calda', 'Cada campanha tem prazo e calda padrão (produtos e doses). Novas OS herdam a calda da campanha.', `${ehGestor() ? `<button type="button" class="btn btn-sec" data-corrigir-dose>${icone('produto', 15)} Corrigir dose de produto</button>` : ''}${novo('campanha', 'Nova campanha')}`)}<section class="cartao"><div id="cp-tab"></div></section>`;
  raiz.querySelector('[data-corrigir-dose]')?.addEventListener('click', () => abrirCorrigirDose(() => renderCampanhas(raiz)));
  const apl = aplicadoPorItem(aplicacoes(ds));
  const plan = (id: string) => ds.ordens.filter((o) => o.campanhaId === id && o.status !== 'cancelada').reduce((s, o) => s + areaPlanejadaOS(o), 0);
  const obst = (id: string) => ds.ordens.filter((o) => o.campanhaId === id && o.status !== 'cancelada').reduce((s, o) => s + areaObstaculo(o, apl), 0);
  const feito = (id: string) => ds.ordens.filter((o) => o.campanhaId === id && o.status !== 'cancelada').reduce((s, o) => s + o.itens.reduce((a, i) => a + (apl.get(chaveItem(o.id, i.talhaoId)) ?? 0), 0), 0);
  tabela<Campanha>(raiz.querySelector('#cp-tab') as HTMLElement, ds.campanhas, [
    { id: 'nome', titulo: 'Campanha', valor: (c) => c.nome, render: (c) => `<b>${esc(c.nome)}</b><small class="bloco">${esc(c.tipo)} · ${esc(c.cultura)}</small>` },
    { id: 'per', titulo: 'Período', valor: (c) => c.inicio, render: (c) => `${esc(fmtData(c.inicio))} a ${esc(fmtData(c.fim))}`, secundaria: true },
    { id: 'calda', titulo: 'Calda', valor: (c) => c.calda?.produtos.length ?? 0, render: (c) => (c.calda?.produtos.length ? `${c.calda.tratamento ? `<b>${esc(c.calda.tratamento)}</b> · ` : ''}${esc(fmtNum(c.calda.volumeLHa, 0))} L/ha · ${c.calda.produtos.map((p) => `${esc(nome.produto(p.produtoId))} ${esc(fmtNum(p.dosePlanejada, 3))} ${esc(p.unidade)}`).join(' · ')}` : '<span class="selo selo-atencao">definir calda</span>') },
    { id: 'os', titulo: 'OS', alinhar: 'dir', valor: (c) => ds.ordens.filter((o) => o.campanhaId === c.id && o.status !== 'cancelada').length },
    { id: 'plan', titulo: 'Programado', alinhar: 'dir', valor: (c) => plan(c.id), render: (c) => esc(fmtHa(plan(c.id), 1)) },
    { id: 'apl', titulo: 'Aplicado', alinhar: 'dir', valor: (c) => feito(c.id), render: (c) => esc(fmtHa(feito(c.id), 2)) },
    { id: 'obst', titulo: 'Obstáculos', alinhar: 'dir', valor: (c) => obst(c.id), render: (c) => (obst(c.id) > 0.005 ? esc(fmtHa(obst(c.id), 2)) : '—'), secundaria: true },
    { id: 'pct', titulo: 'Execução', valor: (c) => percentualExecutado(feito(c.id), plan(c.id)), render: (c) => barraProgresso(percentualExecutado(feito(c.id), plan(c.id))) },
    { id: 'ac', titulo: '', valor: () => null, render: (c) => acoesLinha('campanha', c.id) },
  ], { vazio: 'Nenhuma campanha. Crie uma ou importe a sequência em Relatórios → Sequência.' });
}

/** Corrige a dose de um produto em toda a campanha: calda da campanha, das OS e das aplicações já lançadas. */
function abrirCorrigirDose(depois: () => void) {
  const ds = estado.ds;
  const camps = [...ds.campanhas].sort((a, b) => (b.inicio ?? '').localeCompare(a.inicio ?? ''));
  const m = abrirModal('Corrigir dose de produto', `
    <p class="nota">Troca a dose em <b>toda a campanha</b>: na calda da campanha, na calda de cada OS e na de cada aplicação já lançada. Só muda onde a dose atual é a escolhida abaixo. A quantidade usada nos relatórios e no mapa é recalculada com a dose nova. Fica registrado no Histórico.</p>
    <div class="form-grade">
      <label class="campo"><span>Campanha</span><select data-cd="camp">${camps.map((c) => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('')}</select></label>
      <label class="campo"><span>Produto</span><select data-cd="prod"></select></label>
      <label class="campo"><span>Dose atual (a corrigir)</span><select data-cd="atual"></select></label>
      <label class="campo"><span>Dose nova</span><input data-cd="nova" inputmode="decimal" placeholder="ex.: 0,030"></label>
    </div>
    <label class="campo"><span>Motivo</span><input data-cd="motivo" maxlength="200" placeholder="ex.: dose da OS é 0,030 L/ha, estava 0,020"></label>
    <div data-cd="prev"></div>`, { largura: 'lg', rodapeHTML: '<button class="btn btn-sec" data-fechar>Cancelar</button><button class="btn btn-pri" data-cd="ok" disabled>Corrigir</button>' });
  const q = <T extends HTMLElement>(k: string) => m.el.querySelector(`[data-cd="${k}"]`) as T;
  const num = () => numeroBR(q<HTMLInputElement>('nova').value) ?? NaN;
  const prods = () => {
    const c = q<HTMLSelectElement>('camp').value;
    const ids = new Set<string>();
    for (const cal of [ds.campanhas.find((x) => x.id === c)?.calda, ...ds.ordens.filter((o) => o.campanhaId === c).map((o) => o.calda), ...ds.operacoes.filter((o) => o.campanhaId === c).map((o) => o.calda)]) for (const p of cal?.produtos ?? []) ids.add(p.produtoId);
    q<HTMLSelectElement>('prod').innerHTML = [...ids].map((id) => ({ id, n: nome.produto(id) })).sort((a, b) => a.n.localeCompare(b.n, 'pt-BR')).map((x) => `<option value="${esc(x.id)}">${esc(x.n)}</option>`).join('') || '<option value="">Nenhum produto na calda</option>';
    doses();
  };
  const doses = () => {
    const ds2 = dosesNaCampanha(ds, q<HTMLSelectElement>('camp').value, q<HTMLSelectElement>('prod').value);
    q<HTMLSelectElement>('atual').innerHTML = ds2.map((d) => `<option value="${d.dose}">${esc(fmtNum(d.dose, 3))} ${esc(d.unidade)} — ${d.campanha ? 'campanha · ' : ''}${d.os} OS · ${d.operacoes} aplicações</option>`).join('') || '<option value="">—</option>';
    previa();
  };
  const previa = () => {
    const atual = Number(q<HTMLSelectElement>('atual').value);
    const r = corrigirDose(ds, { campanhaId: q<HTMLSelectElement>('camp').value, produtoId: q<HTMLSelectElement>('prod').value, doseAtual: atual, doseNova: num(), motivo: '', simular: true });
    const ok = !r.erro && !!q<HTMLInputElement>('motivo').value.trim();
    q('prev').innerHTML = q<HTMLInputElement>('nova').value.trim() ? (r.erro ? aviso('atencao', esc(r.erro)) : aviso('info', `Vai trocar <b>${esc(fmtNum(atual, 3))} → ${esc(fmtNum(num(), 3))}</b> em: ${r.campanha ? 'calda da campanha · ' : ''}<b>${r.os}</b> OS · <b>${r.operacoes}</b> aplicações lançadas.${q<HTMLInputElement>('motivo').value.trim() ? '' : ' Falta o motivo.'}`)) : '';
    (q('ok') as HTMLButtonElement).disabled = !ok;
  };
  q('camp').addEventListener('change', prods); q('prod').addEventListener('change', doses); q('atual').addEventListener('change', previa);
  q('nova').addEventListener('input', previa); q('motivo').addEventListener('input', previa);
  q('ok').addEventListener('click', () => {
    let res: ReturnType<typeof corrigirDose> | null = null;
    const erro = alterar((d) => { res = corrigirDose(d, { campanhaId: q<HTMLSelectElement>('camp').value, produtoId: q<HTMLSelectElement>('prod').value, doseAtual: Number(q<HTMLSelectElement>('atual').value), doseNova: num(), motivo: q<HTMLInputElement>('motivo').value }); return res.erro; });
    if (erro) { q('prev').innerHTML = aviso('critico', esc(erro)); return; }
    const r = res!;
    m.fechar(); toast(`Dose corrigida: ${r.os} OS e ${r.operacoes} aplicações${r.campanha ? ' + calda da campanha' : ''}.`, 'ok'); depois();
  });
  prods();
}

// ---------------- Horas em voo (app do drone) ----------------
function desenharVooApp(host: HTMLElement) {
  const { ds } = estado;
  const regs = [...(ds.voosApp ?? [])].sort((a, b) => b.ate.localeCompare(a.ate) || nome.aeronave(a.aeronaveId).localeCompare(nome.aeronave(b.aeronaveId)));
  const pode = podeGravar();
  host.innerHTML = `<header class="cartao-cab"><div><h2>${icone('drone', 16)} Horas em voo (app do drone)</h2><p>Copie do relatório do app do drone: horas no ar e área de cada drone num período (um dia ou vários). É a base do <b>ha/h em voo por drone</b> e da meta por drone (hora pulverizando).</p></div>${pode ? `<button class="btn btn-pri btn-peq" data-vapp-novo>${icone('mais', 14)} Lançar horas em voo</button>` : ''}</header>
    ${regs.length ? `<div class="tabela-rolagem"><table class="tabela tabela-simples"><thead><tr><th>Drone</th><th>Período</th><th class="dir">Horas em voo</th><th class="dir">Área (ha)</th><th class="dir">ha/h em voo</th><th class="dir">Voos</th><th class="dir">min/voo</th><th class="dir">Calda (L/ha)</th><th>Conferência com os lançamentos</th>${pode ? '<th></th>' : ''}</tr></thead><tbody>
    ${regs.map((r) => `<tr data-vapp="${esc(r.id)}"><td><b>${esc(nome.aeronave(r.aeronaveId))}</b>${r.observacao ? `<small class="bloco muted">${esc(r.observacao)}</small>` : ''}</td><td>${esc(fmtData(r.de))}${r.ate !== r.de ? ` a ${esc(fmtData(r.ate))}` : ''}</td><td class="dir">${esc(fmtNum(r.horasVoo, 2))} h <small class="muted">(${esc(formatarDuracao(Math.round(r.horasVoo * 60)))})</small></td><td class="dir">${esc(fmtNum(r.areaHa, 2))}</td><td class="dir"><b>${esc(fmtNum(r.areaHa / r.horasVoo, 2))}</b></td><td class="dir">${r.voos ?? '—'}</td><td class="dir">${r.voos ? esc(fmtNum((r.horasVoo * 60) / r.voos, 1)) : '—'}</td><td class="dir">${r.litros ? esc(fmtNum(r.litros / r.areaHa, 2)) : '—'}</td><td>${celConferencia(r)}</td>${pode ? `<td><span class="acoes-linha"><button class="btn-icone" data-vapp-editar="${esc(r.id)}" title="Editar" aria-label="Editar">${icone('config', 14)}</button><button class="btn-icone" data-vapp-excluir="${esc(r.id)}" title="Excluir" aria-label="Excluir">${icone('lixo', 14)}</button></span></td>` : ''}</tr>`).join('')}
    </tbody></table></div>` : '<p class="vazio-txt">Nenhum registro ainda.</p>'}
    <p class="nota">Horas no formato do app (22,62 = 22,62 h) ou hh:mm (22:37). Períodos do mesmo drone não podem se cruzar. A conferência compara a área do drone (+ área sem registro, ex.: perda de sinal) com os voos lançados no app para o mesmo drone e período. No painel, um registro só entra quando o período inteiro dele está dentro do período filtrado.</p>`;
  host.onclick = async (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-vapp-novo]')) { formVooApp(host); return; }
    const ed = t.closest('[data-vapp-editar]') as HTMLElement | null;
    if (ed) { formVooApp(host, (estado.ds.voosApp ?? []).find((x) => x.id === ed.dataset.vappEditar)); return; }
    const ex = t.closest('[data-vapp-excluir]') as HTMLElement | null;
    if (ex) {
      if (!(await confirmar('Excluir registro', 'Excluir este registro de horas em voo?', 'Excluir'))) return;
      const erro = alterar((d) => removerRegistroVoo(d, ex.dataset.vappExcluir!));
      if (erro) toast(erro, 'erro'); else { toast('Registro excluído.', 'ok'); desenharVooApp(host); }
    }
  };
}

function celConferencia(r: RegistroVooApp): string {
  const c = conferirComLancamentos(estado.ds, r);
  const conta = `lançado ${fmtNum(c.lancado, 2)} · drone ${fmtNum(r.areaHa, 2)}${r.ajusteHa ? ` + ${fmtNum(r.ajusteHa, 2)} sem registro (${r.ajusteMotivo ?? 'perda de sinal'})` : ''}`;
  return c.bate
    ? `<span class="selo selo-ok">bate</span> <small class="bloco muted">${esc(conta)}</small>`
    : `<span class="selo selo-atencao">${c.diferenca > 0 ? 'lançado a mais' : 'lançado a menos'} ${esc(fmtNum(Math.abs(c.diferenca), 2))} ha</span> <small class="bloco muted">${esc(conta)}</small>`;
}

function formVooApp(host: HTMLElement, r?: RegistroVooApp) {
  const { ds } = estado;
  const hoje = hojeISO();
  const m = abrirModal(r ? 'Editar horas em voo' : 'Lançar horas em voo', `
    <div class="form-grade">
      <label class="campo"><span>Drone</span><select data-v="ac">${ds.aeronaves.map((a) => `<option value="${esc(a.id)}" ${a.id === r?.aeronaveId ? 'selected' : ''}>${esc(a.identificacao)} · série ${esc(a.numeroSerie)}</option>`).join('')}</select></label>
      <label class="campo"><span>De</span><input type="date" data-v="de" value="${esc(r?.de ?? hoje)}"></label>
      <label class="campo"><span>Até</span><input type="date" data-v="ate" value="${esc(r?.ate ?? hoje)}"></label>
      <label class="campo"><span>Horas em voo</span><input data-v="h" inputmode="decimal" placeholder="ex.: 22,62 ou 22:37" value="${r ? esc(String(r.horasVoo).replace('.', ',')) : ''}"></label>
      <label class="campo"><span>Área no app do drone (ha)</span><input data-v="a" inputmode="decimal" placeholder="ex.: 571,33" value="${r ? esc(String(r.areaHa).replace('.', ',')) : ''}"></label>
      <label class="campo"><span>Voos (opcional)</span><input data-v="n" inputmode="numeric" value="${r?.voos ?? ''}"></label>
      <label class="campo"><span>Calda total, L (opcional)</span><input data-v="l" inputmode="decimal" value="${r?.litros ? esc(String(r.litros).replace('.', ',')) : ''}"></label>
      <label class="campo"><span>Observação (opcional)</span><input data-v="o" placeholder="ex.: operador Alan" value="${esc(r?.observacao ?? '')}"></label>
      <label class="campo"><span>Área sem registro no app do drone (ha, opcional)</span><input data-v="aj" inputmode="decimal" placeholder="ex.: 2,38" value="${r?.ajusteHa ? esc(String(r.ajusteHa).replace('.', ',')) : ''}"><small>Aplicada mas não registrada pelo drone (perda de sinal). Entra na conferência, não no ha/h em voo.</small></label>
      <label class="campo"><span>Motivo</span><input data-v="ajm" placeholder="perda de sinal" value="${esc(r?.ajusteMotivo ?? '')}"></label>
    </div>
    <div data-v="msg"></div>`, { rodapeHTML: '<button class="btn btn-sec" data-fechar>Cancelar</button><button class="btn btn-pri" data-v="ok">Salvar</button>' });
  const q = (k: string) => m.el.querySelector(`[data-v="${k}"]`) as HTMLInputElement;
  const num = (v: string) => { const n = Number(v.trim().replace(/\./g, '').replace(',', '.')); return v.trim() && Number.isFinite(n) ? n : undefined; };
  // "9.428,4" (ponto de milhar + vírgula) ou "571.33" (ponto decimal, como no app do drone)
  const dec = (v: string) => { const t = v.trim(); const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t); return t && Number.isFinite(n) ? n : undefined; };
  q('ok').addEventListener('click', () => {
    const horas = lerHoras(q('h').value);
    const erro = alterar((d) => gravarRegistroVoo(d, { aeronaveId: q('ac').value, de: q('de').value, ate: q('ate').value, horasVoo: horas ?? 0, areaHa: dec(q('a').value) ?? 0, voos: num(q('n').value), litros: dec(q('l').value), observacao: q('o').value, ajusteHa: dec(q('aj').value), ajusteMotivo: q('ajm').value }, novoId, new Date().toISOString()));
    if (erro) { q('msg').innerHTML = aviso('critico', esc(erro)); return; }
    m.fechar(); toast('Horas em voo salvas.', 'ok'); desenharVooApp(host);
  });
}

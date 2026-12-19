/**
 * Mapa de aplicação: contornos de todas as fazendas (camada base, KML) sobre o satélite, pintados pela situação
 * de cada talhão na campanha. A camada base fica à parte da base de dados (ver data/mapaBase.ts).
 */
import L from 'leaflet';
import '../vendor/leaflet.css';
import { chaveMapa, situacaoCampanha, SITUACOES, type InfoTalhao, type SituacaoTalhao } from '../domain/mapaAplicacao';
import { lerMapaTalhoes, paraMapaBase, type MapaBase, type TalhaoBase } from '../domain/mapaTalhoes';
import { carregarMapaBase, salvarMapaBase } from '../data/mapaBase';
import { ehGestor } from '../data/nuvem';
import { PREFIXO } from '../data/repository';
import { estado } from '../state';
import { aviso, cabecalhoPagina } from '../ui/components';
import { abrirModal, esc, fmtData, fmtNum, hojeISO, toast } from '../ui/dom';
import { icone } from '../ui/icons';
import { toCanvas } from 'html-to-image';
import { carregarMotor } from '../ui/motores';

const K = `${PREFIXO}mapa-filtro`;
interface Pref { campanhaId: string; zona: string; sat: boolean; sit: boolean; rv: boolean; nomes: boolean; de: string; ate: string; prod: string; foco: boolean; rvTodas: boolean }
const PADRAO: Pref = { campanhaId: '', zona: '', sat: true, sit: true, rv: true, nomes: true, de: '', ate: '', prod: '', foco: true, rvTodas: false };
const lerPref = (): Pref => { try { return { ...PADRAO, ...JSON.parse(localStorage.getItem(K) ?? '{}') }; } catch { return { ...PADRAO }; } };
const salvarPref = (p: Pref) => { try { localStorage.setItem(K, JSON.stringify(p)); } catch { /* opcional */ } };
const corSit = (s: SituacaoTalhao) => SITUACOES.find((x) => x.id === s)!.cor;
const n2 = (v: number) => fmtNum(v, 2);
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const FONTE_ESRI = 'Imagens © Esri — Esri, Maxar, Earthstar Geographics e comunidade GIS';

let mapa: L.Map | null = null;
interface CtxDesenho { visiveis: TalhaoBase[]; infoDe: (t: TalhaoBase) => InfoTalhao | undefined; pref: Pref; comFoco: boolean; zonasFoco: Set<string> }
let ctxDesenho: CtxDesenho | null = null;

/** Polígonos (situação) e restrição de voo num mapa; `tip` liga o quadro do talhão (só na tela). */
function camadasTalhoes(m: L.Map, cv: L.Renderer, c: CtxDesenho, tip?: (t: TalhaoBase, pl: L.Polygon, s: SituacaoTalhao) => void) {
  const { visiveis, infoDe, pref, comFoco, zonasFoco } = c;
  const restr = L.layerGroup().addTo(m);
  for (const t of visiveis) {
    const i = infoDe(t); const s = i?.situacao ?? 'fora'; const pinta = pref.sit && s !== 'fora';
    const pl = L.polygon(t.p, { renderer: cv, color: '#ffffff', weight: pinta ? 0.9 : comFoco ? 0.5 : 1, opacity: pinta || !comFoco ? 0.95 : 0.28, fillColor: pinta ? corSit(s) : '#000', fillOpacity: pinta ? 0.6 : 0.001, interactive: !!tip });
    tip?.(t, pl, s);
    pl.addTo(m);
    if (pref.rv && t.rv && (pref.rvTodas || !comFoco || zonasFoco.has(t.z))) L.polygon(t.p, { renderer: cv, color: '#ff3b30', weight: comFoco && !pref.rvTodas ? 1.2 : 1.6, opacity: comFoco && !pref.rvTodas ? 0.75 : 1, dashArray: '3 3', fill: false, interactive: false }).addTo(restr);
  }
}

/** Nomes das fazendas a mostrar (centro dos talhões): com talhões pintados, só essas; sem, todas de perto. */
function nomesFazendas(c: CtxDesenho, zoom: number): { txt: string; ll: [number, number] }[] {
  const { visiveis, pref, comFoco, zonasFoco } = c;
  const poucas = comFoco && zonasFoco.size <= 25;
  if (!pref.nomes || (!(pref.zona && pref.zona !== '*camp') && !poucas && zoom < 12.5)) return [];
  const porZ = new Map<string, TalhaoBase[]>(); for (const t of comFoco ? visiveis.filter((x) => zonasFoco.has(x.z)) : visiveis) (porZ.get(t.z) ?? porZ.set(t.z, []).get(t.z)!).push(t);
  return [...porZ].map(([z, ts]) => { let la = 0, lo = 0, n = 0; for (const t of ts) for (const p of t.p) { la += p[0]; lo += p[1]; n++; } return { txt: `${z} · ${ts[0].n.replace(/^(Fazenda|S[íi]tio) /i, '')}`, ll: [la / n, lo / n] as [number, number] }; });
}
let base: MapaBase | null = null;
let avisoBase = '';

export function renderMapaAplicacao(raiz: HTMLElement) {
  raiz.innerHTML = `${cabecalhoPagina('Mapa de aplicação', 'Talhões de todas as fazendas sobre o satélite, pintados pela situação na campanha', '')}<p class="muted">Carregando o mapa…</p>`;
  void carregarMapaBase().then((r) => { base = r.mapa; avisoBase = r.aviso ?? ''; desenharTela(raiz); });
}

/** Talhões a desenhar: a camada base; sem ela, os contornos já ligados aos talhões do app. */
function talhoesBase(): TalhaoBase[] {
  if (base?.talhoes.length) return base.talhoes;
  const ds = estado.ds;
  const fz = new Map(ds.fazendas.map((f) => [f.id, f]));
  return ds.talhoes.filter((t) => t.poligono && t.poligono.length >= 3 && !t.geral).map((t) => ({
    z: fz.get(t.fazendaId)?.codigo ?? '', t: t.codigo, n: fz.get(t.fazendaId)?.nome ?? '', a: t.areaPlantadaHa ?? t.areaHa, rv: !!t.restricaoVoo, e: '', c: '', v: '',
    p: t.poligono!.map(([lon, lat]) => [lat, lon] as [number, number]),
  }));
}

function desenharTela(raiz: HTMLElement) {
  const ds = estado.ds;
  const pref = lerPref();
  const camps = [...ds.campanhas].sort((a, b) => (b.inicio ?? '').localeCompare(a.inicio ?? ''));
  if (!camps.some((c) => c.id === pref.campanhaId)) pref.campanhaId = camps[0]?.id ?? '';
  const todos = talhoesBase();
  const zonas = new Map<string, { nome: string; n: number }>();
  for (const t of todos) { const z = zonas.get(t.z) ?? zonas.set(t.z, { nome: t.n, n: 0 }).get(t.z)!; z.n++; }
  const fzZona = ds.fazendas.find((f) => chaveMapa(f.codigo, '0').split('|')[0] === pref.zona);
  const periodo = pref.de || pref.ate ? { de: pref.de, ate: pref.ate } : undefined;
  const scTodos = situacaoCampanha(ds, pref.campanhaId, fzZona?.id ?? '', periodo);
  // produtos para o filtro: os da campanha (usados primeiro); um produto que não é desta campanha sai do filtro
  const opcProd = [...new Map(scTodos.produtos.map((p) => [p.produtoId, p])).values()].sort((a, b) => Number(b.quantidade > 0.0005) - Number(a.quantidade > 0.0005) || a.nome.localeCompare(b.nome, 'pt-BR'));
  if (pref.prod && !opcProd.some((p) => p.produtoId === pref.prod)) pref.prod = '';
  const prodSel = opcProd.find((p) => p.produtoId === pref.prod) ?? null;
  const sc = prodSel ? situacaoCampanha(ds, pref.campanhaId, fzZona?.id ?? '', periodo, prodSel.produtoId) : scTodos;
  const zonasCamp = new Set(sc.fazendasCampanha.map((id) => chaveMapa(ds.fazendas.find((f) => f.id === id)?.codigo ?? '', '0').split('|')[0]));
  if (pref.zona && pref.zona !== '*camp' && !zonas.has(pref.zona)) pref.zona = '';
  const visiveis = todos.filter((t) => !pref.zona ? true : pref.zona === '*camp' ? zonasCamp.has(t.z) : t.z === pref.zona);
  const infoDe = (t: TalhaoBase): InfoTalhao | undefined => sc.porChave.get(chaveMapa(t.z, t.t));
  const resumo = Object.fromEntries(SITUACOES.map((s) => [s.id, { n: 0, ha: 0 }])) as Record<SituacaoTalhao, { n: number; ha: number }>;
  for (const t of visiveis) { const i = infoDe(t); const s = i?.situacao ?? 'fora'; resumo[s].n++; resumo[s].ha += i ? (i.programadoHa || i.aplicadoHa) : (t.a ?? 0); }
  // por fazenda (só as da campanha)
  const porFz = new Map<string, { z: string; nome: string; prog: number; apl: number }>();
  for (const x of sc.info.values()) {
    const f = ds.fazendas.find((y) => y.id === x.fazendaId); if (!f) continue;
    if (pref.zona && pref.zona !== '*camp' && chaveMapa(f.codigo, '0').split('|')[0] !== pref.zona) continue;
    const a = porFz.get(f.id) ?? porFz.set(f.id, { z: f.codigo, nome: f.nome, prog: 0, apl: 0 }).get(f.id)!; a.prog += x.programadoHa; a.apl += x.aplicadoHa;
  }
  const semContorno = [...sc.info.values()].filter((x) => x.programadoHa > 0 && (!pref.zona || pref.zona === '*camp' || ds.fazendas.find((f) => f.id === x.fazendaId && chaveMapa(f.codigo, '0').split('|')[0] === pref.zona))).filter((x) => !todos.some((t) => sc.porChave.get(chaveMapa(t.z, t.t)) === x)).length;
  const camp = ds.campanhas.find((c) => c.id === pref.campanhaId);
  const usados = sc.produtos.filter((p) => p.quantidade > 0.0005); const naoUsados = sc.produtos.length - usados.length;
  const zonaSel = pref.zona && pref.zona !== '*camp' ? zonas.get(pref.zona) : null;
  const acoes = `${ehGestor() ? `<button type="button" class="btn btn-sec" data-mapa-imp>${icone('rota', 15)} ${base ? 'Atualizar mapa (KML)' : 'Importar mapa (KML)'}</button>` : ''}<button type="button" class="btn btn-sec" data-mapa-img="png" ${todos.length ? '' : 'disabled'}>${icone('camadas', 15)} Salvar imagem</button><button type="button" class="btn btn-sec" data-mapa-img="pdf" ${todos.length ? '' : 'disabled'}>${icone('relatorio', 15)} Salvar PDF</button>`;
  raiz.innerHTML = `${cabecalhoPagina('Mapa de aplicação', 'Talhões de todas as fazendas sobre o satélite, pintados pela situação na campanha', acoes)}
    ${avisoBase ? aviso('atencao', esc(avisoBase)) : ''}
    ${!todos.length ? aviso('info', ehGestor() ? 'Ainda não há mapa de talhões. Clique em <b>Importar mapa (KML)</b> e escolha o mapa da safra (ex.: Mapa_2026.kml). Ele fica guardado à parte, na nuvem, só para quem tem acesso.' : 'Ainda não há mapa de talhões. Peça ao Gestor para importar o KML do mapa da safra.') : `
    <div id="mapa-img" class="mapa-app">
      <aside class="mapa-lado">
        <div class="mapa-img-cab"><h1>Mapa de aplicação</h1><p>${esc(camp?.nome ?? '')}${prodSel ? ` · ${esc(prodSel.nome)}` : ''}${zonaSel ? ` · ${esc(pref.zona)} · ${esc(zonaSel.nome)}` : ''}${periodo ? ` · ${pref.de ? esc(fmtData(pref.de)) : 'início'} a ${pref.ate ? esc(fmtData(pref.ate)) : 'hoje'}` : ''}</p><small data-mapa-gerado></small></div>
        <section class="cartao mapa-filtros">
          <label class="f-campo"><span>Campanha</span><select data-mf="campanhaId">${camps.map((c) => `<option value="${esc(c.id)}" ${c.id === pref.campanhaId ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
          <label class="f-campo"><span>Fazenda</span><select data-mf="zona"><option value="">Todas do mapa (${zonas.size})</option><option value="*camp" ${pref.zona === '*camp' ? 'selected' : ''}>Só as da campanha (${zonasCamp.size})</option>${[...zonas.entries()].sort((a, b) => Number(a[0]) - Number(b[0]) || a[0].localeCompare(b[0])).map(([z, v]) => `<option value="${esc(z)}" ${z === pref.zona ? 'selected' : ''}>${esc(z)} · ${esc(v.nome)} (${v.n})${zonasCamp.has(z) ? ' •' : ''}</option>`).join('')}</select></label>
          <label class="f-campo"><span>Produto</span><select data-mf="prod"><option value="">Todos os produtos</option>${opcProd.map((p) => `<option value="${esc(p.produtoId)}" ${p.produtoId === pref.prod ? 'selected' : ''}>${esc(p.nome)}${p.quantidade > 0.0005 ? '' : ' (sem uso)'}</option>`).join('')}</select></label>
          ${prodSel ? `<p class="nota mapa-prod-nota">Pintando só onde <b>${esc(prodSel.nome)}</b> foi aplicado ou está programado (OS cuja calda leva o produto). <button type="button" class="btn-link" data-mprod="">Ver todos</button></p>` : ''}
          <div class="mapa-per"><label class="f-campo"><span>De</span><input type="date" data-mf="de" value="${esc(pref.de)}"></label><label class="f-campo"><span>Até</span><input type="date" data-mf="ate" value="${esc(pref.ate)}"></label></div>
          <div class="mapa-per-at"><button type="button" class="btn btn-sec btn-peq" data-mper="tudo" ${periodo ? '' : 'disabled'}>Campanha toda</button><button type="button" class="btn btn-sec btn-peq" data-mper="30">Últimos 30 dias</button><button type="button" class="btn btn-sec btn-peq" data-mper="7">Últimos 7 dias</button></div>
          <p class="nota mapa-per-nota">${periodo ? `Mostrando só as aplicações ${pref.de ? `de ${esc(fmtData(pref.de))} ` : ''}${pref.ate ? `até ${esc(fmtData(pref.ate))}` : 'até hoje'} e as OS que saíram ou foram aplicadas nesse período. Use para separar a 2ª aplicação da 1ª.` : 'Campanha toda: todas as aplicações e OS da campanha.'}</p>
        </section>
        <section class="cartao"><h3>Situação dos talhões${prodSel ? ` — ${esc(prodSel.nome)}` : ''}${periodo ? ' no período' : ''}</h3><ul class="mapa-leg">${SITUACOES.map((s) => `<li><i style="${s.id === 'fora' ? 'background:#fff;border:1px solid #9aa5b4' : `background:${s.cor}`}"></i><span>${esc(s.rotulo)}</span><b>${fmtNum(resumo[s.id].n, 0)}</b><small>${esc(fmtNum(resumo[s.id].ha, 0))} ha</small></li>`).join('')}<li><i class="hach"></i><span>Restrição de voo (do mapa)</span><b>${fmtNum(visiveis.filter((t) => t.rv).length, 0)}</b></li></ul>
          ${semContorno ? `<p class="nota">${semContorno} talhão(ões) programado(s) não foram achados no mapa (zona + número do talhão) e não aparecem.</p>` : ''}</section>
        <section class="cartao mapa-cam" data-sem-exportar><h3>Camadas</h3>
          <label class="mapa-chk"><input type="checkbox" data-mc="sat" ${pref.sat ? 'checked' : ''}> Satélite (Esri)</label>
          <label class="mapa-chk"><input type="checkbox" data-mc="sit" ${pref.sit ? 'checked' : ''}> Situação da aplicação</label>
          <label class="mapa-chk"><input type="checkbox" data-mc="rv" ${pref.rv ? 'checked' : ''}> Restrição de voo</label>
          <label class="mapa-chk mapa-chk-sub"><input type="checkbox" data-mc="rvTodas" ${pref.rvTodas ? 'checked' : ''} ${pref.rv ? '' : 'disabled'}> em todas as fazendas (senão, só nas pintadas)</label>
          <label class="mapa-chk"><input type="checkbox" data-mc="nomes" ${pref.nomes ? 'checked' : ''}> Nomes das fazendas</label>
          <label class="mapa-chk"><input type="checkbox" data-mc="foco" ${pref.foco ? 'checked' : ''}> Aproximar nos talhões pintados</label>
          <p class="nota">Com talhões pintados, os demais ficam apagados e só aparecem os nomes das fazendas pintadas.</p></section>
        <section class="cartao"><h3>${prodSel ? 'Produto filtrado' : `Produtos ${periodo ? 'usados no período' : 'usados na campanha'}`}</h3>
          ${usados.length ? `<table class="tabela tabela-simples mapa-tab"><thead><tr><th>Produto</th><th class="dir">Dose</th><th class="dir">Usado</th></tr></thead><tbody>${usados.map((p) => `<tr class="mapa-prod-lin${p.produtoId === pref.prod ? ' sel' : ''}" data-mprod="${p.produtoId === pref.prod ? '' : esc(p.produtoId)}" title="${p.produtoId === pref.prod ? 'Clique para voltar a todos os produtos' : 'Clique para ver no mapa onde este produto foi aplicado'}"><td><b>${esc(p.nome)}</b>${p.codigo || p.classe ? `<small class="mapa-sub">${esc([p.codigo, p.classe].filter(Boolean).join(' · '))}</small>` : ''}</td><td class="dir">${p.dose === null ? '—' : `${esc(fmtNum(p.dose, 3))} ${esc(p.unidadeDose)}`}</td><td class="dir">${esc(n2(p.quantidade))} ${esc(p.unidade)}<small class="mapa-sub">em ${esc(n2(p.areaHa))} ha</small></td></tr>`).join('')}</tbody></table><p class="nota">Dose = a usada nas aplicações (média por área). Usado = dose × área aplicada${zonaSel ? ' nesta fazenda' : ''}${periodo ? ' no período' : ' na campanha'}.${naoUsados ? ` ${naoUsados} produto(s) da calda sem uso ${periodo ? 'no período' : 'ainda'} não aparecem.` : ''}${prodSel ? '' : ' <span data-sem-exportar>Clique num produto para ver no mapa onde ele foi aplicado.</span>'}</p>` : `<p class="nota">${sc.produtos.length ? `Nenhum produto usado ${periodo ? 'no período' : 'ainda nesta campanha'}.` : 'Nenhum produto na calda desta campanha.'}</p>`}</section>
        <section class="cartao"><h3>Por fazenda</h3>${porFz.size ? `<table class="tabela tabela-simples mapa-tab"><thead><tr><th>Fazenda</th><th class="dir">Aplicado / prog.</th><th class="dir">%</th></tr></thead><tbody>${[...porFz.values()].sort((a, b) => a.z.localeCompare(b.z, 'pt-BR', { numeric: true })).map((f) => `<tr><td><b>${esc(f.z)}</b> ${esc(f.nome)}</td><td class="dir">${esc(n2(f.apl))} / ${esc(n2(f.prog))}</td><td class="dir">${f.prog > 0 ? `${esc(fmtNum((f.apl / f.prog) * 100, 0))}%` : '—'}</td></tr>`).join('')}</tbody></table>` : '<p class="nota">Nenhuma OS desta campanha nas fazendas mostradas.</p>'}</section>
        <p class="nota mapa-origem">${base ? `Mapa: ${esc(base.arquivo)} · ${fmtNum(base.talhoes.length, 0)} talhões · importado em ${esc(fmtData(base.importadoEm.slice(0, 10)))}` : 'Mapa: contornos ligados aos talhões do app.'}</p>
      </aside>
      <section class="cartao mapa-cartao"><div id="mapa-leaflet" class="mapa-leaflet"></div></section>
    </div>`}`;
  if (todos.length) desenharMapa(raiz, visiveis, infoDe, pref, sc.campanha);
  ligar(raiz);
}

function desenharMapa(raiz: HTMLElement, visiveis: TalhaoBase[], infoDe: (t: TalhaoBase) => InfoTalhao | undefined, pref: Pref, campanha: string) {
  if (mapa) { mapa.remove(); mapa = null; }
  const el = raiz.querySelector('#mapa-leaflet') as HTMLElement;
  mapa = L.map(el, { preferCanvas: true, zoomSnap: 0.25, maxZoom: 19, attributionControl: true });
  mapa.attributionControl.setPrefix(false);
  if (pref.sat) L.tileLayer(ESRI, { maxZoom: 19, maxNativeZoom: 18, attribution: FONTE_ESRI, crossOrigin: 'anonymous' }).addTo(mapa);
  else el.classList.add('sem-sat');
  // a vista vem antes das camadas (o desenho em canvas precisa do mapa já posicionado)
  let la0 = 90, la1 = -90, lo0 = 180, lo1 = -180;
  for (const t of visiveis) for (const [la, lo] of t.p) { if (la < la0) la0 = la; if (la > la1) la1 = la; if (lo < lo0) lo0 = lo; if (lo > lo1) lo1 = lo; }
  // foco: talhões pintados (situação na campanha/produto/período); os demais viram fundo de referência
  const pintado = (t: TalhaoBase) => { const s = infoDe(t)?.situacao ?? 'fora'; return pref.sit && s !== 'fora'; };
  const foco = visiveis.filter(pintado);
  const zonasFoco = new Set(foco.map((t) => t.z));
  const comFoco = foco.length > 0;
  if (comFoco && pref.foco && !(pref.zona && pref.zona !== '*camp')) {
    la0 = 90; la1 = -90; lo0 = 180; lo1 = -180;
    for (const t of foco) for (const [la, lo] of t.p) { if (la < la0) la0 = la; if (la > la1) la1 = la; if (lo < lo0) lo0 = lo; if (lo > lo1) lo1 = lo; }
  }
  if (visiveis.length) mapa.fitBounds([[la0, lo0], [la1, lo1]], { padding: [24, 24] }); else mapa.setView([-22.9, -49.9], 11);
  const cv = L.canvas({ padding: 0.5, tolerance: 3 });
  const fz = estado.ds.fazendas;
  ctxDesenho = { visiveis, infoDe, pref, comFoco, zonasFoco };
  camadasTalhoes(mapa, cv, ctxDesenho, (t, pl, s) => {
    const i = infoDe(t);
    pl.bindTooltip(() => {
      const f = fz.find((x) => chaveMapa(x.codigo, '0').split('|')[0] === t.z);
      const st = SITUACOES.find((x) => x.id === s)!;
      return `<b>${esc(t.z)} · ${esc(f?.nome ?? t.n)} — talhão ${esc(t.t)}</b>
        ${i && (i.programadoHa || i.aplicadoHa) ? `<span><i style="background:${st.cor}"></i>${esc(st.rotulo)}${i.pct !== null ? ` · ${esc(fmtNum(i.pct * 100, 0))}%` : ''}</span>
        <span>Campanha ${esc(campanha)}${i.os.length ? ` · OS ${esc(i.os.join(', '))}` : ''}</span>
        <span>Aplicado ${esc(n2(i.aplicadoHa))} ha${i.programadoHa ? ` de ${esc(n2(i.programadoHa))} ha` : ''}</span>
        ${i.ultimaData ? `<span>Última aplicação ${esc(fmtData(i.ultimaData))}${i.drones.length ? ` · ${esc(i.drones.join(', '))}` : ''}</span>` : i.ultimaGeral ? `<span class="mut">Fora do período · última aplicação na campanha ${esc(fmtData(i.ultimaGeral))}</span>` : ''}
        ${i.produtos.length ? `<span class="prods">${i.aplicadoHa > 0 ? 'Produtos' : 'Produtos previstos'}: ${i.produtos.map((p) => `${esc(p.nome)} ${esc(fmtNum(p.dose, 3))} ${esc(p.unidade)}`).join(' · ')}</span>` : ''}` : `<span>${i ? 'Sem OS da campanha no período' : 'Sem OS nesta campanha'}</span>${i?.ultimaGeral ? `<span class="mut">Última aplicação na campanha ${esc(fmtData(i.ultimaGeral))}</span>` : ''}`}
        <span class="mut">Área plantada ${t.a !== null ? `${esc(n2(t.a))} ha` : '—'}${t.e ? ` · estágio ${esc(t.e)}` : ''}${t.c ? ` · último corte ${esc(t.c)}` : ''}${t.v ? ` · ${esc(t.v)}` : ''}</span>
        ${t.rv ? '<span class="restr">Restrição de voo no mapa</span>' : ''}`;
    }, { className: 'mapa-tip-l', sticky: true, direction: 'top', offset: [0, -8] });
  });
  // nomes das fazendas: com uma fazenda escolhida ou com zoom de perto (senão embolam)
  const nomes = L.layerGroup().addTo(mapa);
  const desenharNomes = () => {
    nomes.clearLayers();
    if (!mapa || !ctxDesenho) return;
    for (const n of nomesFazendas(ctxDesenho, mapa.getZoom())) L.tooltip({ permanent: true, direction: 'center', className: 'mapa-nome-l' }).setLatLng(n.ll).setContent(esc(n.txt)).addTo(nomes);
  };
  desenharNomes();
  mapa.on('zoomend', desenharNomes);
}

function ligar(raiz: HTMLElement) {
  raiz.querySelectorAll<HTMLButtonElement>('[data-mper]').forEach((b) => b.addEventListener('click', () => {
    const p = lerPref(); const v = b.dataset.mper!;
    if (v === 'tudo') { p.de = ''; p.ate = ''; } else { const d = new Date(`${hojeISO()}T12:00:00`); d.setDate(d.getDate() - Number(v) + 1); p.de = d.toISOString().slice(0, 10); p.ate = hojeISO(); }
    salvarPref(p); desenharTela(raiz);
  }));
  raiz.querySelectorAll<HTMLSelectElement>('[data-mf]').forEach((s) => s.addEventListener('change', () => {
    const p = lerPref(); (p as unknown as Record<string, string>)[s.dataset.mf!] = s.value; if (s.dataset.mf === 'campanhaId' && p.zona !== '*camp') p.zona = p.zona; salvarPref(p); desenharTela(raiz);
  }));
  raiz.querySelectorAll<HTMLElement>('[data-mprod]').forEach((el) => el.addEventListener('click', () => {
    const p = lerPref(); p.prod = el.dataset.mprod ?? ''; salvarPref(p); desenharTela(raiz);
  }));
  raiz.querySelectorAll<HTMLInputElement>('[data-mc]').forEach((c) => c.addEventListener('change', () => {
    const p = lerPref(); (p as unknown as Record<string, boolean>)[c.dataset.mc!] = c.checked; salvarPref(p); desenharTela(raiz);
  }));
  raiz.querySelector('[data-mapa-imp]')?.addEventListener('click', () => importar(raiz));
  raiz.querySelectorAll<HTMLButtonElement>('[data-mapa-img]').forEach((x) => x.addEventListener('click', () => { void salvarMapa(raiz, x, x.dataset.mapaImg === 'pdf' ? 'pdf' : 'png'); }));
}

/**
 * Imagem do mapa montada por partes (satélite + talhões + nomes à esquerda; legenda, produtos e fazendas à direita).
 * "Fotografar" a página inteira trava com o mapa (milhares de talhões e imagens de outro servidor).
 */
// Exportação: o mapa é desenhado de novo, fora da tela, num tamanho fixo grande e em dobro de resolução
// (linhas nítidas e satélite um nível de zoom mais detalhado), mostrando a mesma região vista na tela.
const EXP_W = 1400, EXP_H = 990, EXP_ESC = 2;

async function desenharMapaExportacao(): Promise<{ cv: HTMLCanvasElement; semSat: boolean }> {
  if (!mapa || !ctxDesenho) throw new Error('mapa não carregado');
  const c = ctxDesenho;
  const div = document.createElement('div');
  div.style.cssText = `position:fixed;left:-${EXP_W * 3}px;top:0;width:${EXP_W}px;height:${EXP_H}px;`;
  document.body.appendChild(div);
  const Br = L.Browser as { retina: boolean }; const retinaAntes = Br.retina; Br.retina = true;
  let m2: L.Map | null = null;
  try {
    m2 = L.map(div, { preferCanvas: true, zoomControl: false, attributionControl: false, zoomSnap: 0, fadeAnimation: false, zoomAnimation: false, markerZoomAnimation: false, inertia: false });
    m2.fitBounds(mapa.getBounds(), { padding: [0, 0] });
    let carregou: Promise<void> = Promise.resolve();
    if (c.pref.sat) {
      const tl = L.tileLayer(ESRI, { maxZoom: 19, maxNativeZoom: 18, crossOrigin: 'anonymous', detectRetina: true });
      carregou = new Promise((ok) => { tl.once('load', () => ok()); setTimeout(ok, 25000); });
      tl.addTo(m2);
    }
    camadasTalhoes(m2, L.canvas({ padding: 0 }), c);
    await carregou;
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const cv = document.createElement('canvas'); cv.width = EXP_W * EXP_ESC; cv.height = EXP_H * EXP_ESC;
    const g = cv.getContext('2d')!; g.scale(EXP_ESC, EXP_ESC);
    g.fillStyle = '#22301f'; g.fillRect(0, 0, EXP_W, EXP_H);
    const r0 = div.getBoundingClientRect();
    const pos = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left - r0.left, y: r.top - r0.top, w: r.width, h: r.height }; };
    let desenhou = 0, falhou = 0;
    for (const img of div.querySelectorAll<HTMLImageElement>('.leaflet-tile-pane img.leaflet-tile')) {
      if (!img.complete || !img.naturalWidth) { falhou++; continue; }
      const p = pos(img); try { g.drawImage(img, p.x, p.y, p.w, p.h); desenhou++; } catch { falhou++; }
    }
    for (const k of div.querySelectorAll<HTMLCanvasElement>('.leaflet-overlay-pane canvas')) { const p = pos(k); g.drawImage(k, p.x, p.y, p.w, p.h); }
    g.font = '700 14px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 3.5; g.strokeStyle = 'rgba(0,0,0,.85)'; g.fillStyle = '#fff';
    for (const n of nomesFazendas(c, m2.getZoom())) { const pt = m2.latLngToContainerPoint(n.ll); g.strokeText(n.txt, pt.x, pt.y); g.fillText(n.txt, pt.x, pt.y); }
    const semSat = c.pref.sat && !desenhou;
    const fonte = !c.pref.sat ? 'Sem fundo de satélite' : semSat ? 'Satélite indisponível para a imagem' : FONTE_ESRI;
    g.font = '12px system-ui, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'bottom'; g.lineWidth = 3; g.strokeText(fonte, EXP_W - 10, EXP_H - 8); g.fillText(fonte, EXP_W - 10, EXP_H - 8);
    // escala gráfica
    const mpp = 40075016.686 * Math.cos((m2.getCenter().lat * Math.PI) / 180) / (256 * 2 ** m2.getZoom());
    const alvo = mpp * 160; const passo = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000].reduce((a, v) => (v <= alvo ? v : a), 100); const px = passo / mpp;
    g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(12, EXP_H - 30, px, 5); g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = 1; g.strokeRect(12, EXP_H - 30, px, 5);
    g.textAlign = 'left'; g.font = '700 12px system-ui, sans-serif'; g.lineWidth = 3; g.strokeText(passo >= 1000 ? `${passo / 1000} km` : `${passo} m`, 12, EXP_H - 34); g.fillText(passo >= 1000 ? `${passo / 1000} km` : `${passo} m`, 12, EXP_H - 34);
    try { cv.toDataURL('image/png', 0); } catch { throw new Error('o navegador bloqueou o satélite na imagem: desligue a camada Satélite e tente de novo'); }
    void falhou;
    return { cv, semSat };
  } finally { Br.retina = retinaAntes; m2?.remove(); div.remove(); }
}

/** Mapa + lateral (cabeçalho, legenda, produtos, por fazenda) numa só imagem. */
async function montarImagemMapa(raiz: HTMLElement) {
  const lado = raiz.querySelector('.mapa-lado') as HTMLElement | null;
  if (!lado) throw new Error('tela do mapa não encontrada');
  const { cv: mapaCv, semSat } = await desenharMapaExportacao();
  lado.classList.add('exportando-lado');
  const ag = new Date();
  const ger = lado.querySelector('[data-mapa-gerado]') as HTMLElement;
  ger.innerHTML = `Gerado em ${esc(ag.toLocaleDateString('pt-BR'))} ${esc(ag.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}${estado.ds.origemBase === 'propria' ? '' : ' · <b>DADOS DE DEMONSTRAÇÃO</b>'}`;
  let ladoCv: HTMLCanvasElement;
  try { ladoCv = await toCanvas(lado, { pixelRatio: 2.6, backgroundColor: '#f3f5f9', skipFonts: true, filter: (n) => !(n instanceof HTMLElement && (n.dataset.semExportar !== undefined || n.classList.contains('mapa-filtros'))) }); }
  finally { lado.classList.remove('exportando-lado'); }
  const pad = 32, W = ladoCv.width + mapaCv.width + pad * 3, H = Math.max(ladoCv.height, mapaCv.height) + pad * 2;
  const fin = document.createElement('canvas'); fin.width = W; fin.height = H; const f = fin.getContext('2d')!;
  f.fillStyle = '#f3f5f9'; f.fillRect(0, 0, W, H); f.drawImage(ladoCv, pad, pad); f.drawImage(mapaCv, ladoCv.width + pad * 2, pad);
  return { fin, semSat };
}

async function baixar(blob: Blob, arquivo: string, tipo: string) {
  const file = new File([blob], arquivo, { type: tipo });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare && nav.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches) await nav.share({ files: [file], title: 'Mapa de aplicação' });
  else { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = arquivo; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); }
}

async function salvarMapa(raiz: HTMLElement, b: HTMLButtonElement, formato: 'png' | 'pdf') {
  const rot = b.innerHTML; raiz.querySelectorAll<HTMLButtonElement>('[data-mapa-img]').forEach((x) => { x.disabled = true; }); b.textContent = formato === 'pdf' ? 'Gerando PDF…' : 'Gerando imagem…';
  try {
    const { fin, semSat } = await montarImagemMapa(raiz);
    if (formato === 'png') {
      const blob: Blob | null = await new Promise((ok) => fin.toBlob(ok, 'image/png'));
      if (!blob) throw new Error('o navegador não gerou a imagem');
      await baixar(blob, `mapa-aplicacao-${hojeISO()}.png`, 'image/png');
    } else {
      const jpg: Blob | null = await new Promise((ok) => fin.toBlob(ok, 'image/jpeg', 0.93));
      if (!jpg) throw new Error('o navegador não gerou a imagem');
      const m = await carregarMotor<{ pdfImagem(j: Uint8Array, t: string, a4?: boolean): Promise<Uint8Array> }>('motor-export', '__motorExport');
      const bytes = await m.pdfImagem(new Uint8Array(await jpg.arrayBuffer()), 'Mapa de aplicação', true);
      await baixar(new Blob([bytes as BlobPart], { type: "application/pdf" }), `mapa-aplicacao-${hojeISO()}.pdf`, 'application/pdf');
    }
    toast(`${formato === 'pdf' ? 'PDF gerado' : 'Imagem gerada'}${semSat ? ' (sem o satélite: o servidor de imagens não liberou)' : ''}.`, 'ok');
  } catch (er) {
    if ((er as Error).name !== 'AbortError') toast(`Não foi possível gerar ${formato === 'pdf' ? 'o PDF' : 'a imagem'}: ${(er as Error).message}`, 'erro');
  } finally { raiz.querySelectorAll<HTMLButtonElement>('[data-mapa-img]').forEach((x) => { x.disabled = false; }); b.innerHTML = rot; }
}

function importar(raiz: HTMLElement) {
  const m = abrirModal('Importar mapa de talhões (KML)', `
    <p class="nota">Escolha o KML do mapa da safra, com um polígono por talhão e os campos <b>cod_zona</b> e <b>cod_talhao</b>. Entram <b>todas as fazendas</b> do arquivo. O mapa fica guardado à parte, na nuvem, e só quem tem acesso vê. Ele substitui o mapa anterior. Os talhões do app são ligados pela zona (= código da fazenda) e pelo número do talhão. Nada muda nas OS nem nos lançamentos.</p>
    <label class="btn btn-pri">${icone('camadas', 15)} Escolher arquivo .kml<input type="file" accept=".kml" data-mi="arq" hidden></label>
    <div data-mi="res"></div>`, { largura: 'lg', rodapeHTML: '<button class="btn btn-sec" data-fechar>Cancelar</button><button class="btn btn-pri" data-mi="ok" disabled>Salvar mapa</button>' });
  let novo: MapaBase | null = null;
  const res = m.el.querySelector('[data-mi="res"]') as HTMLElement;
  m.el.querySelector('[data-mi="arq"]')!.addEventListener('change', async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
    res.innerHTML = '<p class="muted">Lendo o mapa…</p>';
    const l = lerMapaTalhoes(await f.text());
    if (l.erros.length) { res.innerHTML = aviso('critico', l.erros.map(esc).join('<br>')); novo = null; return; }
    novo = paraMapaBase(l, f.name, new Date().toISOString());
    const ds = estado.ds; const cods = new Set(ds.fazendas.map((x) => chaveMapa(x.codigo, '0').split('|')[0]));
    const zonas = new Set(novo.talhoes.map((t) => t.z));
    const ligadas = [...zonas].filter((z) => cods.has(z)).length;
    const kb = Math.round(JSON.stringify(novo).length / 1024);
    res.innerHTML = `<div class="chips-info"><span>Talhões <b>${fmtNum(novo.talhoes.length, 0)}</b></span><span>Zonas (fazendas) <b>${zonas.size}</b></span><span>Fazendas do app achadas no mapa <b>${ligadas}</b> de ${ds.fazendas.length}</span><span>Restrição de voo <b>${novo.talhoes.filter((t) => t.rv).length}</b></span><span>Tamanho <b>${fmtNum(kb / 1024, 1)} MB</b></span></div>`;
    (m.el.querySelector('[data-mi="ok"]') as HTMLButtonElement).disabled = false;
  });
  m.el.querySelector('[data-mi="ok"]')!.addEventListener('click', async (e) => {
    if (!novo) return; const b = e.currentTarget as HTMLButtonElement; b.disabled = true; b.textContent = 'Salvando…';
    try { base = await salvarMapaBase(novo); avisoBase = ''; m.fechar(); toast(`Mapa salvo: ${fmtNum(base.talhoes.length, 0)} talhões.`, 'ok'); desenharTela(raiz); }
    catch (er) { res.insertAdjacentHTML('beforeend', aviso('critico', esc((er as Error).message))); b.disabled = false; b.textContent = 'Salvar mapa'; }
  });
}

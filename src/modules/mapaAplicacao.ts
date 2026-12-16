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
  const acoes = `${ehGestor() ? `<button type="button" class="btn btn-sec" data-mapa-imp>${icone('rota', 15)} ${base ? 'Atualizar mapa (KML)' : 'Importar mapa (KML)'}</button>` : ''}<button type="button" class="btn btn-sec" data-mapa-img ${todos.length ? '' : 'disabled'}>${icone('camadas', 15)} Salvar imagem</button>`;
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
  const grupo: L.Polygon[] = [];
  const restr = L.layerGroup().addTo(mapa);
  const fz = estado.ds.fazendas;
  for (const t of visiveis) {
    const i = infoDe(t); const s = i?.situacao ?? 'fora'; const pinta = pref.sit && s !== 'fora';
    const pl = L.polygon(t.p, { renderer: cv, color: '#ffffff', weight: pinta ? 0.9 : comFoco ? 0.5 : 1, opacity: pinta || !comFoco ? 0.95 : 0.28, fillColor: pinta ? corSit(s) : '#000', fillOpacity: pinta ? 0.6 : 0.001 });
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
    pl.addTo(mapa); grupo.push(pl);
    if (pref.rv && t.rv && (pref.rvTodas || !comFoco || zonasFoco.has(t.z))) L.polygon(t.p, { renderer: cv, color: '#ff3b30', weight: comFoco && !pref.rvTodas ? 1.2 : 1.6, opacity: comFoco && !pref.rvTodas ? 0.75 : 1, dashArray: '3 3', fill: false, interactive: false }).addTo(restr);
  }
  // nomes das fazendas: com uma fazenda escolhida ou com zoom de perto (senão embolam)
  const nomes = L.layerGroup().addTo(mapa);
  const desenharNomes = () => {
    nomes.clearLayers();
    // com talhões pintados: só os nomes dessas fazendas (sempre, se forem poucas); sem: todas, de perto
    const poucas = comFoco && zonasFoco.size <= 25;
    if (!pref.nomes || !mapa || (!(pref.zona && pref.zona !== '*camp') && !poucas && mapa.getZoom() < 12.5)) return;
    const porZ = new Map<string, TalhaoBase[]>(); for (const t of comFoco ? visiveis.filter((x) => zonasFoco.has(x.z)) : visiveis) (porZ.get(t.z) ?? porZ.set(t.z, []).get(t.z)!).push(t);
    for (const [z, ts] of porZ) {
      let la = 0, lo = 0, n = 0; for (const t of ts) for (const p of t.p) { la += p[0]; lo += p[1]; n++; }
      L.tooltip({ permanent: true, direction: 'center', className: 'mapa-nome-l' }).setLatLng([la / n, lo / n]).setContent(`${esc(z)} · ${esc(ts[0].n.replace(/^(Fazenda|S[íi]tio) /i, ''))}`).addTo(nomes);
    }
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
  raiz.querySelector('[data-mapa-img]')?.addEventListener('click', (e) => { void salvarImagemMapa(raiz, e.currentTarget as HTMLButtonElement); });
}

/**
 * Imagem do mapa montada por partes (satélite + talhões + nomes à esquerda; legenda, produtos e fazendas à direita).
 * "Fotografar" a página inteira trava com o mapa (milhares de talhões e imagens de outro servidor).
 */
async function salvarImagemMapa(raiz: HTMLElement, b: HTMLButtonElement) {
  const box = raiz.querySelector('#mapa-leaflet') as HTMLElement | null; const lado = raiz.querySelector('.mapa-lado') as HTMLElement | null;
  if (!box || !lado || !mapa) return;
  const rot = b.innerHTML; b.disabled = true; b.textContent = 'Gerando imagem…';
  try {
    const r0 = box.getBoundingClientRect(); const esc2 = 2;
    const mapaCv = document.createElement('canvas'); mapaCv.width = Math.round(r0.width * esc2); mapaCv.height = Math.round(r0.height * esc2);
    const g = mapaCv.getContext('2d')!; g.scale(esc2, esc2);
    g.fillStyle = '#22301f'; g.fillRect(0, 0, r0.width, r0.height);
    const pos = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left - r0.left, y: r.top - r0.top, w: r.width, h: r.height }; };
    let semSat = false, desenhou = 0;
    for (const img of box.querySelectorAll<HTMLImageElement>('.leaflet-tile-pane img.leaflet-tile')) {
      if (!img.complete || !img.naturalWidth) continue; const p = pos(img);
      try { g.drawImage(img, p.x, p.y, p.w, p.h); desenhou++; } catch { semSat = true; }
    }
    for (const c of box.querySelectorAll<HTMLCanvasElement>('.leaflet-overlay-pane canvas')) { const p = pos(c); g.drawImage(c, p.x, p.y, p.w, p.h); }
    g.font = '700 12px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.85)'; g.fillStyle = '#fff';
    for (const t of box.querySelectorAll<HTMLElement>('.mapa-nome-l')) { const p = pos(t); g.strokeText(t.textContent ?? '', p.x + p.w / 2, p.y + p.h / 2); g.fillText(t.textContent ?? '', p.x + p.w / 2, p.y + p.h / 2); }
    const fonte = semSat ? 'Satélite indisponível para a imagem' : desenhou ? FONTE_ESRI : 'Sem fundo de satélite';
    g.font = '11px system-ui, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'bottom'; g.lineWidth = 3; g.strokeText(fonte, r0.width - 8, r0.height - 6); g.fillText(fonte, r0.width - 8, r0.height - 6);
    try { mapaCv.toDataURL(); } catch { throw new Error('o navegador bloqueou o satélite na imagem: desligue a camada Satélite e tente de novo'); }
    // lateral (legenda, produtos, por fazenda) com o cabeçalho
    lado.classList.add('exportando-lado');
    const ag = new Date();
    const cab = lado.querySelector('.mapa-img-cab') as HTMLElement; const ger = cab.querySelector('[data-mapa-gerado]') as HTMLElement;
    ger.innerHTML = `Gerado em ${esc(ag.toLocaleDateString('pt-BR'))} ${esc(ag.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}${estado.ds.origemBase === 'propria' ? '' : ' · <b>DADOS DE DEMONSTRAÇÃO</b>'}`;
    let ladoCv: HTMLCanvasElement;
    try { ladoCv = await toCanvas(lado, { pixelRatio: esc2, backgroundColor: '#f3f5f9', skipFonts: true, filter: (n) => !(n instanceof HTMLElement && (n.dataset.semExportar !== undefined || n.classList.contains('mapa-filtros'))) }); }
    finally { lado.classList.remove('exportando-lado'); }
    const pad = 16 * esc2, W = ladoCv.width + mapaCv.width + pad * 3, H = Math.max(ladoCv.height, mapaCv.height) + pad * 2;
    const fin = document.createElement('canvas'); fin.width = W; fin.height = H; const f = fin.getContext('2d')!;
    f.fillStyle = '#f3f5f9'; f.fillRect(0, 0, W, H); f.drawImage(ladoCv, pad, pad); f.drawImage(mapaCv, ladoCv.width + pad * 2, pad);
    const blob: Blob | null = await new Promise((ok) => fin.toBlob(ok, 'image/png'));
    if (!blob) throw new Error('o navegador não gerou a imagem');
    const arquivo = `mapa-aplicacao-${hojeISO()}.png`; const file = new File([blob], arquivo, { type: 'image/png' });
    const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    if (nav.canShare && nav.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches) await nav.share({ files: [file], title: 'Mapa de aplicação' });
    else { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = arquivo; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); }
    toast(semSat ? 'Imagem gerada (sem o satélite: o servidor de imagens não liberou).' : 'Imagem gerada.', 'ok');
  } catch (er) {
    if ((er as Error).name !== 'AbortError') toast(`Não foi possível gerar a imagem: ${(er as Error).message}`, 'erro');
  } finally { b.disabled = false; b.innerHTML = rot; }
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

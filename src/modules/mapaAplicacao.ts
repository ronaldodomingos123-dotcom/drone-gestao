/** Mapa de aplicação: contornos dos talhões (KML) pintados pela situação na campanha. */
import { mapaAplicacao, SITUACOES, type MapaAplicacao, type TalhaoMapa } from '../domain/mapaAplicacao';
import { estado } from '../state';
import { aviso, cabecalhoPagina } from '../ui/components';
import { esc, fmtData, fmtNum, hojeISO } from '../ui/dom';
import { icone } from '../ui/icons';
import { exportarPNG } from '../ui/exportar';
import { PREFIXO } from '../data/repository';

const K = `${PREFIXO}mapa-filtro`;
const lerPref = (): { campanhaId: string; fazendaId: string } => { try { return { campanhaId: '', fazendaId: '', ...JSON.parse(localStorage.getItem(K) ?? '{}') }; } catch { return { campanhaId: '', fazendaId: '' }; } };
const cor = (s: string) => SITUACOES.find((x) => x.id === s)?.cor ?? '#ccc';
const ha = (v: number) => `${fmtNum(v, 2)} ha`;

export function renderMapaAplicacao(raiz: HTMLElement) {
  const ds = estado.ds;
  const pref = lerPref();
  const camps = [...ds.campanhas].sort((a, b) => (b.inicio ?? '').localeCompare(a.inicio ?? ''));
  if (!camps.some((c) => c.id === pref.campanhaId)) pref.campanhaId = camps[0]?.id ?? '';
  const m = mapaAplicacao(ds, pref.campanhaId, pref.fazendaId);
  const fzOpc = ds.fazendas.filter((f) => ds.ordens.some((o) => o.fazendaId === f.id && o.campanhaId === pref.campanhaId && o.status !== 'cancelada')).sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true }));
  if (pref.fazendaId && !fzOpc.some((f) => f.id === pref.fazendaId)) pref.fazendaId = '';
  const camp = ds.campanhas.find((c) => c.id === pref.campanhaId);
  const fz = ds.fazendas.find((f) => f.id === pref.fazendaId);
  const semCont = m.fazendas.reduce((t, f) => t + f.semContorno, 0);
  raiz.innerHTML = `${cabecalhoPagina('Mapa de aplicação', 'Talhões do mapa (KML) pintados pela situação na campanha: aplicado, em parte, a aplicar e obstáculo', `<button type="button" class="btn btn-sec" data-mapa-img>${icone('camadas', 15)} Salvar imagem</button>`)}
    <section class="cartao mapa-filtros">
      <label class="f-campo"><span>Campanha</span><select data-mf="campanhaId">${camps.map((c) => `<option value="${esc(c.id)}" ${c.id === pref.campanhaId ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
      <label class="f-campo"><span>Fazenda</span><select data-mf="fazendaId"><option value="">Todas da campanha (${fzOpc.length})</option>${fzOpc.map((f) => `<option value="${esc(f.id)}" ${f.id === pref.fazendaId ? 'selected' : ''}>${esc(f.codigo)} · ${esc(f.nome)}</option>`).join('')}</select></label>
    </section>
    <div id="mapa-img">
      <div class="mapa-img-cab"><div><h1>Mapa de aplicação</h1><p>${esc(camp?.nome ?? '')}${fz ? ` · ${esc(fz.codigo)} · ${esc(fz.nome)}` : ' · todas as fazendas da campanha'}</p></div><small data-mapa-gerado></small></div>
      ${!m.talhoes.length ? aviso('atencao', ds.talhoes.some((t) => t.poligono?.length) ? 'Nenhum talhão com contorno nas fazendas desta campanha. Confira se o mapa (KML) cobre essas fazendas.' : 'Ainda não há contornos de talhões. Importe o mapa em <b>Fazendas e talhões → Importar mapa de talhões (KML)</b>.') : `
      <div class="mapa-grade">
        <section class="cartao mapa-cartao"><div class="mapa-svg" id="mapa-svg">${svgMapa(m)}</div><div class="mapa-tip" hidden></div></section>
        <aside class="mapa-lado">
          <section class="cartao"><h3>Situação dos talhões</h3><ul class="mapa-leg">${SITUACOES.map((s) => `<li><i style="background:${s.cor}"></i><span>${esc(s.rotulo)}</span><b>${m.resumo[s.id].n}</b><small>${esc(ha(m.resumo[s.id].ha))}</small></li>`).join('')}<li><i class="hach"></i><span>Restrição de voo (no mapa)</span><b>${m.talhoes.filter((t) => t.restricaoVoo).length}</b><small></small></li></ul>
          ${semCont ? `<p class="nota">${semCont} talhão(ões) programado(s) sem contorno no mapa não aparecem.</p>` : ''}</section>
          <section class="cartao"><h3>Produtos da campanha</h3><p class="mapa-camp">${esc(camp?.nome ?? '')}${fz ? ` · ${esc(fz.codigo)} · ${esc(fz.nome)}` : ''}</p>
            ${m.produtos.length ? `<table class="tabela tabela-simples mapa-tab"><thead><tr><th>Produto</th><th class="dir">Dose</th><th class="dir">Usado</th></tr></thead><tbody>${m.produtos.map((p) => `<tr><td><b>${esc(p.nome)}</b>${p.codigo || p.classe ? `<small class="mapa-sub">${esc([p.codigo, p.classe].filter(Boolean).join(' · '))}</small>` : ''}</td><td class="dir">${p.dose === null ? '—' : `${esc(fmtNum(p.dose, 3))} ${esc(p.unidadeDose)}`}</td><td class="dir">${esc(fmtNum(p.quantidade, 2))} ${esc(p.unidade)}<small class="mapa-sub">em ${esc(fmtNum(p.areaHa, 2))} ha</small></td></tr>`).join('')}</tbody></table>
            <p class="nota">Usado = dose (real, senão a planejada) × área aplicada${fz ? ' nesta fazenda' : ' na campanha'}.</p>` : '<p class="nota">Nenhum produto cadastrado na calda desta campanha.</p>'}</section>
          <section class="cartao"><h3>Por fazenda</h3><table class="tabela tabela-simples mapa-tab"><thead><tr><th>Fazenda</th><th class="dir">Aplicado</th><th class="dir">%</th></tr></thead><tbody>${m.fazendas.map((f) => `<tr><td><b>${esc(f.codigo)}</b> ${esc(f.nome)}</td><td class="dir">${esc(fmtNum(f.aplicadoHa, 2))} / ${esc(fmtNum(f.programadoHa, 2))}</td><td class="dir">${f.programadoHa > 0 ? esc(fmtNum((f.aplicadoHa / f.programadoHa) * 100, 0)) + '%' : '—'}</td></tr>`).join('')}</tbody></table></section>
        </aside>
      </div>`}
    </div>`;
  ligar(raiz, m);
}

function svgMapa(m: MapaAplicacao): string {
  const pts = m.talhoes.flatMap((t) => t.poligono);
  const lat0 = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const kx = Math.cos((lat0 * Math.PI) / 180);
  const xs = pts.map((p) => p[0] * kx), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const W = 1000, pad = 24, esc_ = Math.min((W - 2 * pad) / (x1 - x0 || 1e-6), 1e9);
  const H0 = (y1 - y0) * esc_ + 2 * pad, H = Math.max(260, Math.min(1400, H0));
  const s2 = Math.min(esc_, (H - 2 * pad) / (y1 - y0 || 1e-6));
  const ox = (W - (x1 - x0) * s2) / 2, oy = (H - (y1 - y0) * s2) / 2;
  const P = (p: [number, number]) => `${(ox + (p[0] * kx - x0) * s2).toFixed(1)},${(oy + (y1 - p[1]) * s2).toFixed(1)}`;
  const rotular = m.talhoes.length <= 160;
  const centro = (t: TalhaoMapa) => { const n = t.poligono.length; const cx = t.poligono.reduce((s, p) => s + p[0], 0) / n, cy = t.poligono.reduce((s, p) => s + p[1], 0) / n; return P([cx, cy]).split(','); };
  const polis = m.talhoes.map((t, i) => `<polygon class="mapa-t" data-t="${i}" points="${t.poligono.map(P).join(' ')}" fill="${cor(t.situacao)}" stroke="#ffffff" stroke-width="1.2"${t.restricaoVoo ? ' data-restr="1"' : ''}/>${t.restricaoVoo ? `<polygon points="${t.poligono.map(P).join(' ')}" fill="url(#hach)" pointer-events="none"/>` : ''}`).join('');
  const rot = rotular ? m.talhoes.map((t) => { const [x, y] = centro(t); return `<text x="${x}" y="${y}" class="mapa-rot" text-anchor="middle" dominant-baseline="middle">${esc(t.codigo)}</text>`; }).join('') : '';
  // nome da fazenda no centro de cada grupo
  const nomesFz = m.fazendas.filter((f) => f.comContorno).map((f) => {
    const ts = m.talhoes.filter((t) => t.fazendaId === f.id).flatMap((t) => t.poligono);
    const cx = ts.reduce((s, p) => s + p[0], 0) / ts.length, ymax = Math.max(...ts.map((p) => p[1]));
    const [x, y] = P([cx, ymax]).split(',');
    return `<text x="${x}" y="${Math.max(14, Number(y) - 8)}" class="mapa-fz" text-anchor="middle">${esc(f.codigo)} · ${esc(f.nome)}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H.toFixed(0)}" width="100%" role="img" aria-label="Mapa dos talhões pela situação da aplicação"><defs><pattern id="hach" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#7a1d14" stroke-width="1" opacity=".35"/></pattern></defs>${polis}${rot}${m.fazendas.length > 1 ? nomesFz : ''}</svg>`;
}

function ligar(raiz: HTMLElement, m: MapaAplicacao) {
  raiz.querySelectorAll<HTMLSelectElement>('[data-mf]').forEach((s) => s.addEventListener('change', () => {
    const p = lerPref(); (p as Record<string, string>)[s.dataset.mf!] = s.value; if (s.dataset.mf === 'campanhaId') p.fazendaId = '';
    try { localStorage.setItem(K, JSON.stringify(p)); } catch { /* opcional */ }
    renderMapaAplicacao(raiz);
  }));
  const tip = raiz.querySelector('.mapa-tip') as HTMLElement | null;
  const svg = raiz.querySelector('#mapa-svg') as HTMLElement | null;
  if (tip && svg) {
    const mostrar = (e: PointerEvent) => {
      const el = (e.target as Element).closest('[data-t]'); if (!el) { tip.hidden = true; return; }
      const t = m.talhoes[Number(el.getAttribute('data-t'))]; const fz = estado.ds.fazendas.find((f) => f.id === t.fazendaId);
      tip.innerHTML = `<b>${esc(fz?.codigo ?? '')} · ${esc(fz?.nome ?? '')} — talhão ${esc(t.codigo)}</b>
        <span><i style="background:${cor(t.situacao)}"></i>${esc(SITUACOES.find((s) => s.id === t.situacao)!.rotulo)}${t.pct !== null ? ` · ${esc(fmtNum(t.pct * 100, 0))}%` : ''}</span>
        ${t.campanha ? `<span>Campanha ${esc(t.campanha)}</span>` : ''}
        <span>Aplicado ${esc(ha(t.aplicadoHa))}${t.programadoHa ? ` de ${esc(ha(t.programadoHa))}` : ''} · área ${esc(ha(t.areaHa))}</span>
        ${t.os.length ? `<span>OS ${esc(t.os.join(', '))}</span>` : ''}${t.ultimaData ? `<span>Última aplicação ${esc(fmtData(t.ultimaData))}${t.drones.length ? ` · ${esc(t.drones.join(', '))}` : ''}</span>` : ''}${t.produtos.length ? `<span class="prods">${t.aplicadoHa > 0 ? 'Produtos' : 'Produtos previstos'}: ${t.produtos.map((p) => `${esc(p.nome)} ${esc(fmtNum(p.dose, 3))} ${esc(p.unidade)}`).join(' · ')}</span>` : ''}${t.restricaoVoo ? '<span class="restr">Restrição de voo no mapa</span>' : ''}`;
      const r = svg.getBoundingClientRect(); tip.hidden = false;
      const x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
      tip.style.left = `${Math.min(x, r.width - tip.offsetWidth - 6)}px`; tip.style.top = `${Math.min(y, r.height - tip.offsetHeight - 6)}px`;
      raiz.querySelectorAll('.mapa-t.ativo').forEach((x2) => x2.classList.remove('ativo')); el.classList.add('ativo');
    };
    svg.addEventListener('pointermove', mostrar); svg.addEventListener('pointerdown', mostrar);
    svg.addEventListener('pointerleave', () => { tip.hidden = true; raiz.querySelectorAll('.mapa-t.ativo').forEach((x2) => x2.classList.remove('ativo')); });
  }
  raiz.querySelector('[data-mapa-img]')?.addEventListener('click', async (e) => {
    const el = raiz.querySelector('#mapa-img') as HTMLElement; const b = e.currentTarget as HTMLButtonElement;
    const ag = new Date(); const g = el.querySelector('[data-mapa-gerado]') as HTMLElement;
    g.innerHTML = `Gerado em ${esc(ag.toLocaleDateString('pt-BR'))} ${esc(ag.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}${estado.ds.origemBase === 'propria' ? '' : '<br><b>DADOS DE DEMONSTRAÇÃO — fictícios</b>'}`;
    el.style.setProperty('--larg-tela', `${Math.round(el.getBoundingClientRect().width)}px`);
    el.classList.add('exportando');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 120))));
    try { await exportarPNG(el, `mapa-aplicacao-${hojeISO()}.png`, 'Mapa de aplicação', b, ['mapa-tip']); } finally { el.classList.remove('exportando'); }
  });
}

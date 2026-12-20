/**
 * Relatórios → Caderno de calda. Registro de cada calda no turno e, no fim, o texto para o WhatsApp,
 * o informativo por OS e a tabela para o Excel. Os turnos ficam no dataset (`cadernoCalda`) e sincronizam com a nuvem.
 */
import { alterar, estado } from '../state';
import { novoId } from '../data/repository';
import { podeGravar } from '../data/nuvem';
import { cabecalhoPagina, aviso } from '../ui/components';
import { esc, hojeISO, toast } from '../ui/dom';
import { icone } from '../ui/icons';
import {
  classeDeltaT, deltaT, informativo, insumosPorOS, linhaOS, metaAcumulada, novoTurno, num, realInformado, tabelaExcel, textoWhatsApp,
  type CaldaReg, type OSCaderno, type TurnoCalda,
} from '../domain/cadernoCalda';

const fmt = (x: number, d = 2) => (Number.isFinite(x) ? x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
const fHa = (x: number) => fmt(x, x % 1 ? 2 : 0);
const agora = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const K_ABA = 'dap-proto-v1:caderno-aba', K_TURNO = 'dap-proto-v1:caderno-turno';
const lerLS = (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } };
const gravarLS = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sem persistência */ } };

const turnos = (): TurnoCalda[] => [...(estado.ds.cadernoCalda ?? [])].sort((a, b) => (b.dia || '').localeCompare(a.dia || '') || (b.atualizado || '').localeCompare(a.atualizado || ''));

let T: TurnoCalda | null = null; // turno aberto (cópia de trabalho)
let timer: ReturnType<typeof setTimeout> | null = null;
let avisouErro = false;

/** Grava o turno aberto no dataset (com atraso curto enquanto digita). */
function salvar(ja = false) {
  if (!T) return;
  T.atualizado = new Date().toISOString();
  const t = JSON.parse(JSON.stringify(T)) as TurnoCalda;
  const fazer = () => {
    timer = null;
    const erro = alterar((ds) => {
      const l = ds.cadernoCalda ?? (ds.cadernoCalda = []);
      const i = l.findIndex((x) => x.id === t.id);
      if (i >= 0) l[i] = t; else l.push(t);
    });
    if (erro) { if (!avisouErro) toast(erro, 'erro'); avisouErro = true; } else avisouErro = false;
  };
  if (timer) clearTimeout(timer);
  if (ja) fazer(); else timer = setTimeout(fazer, 700);
}
window.addEventListener('hashchange', () => { if (timer) { clearTimeout(timer); timer = null; salvar(true); } });

/** OS para sugerir: abertas e em execução primeiro, depois as concluídas nos últimos 15 dias. */
function catalogoOS() {
  const { ds } = estado;
  const lim = new Date(Date.now() - 15 * 864e5).toISOString().slice(0, 10);
  return ds.ordens.filter((o) => o.status !== 'cancelada' && (o.status !== 'concluida' || (o.emissao ?? '') >= lim))
    .map((o) => { const f = ds.fazendas.find((x) => x.id === o.fazendaId); return { os: o.numero, faz: f?.nome ?? '', zona: f?.codigo ?? '' }; });
}

export function renderCaderno(raiz: HTMLElement) {
  if (timer) { clearTimeout(timer); salvar(true); }
  const lista = turnos();
  const pedido = lerLS(K_TURNO);
  const achado = lista.find((t) => t.id === pedido) ?? lista[0];
  T = achado ? JSON.parse(JSON.stringify(achado)) : null;
  const lideres = [...new Set([...estado.ds.colaboradores.filter((c) => c.ativo).map((c) => c.nome), ...lista.map((t) => t.lider).filter(Boolean)])];

  raiz.innerHTML = `${cabecalhoPagina('Caderno de calda', 'Registre cada calda na hora em que prepara. O relatório sai pronto no fim do turno.', `<a class="btn btn-sec" href="#/relatorios">${icone('esq', 15)} Relatórios</a>`)}
    ${podeGravar() ? '' : aviso('atencao', 'Seu acesso é só de leitura: você vê os turnos, mas não grava alterações.')}
    <div id="cad"></div>
    <datalist id="cad-osCat">${catalogoOS().map((c) => `<option value="${esc(c.os)}">${esc(c.faz)}</option>`).join('')}</datalist>
    <datalist id="cad-lideres">${lideres.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>`;
  const host = raiz.querySelector('#cad') as HTMLElement;

  const desenhar = () => {
    const y = window.scrollY;
    if (!T) {
      host.innerHTML = `<section class="cartao cad-vazio"><h2>Nenhum turno ainda</h2><p class="vazio-txt">Comece o turno para registrar as caldas. Data, líder e taxa podem ser ajustados depois.</p>
        <button class="btn btn-pri" data-a="novo-turno">${icone('mais', 16)} Começar turno</button></section>`;
      return;
    }
    const t = T, aba = lerLS(K_ABA) || 'caldas';
    host.innerHTML = `
      <section class="cartao cad-topo">
        <div class="form-grade compacta">
          <label class="campo"><span>Data</span><input type="date" data-top="dia" value="${esc(t.dia)}"></label>
          <label class="campo"><span>Turno</span><select data-top="per">${['Noturno', 'Diurno'].map((p) => `<option ${t.per === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
          <label class="campo"><span>Líder</span><input data-top="lider" list="cad-lideres" value="${esc(t.lider)}" placeholder="Nome"></label>
          <label class="campo"><span>Taxa (L/ha)</span><input data-top="taxa" type="number" inputmode="decimal" step="0.1" value="${esc(t.taxa)}"></label>
        </div>
      </section>
      <div class="kpis kpis-4 cad-kpis">
        <div class="kpi"><small>Calda preparada</small><b id="cad-kMeta"></b><small>ha (meta)</small></div>
        <div class="kpi"><small>Real aplicado</small><b id="cad-kReal"></b><small>ha (DJI)</small></div>
        <div class="kpi"><small>Caldas</small><b id="cad-kN"></b><small id="cad-kVol"></small></div>
        <div class="kpi"><small>Última condição</small><b id="cad-kDT"></b><small id="cad-kDTs"></small></div>
      </div>
      <nav class="cad-abas" role="tablist">${[['caldas', 'Caldas'], ['os', 'OS do turno'], ['rel', 'Relatório'], ['tur', 'Turnos']].map(([k, r]) => `<button role="tab" data-aba="${k}" aria-selected="${aba === k}">${r}</button>`).join('')}</nav>
      <section class="cad-view ${aba === 'caldas' ? 'on' : ''}" data-v="caldas">
        <div class="cartao cad-calda sobra"><div class="cad-ch"><h3>Sobra do turno anterior</h3><small>entra como a 1ª calda, sem saída de estoque</small></div>
          <div class="form-grade compacta">
            <label class="campo"><span>Sobra (ha)</span><input data-top="sobraHa" type="number" inputmode="decimal" step="0.01" value="${esc(t.sobraHa)}" placeholder="0"></label>
            <label class="campo"><span>Veio de</span><input data-top="sobraDe" value="${esc(t.sobraDe)}" placeholder="líder do turno anterior"></label>
            <label class="campo largo"><span>Receita da sobra</span><input data-top="sobraRec" value="${esc(t.sobraRec)}" placeholder="ex.: fungicida s/ Altacor"></label>
          </div></div>
        <div id="cad-lista">${t.caldas.map((c, i) => cartaoCalda(t, c, i)).join('')}</div>
        <button class="btn btn-pri cad-add" data-a="nova">${icone('mais', 16)} Nova calda</button>
        <div class="cartao cad-calda sobra"><div class="cad-ch"><h3>Fim do turno</h3><small>sobra na bomba passa para o próximo líder</small></div>
          <div class="form-grade compacta">
            <label class="campo"><span>Sobra na bomba (L)</span><input data-top="sobraL" type="number" inputmode="decimal" value="${esc(t.sobraL)}" placeholder="0"></label>
            <label class="campo"><span>Equivale a</span><input id="cad-sobraLha" readonly tabindex="-1"></label>
            <label class="campo largo"><span>Observações</span><input data-top="obs" value="${esc(t.obs)}" placeholder="paradas, chuva, manutenção…"></label>
          </div></div>
        <p class="cad-hint">Delta T calculado pela temperatura e umidade (bulbo úmido de Stull, 2011). Faixa boa para pulverizar: 2 a 8.</p>
      </section>
      <section class="cad-view ${aba === 'os' ? 'on' : ''}" data-v="os">
        <p class="cad-hint">Uma linha por OS/fazenda trabalhada no turno. Área e volume vêm do relatório do DJI; os hectares de calda (insumos) são somados das caldas.</p>
        <div class="cartao"><div class="tabela-rolagem"><table class="tabela tabela-simples cad-tos"><thead><tr><th>OS</th><th>Fazenda</th><th>Zona</th><th class="dir">Área aplicada (ha)</th><th class="dir">Vol. calda (L)</th><th class="dir">Taxa</th><th class="dir">Insumos (ha)</th><th class="dir">Erro</th><th></th></tr></thead>
          <tbody>${t.os.map((o) => linhaOSHtml(o)).join('')}</tbody></table></div>
          <button class="btn btn-sec cad-add" data-a="add-os">${icone('mais', 16)} Adicionar OS</button></div>
      </section>
      <section class="cad-view ${aba === 'rel' ? 'on' : ''}" data-v="rel">
        <div class="cartao"><div class="cad-ch"><h3>Mensagem do WhatsApp</h3><button class="btn btn-pri btn-peq" data-copiar="cad-wa">Copiar</button></div>
          <label class="campo"><span>Título da mensagem</span><input data-top="titulo" value="${esc(t.titulo)}"></label><pre id="cad-wa" class="cad-pre"></pre></div>
        <div class="cartao"><div class="cad-ch"><h3>Informativo do turno</h3><button class="btn btn-pri btn-peq" data-copiar="cad-inf">Copiar</button></div><pre id="cad-inf" class="cad-pre"></pre></div>
        <div class="cartao"><div class="cad-ch"><h3>Para colar no Excel</h3><button class="btn btn-sec btn-peq" data-copiar="cad-tsv">Copiar tabela</button></div><pre id="cad-tsv" class="cad-pre cad-mut"></pre></div>
      </section>
      <section class="cad-view ${aba === 'tur' ? 'on' : ''}" data-v="tur">
        <div class="cad-ch" style="margin:4px 0 8px"><h3>Turnos de todos os líderes</h3><button class="btn btn-pri" data-a="fechar-turno">Fechar turno e começar outro</button></div>
        <p class="cad-hint">Toque num turno para abrir. Os turnos ficam salvos no app e sincronizam com a nuvem. Ao fechar, a sobra na bomba vira a sobra do próximo turno.</p>
        <div class="cad-tl">${turnos().map((x) => { const m = metaAcumulada(x), r = realInformado(x), [yy, mo, d] = (x.dia || '--').split('-'); void yy;
          return `<div class="cad-tc ${x.id === t.id ? 'cur' : ''}" data-abrir="${esc(x.id)}"><b>${esc(d)}/${esc(mo)} · ${esc(x.per)} · ${esc(x.lider || 'sem líder')}</b><button class="cad-x" data-excluir="${esc(x.id)}" aria-label="Excluir turno">×</button><small>${x.caldas.length} caldas · meta ${fHa(m)} ha · real ${fmt(r)} ha${x.id === t.id ? ' · aberto' : ''}</small></div>`; }).join('') || '<p class="vazio-txt">Nenhum turno salvo ainda.</p>'}</div>
      </section>`;
    derivados();
    window.scrollTo(0, y);
  };

  /** Atualiza números e textos calculados sem redesenhar os campos (não tira o foco de quem digita). */
  const derivados = () => {
    if (!T) return;
    const t = T, tx = num(t.taxa) || 15, $ = (id: string) => host.querySelector('#' + id) as HTMLElement | null;
    const meta = metaAcumulada(t), real = realInformado(t), ult = t.caldas[t.caldas.length - 1];
    const x = ult ? deltaT(num(ult.t), num(ult.ur)) : NaN;
    $('cad-kMeta')!.textContent = fHa(meta);
    $('cad-kReal')!.textContent = Number.isFinite(real) ? fmt(real) : '—';
    $('cad-kN')!.textContent = String(t.caldas.length);
    $('cad-kVol')!.textContent = `${fmt(t.caldas.reduce((s, c) => s + (num(c.ha) || 0), 0) * tx, 0)} L novos`;
    $('cad-kDT')!.textContent = fmt(x, 1);
    $('cad-kDTs')!.textContent = `Delta T · ${classeDeltaT(x).txt}`;
    const sl = $('cad-sobraLha') as HTMLInputElement | null; if (sl) sl.value = num(t.sobraL) ? `${fmt(num(t.sobraL) / tx)} ha` : '';
    t.caldas.forEach((c, i) => {
      const el = host.querySelector(`.cad-calda[data-id="${c.id}"]`); if (!el) return;
      const dt = deltaT(num(c.t), num(c.ur)), k = classeDeltaT(dt);
      (el.querySelector('[data-tit]') as HTMLElement).textContent = `Calda ${i + 1} · ${fHa(num(c.ha))} ha`;
      (el.querySelector('[data-meta]') as HTMLElement).innerHTML = `Meta acumulada <b>${fmt(metaAcumulada(t, i), 0)}</b> · ${fmt((num(c.ha) || 0) * tx, 0)} L`;
      const b = el.querySelector('[data-dt]') as HTMLElement; b.textContent = fmt(dt, 1); b.style.background = k.cor;
      (el.querySelector('[data-dtt]') as HTMLElement).textContent = k.txt;
      el.querySelectorAll<HTMLButtonElement>('[data-ha]').forEach((bt) => bt.classList.toggle('on', num(c.ha) === Number(bt.dataset.ha)));
    });
    const m = insumosPorOS(t);
    t.os.forEach((o) => {
      const tr = host.querySelector(`tr[data-os="${o.id}"]`); if (!tr) return;
      const r = linhaOS(t, o, m);
      (tr.querySelector('[data-taxa]') as HTMLElement).textContent = fmt(r.taxa);
      const e = tr.querySelector('[data-erro]') as HTMLElement; e.textContent = Number.isFinite(r.erro) ? `${fmt(r.erro)}%` : '—';
      e.className = `dir ${Math.abs(r.erro) <= 3 ? 'cad-ok' : 'cad-ruim'}`;
      (tr.querySelector('[data-o="ins"]') as HTMLInputElement).placeholder = fmt(m[o.os] || 0);
    });
    $('cad-wa') && ($('cad-wa')!.textContent = textoWhatsApp(t));
    $('cad-inf') && ($('cad-inf')!.textContent = informativo(t));
    $('cad-tsv') && ($('cad-tsv')!.textContent = tabelaExcel(t));
  };

  host.addEventListener('input', (e) => {
    if (!T) return;
    const el = e.target as HTMLInputElement;
    if (el.dataset.top) { (T as unknown as Record<string, string>)[el.dataset.top] = el.value; }
    else if (el.dataset.k) { const c = T.caldas.find((x) => x.id === el.closest<HTMLElement>('.cad-calda')?.dataset.id); if (c) c[el.dataset.k as keyof CaldaReg] = el.value; }
    else if (el.dataset.o) {
      const o = T.os.find((x) => x.id === el.closest<HTMLElement>('tr')?.dataset.os); if (!o) return;
      o[el.dataset.o as keyof OSCaderno] = el.value;
      if (el.dataset.o === 'os' && !o.faz) {
        const c = catalogoOS().find((x) => x.os === o.os);
        if (c) { o.faz = c.faz; o.zona = c.zona; const tr = el.closest('tr')!; (tr.querySelector('[data-o="faz"]') as HTMLInputElement).value = c.faz; (tr.querySelector('[data-o="zona"]') as HTMLInputElement).value = c.zona; }
      }
    } else return;
    derivados(); salvar();
  });

  host.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest('button, [data-abrir]') as HTMLElement | null;
    if (!b) return;
    if (b.dataset.aba) { gravarLS(K_ABA, b.dataset.aba); host.querySelectorAll('[data-aba]').forEach((x) => x.setAttribute('aria-selected', String(x === b))); host.querySelectorAll('.cad-view').forEach((v) => v.classList.toggle('on', (v as HTMLElement).dataset.v === b.dataset.aba)); return; }
    if (b.dataset.copiar) {
      const txt = (host.querySelector('#' + b.dataset.copiar) as HTMLElement).textContent ?? '', rot = b.textContent;
      try { await navigator.clipboard.writeText(txt); b.textContent = 'Copiado ✓'; } catch { b.textContent = 'Selecione e copie'; }
      setTimeout(() => { b.textContent = rot; }, 1800); return;
    }
    const a = b.dataset.a;
    if (a === 'novo-turno') { T = novoTurno(novoId('cad'), hojeISO()); gravarLS(K_TURNO, T.id); salvar(true); desenhar(); return; }
    if (b.dataset.excluir) {
      if (!b.dataset.certeza) { b.dataset.certeza = '1'; b.textContent = 'Excluir?'; return; }
      const id = b.dataset.excluir;
      const erro = alterar((ds) => { ds.cadernoCalda = (ds.cadernoCalda ?? []).filter((x) => x.id !== id); });
      if (erro) { toast(erro, 'erro'); return; }
      if (T?.id === id) { const l = turnos(); T = l[0] ? JSON.parse(JSON.stringify(l[0])) : null; }
      desenhar(); return;
    }
    if (b.dataset.abrir) { const x = turnos().find((y) => y.id === b.dataset.abrir); if (x) { if (timer) { clearTimeout(timer); salvar(true); } T = JSON.parse(JSON.stringify(x)); gravarLS(K_TURNO, x.id); gravarLS(K_ABA, 'caldas'); renderCaderno(raiz); } return; }
    if (!T) return;
    if (a === 'fechar-turno') {
      if (!b.dataset.certeza) { b.dataset.certeza = '1'; b.textContent = 'Confirmar: fechar e abrir turno novo'; return; }
      salvar(true);
      T = novoTurno(novoId('cad'), hojeISO(), T); gravarLS(K_TURNO, T.id); gravarLS(K_ABA, 'caldas'); salvar(true);
      toast('Turno novo aberto. A sobra na bomba do turno anterior entrou como sobra.', 'ok'); renderCaderno(raiz); return;
    }
    if (a === 'nova') {
      const p = T.caldas[T.caldas.length - 1];
      T.caldas.push({ id: novoId('cl'), ha: p?.ha || '60', os: p?.os || '', rec: p?.rec || '', hora: agora(), t: p?.t ?? '', ur: p?.ur ?? '', v: p?.v ?? '', real: '' });
      salvar(); desenhar(); host.querySelector('#cad-lista .cad-calda:last-child')?.scrollIntoView({ block: 'center' }); return;
    }
    if (a === 'add-os') { T.os.push({ id: novoId('co'), os: '', faz: '', zona: '', area: '', vol: '', ins: '' }); salvar(); desenhar(); return; }
    if (a === 'x-os') { const id = b.closest<HTMLElement>('tr')?.dataset.os; T.os = T.os.filter((x) => x.id !== id); salvar(); desenhar(); return; }
    const card = b.closest<HTMLElement>('.cad-calda'); const c = T.caldas.find((x) => x.id === card?.dataset.id);
    if (!c) return;
    if (b.dataset.ha) c.ha = b.dataset.ha;
    else if (a === 'mais' || a === 'menos') { const k = b.dataset.k as 't' | 'ur' | 'v'; const s = Number(b.dataset.s) * (a === 'mais' ? 1 : -1); c[k] = String(Math.round(((num(c[k]) || 0) + s) * 10) / 10); }
    else if (a === 'agora') c.hora = agora();
    else if (a === 'repetir') { const i = T.caldas.indexOf(c); T.caldas.splice(i + 1, 0, { ...c, id: novoId('cl'), hora: agora(), real: '' }); }
    else if (a === 'excluir-calda') { if (!b.dataset.certeza) { b.dataset.certeza = '1'; b.textContent = 'Toque de novo para excluir'; return; } T.caldas = T.caldas.filter((x) => x !== c); }
    else return;
    salvar(); desenhar();
  });

  desenhar();
}

function cartaoCalda(t: TurnoCalda, c: CaldaReg, i: number): string {
  const passo = (k: 't' | 'ur' | 'v', rot: string, s: number) => `<label class="campo"><span>${rot}</span><div class="cad-passo"><button type="button" data-a="menos" data-k="${k}" data-s="${s}" aria-label="menos">−</button><input data-k="${k}" type="number" inputmode="decimal" value="${esc(c[k])}"><button type="button" data-a="mais" data-k="${k}" data-s="${s}" aria-label="mais">+</button></div></label>`;
  void t; void i;
  return `<div class="cartao cad-calda" data-id="${esc(c.id)}">
    <div class="cad-ch"><h3 data-tit></h3><small data-meta></small></div>
    <div class="cad-chips">${[4, 8, 12, 20, 40, 60].map((v) => `<button type="button" data-ha="${v}">${v}</button>`).join('')}<input data-k="ha" type="number" inputmode="decimal" value="${esc(c.ha)}" aria-label="ha da calda"></div>
    <div class="form-grade compacta">
      <label class="campo"><span>OS</span><input data-k="os" list="cad-osCat" value="${esc(c.os)}" placeholder="4330 ou 4325/4326"></label>
      <label class="campo"><span>Receita</span><input data-k="rec" value="${esc(c.rec)}" placeholder="ex.: c/ Altacor"></label>
      <label class="campo"><span>Horário</span><div class="cad-passo"><input data-k="hora" type="time" value="${esc(c.hora)}"><button type="button" data-a="agora">Agora</button></div></label>
      <label class="campo"><span>Real acumulado (DJI)</span><input data-k="real" type="number" inputmode="decimal" step="0.01" value="${esc(c.real)}" placeholder="ha"></label>
      ${passo('t', 'Temperatura (°C)', 1)}${passo('ur', 'Umidade (%)', 1)}${passo('v', 'Vento (km/h)', 0.5)}
      <div class="campo"><span>Delta T</span><div class="cad-dt"><b data-dt></b> <small data-dtt></small></div></div>
    </div>
    <div class="cad-acoes"><button type="button" class="btn btn-sec btn-peq" data-a="repetir">Repetir condições</button><button type="button" class="btn btn-sec btn-peq cad-perigo" data-a="excluir-calda">Excluir</button></div>
  </div>`;
}

function linhaOSHtml(o: OSCaderno): string {
  return `<tr data-os="${esc(o.id)}"><td><input data-o="os" list="cad-osCat" value="${esc(o.os)}" style="width:80px"></td><td><input data-o="faz" value="${esc(o.faz)}"></td><td><input data-o="zona" value="${esc(o.zona)}" style="width:80px"></td>
    <td class="dir"><input data-o="area" type="number" inputmode="decimal" value="${esc(o.area)}"></td><td class="dir"><input data-o="vol" type="number" inputmode="decimal" value="${esc(o.vol)}"></td>
    <td class="dir" data-taxa></td><td class="dir"><input data-o="ins" type="number" inputmode="decimal" value="${esc(o.ins)}" style="width:90px"></td><td class="dir" data-erro></td>
    <td><button type="button" class="btn-icone" data-a="x-os" aria-label="Remover OS">×</button></td></tr>`;
}

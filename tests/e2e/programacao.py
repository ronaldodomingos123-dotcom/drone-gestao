"""Programação: tela, números coerentes com a safra, programado automático pelas OS, premissas do Gestor e relatório."""
import pathlib, re, tempfile, openpyxl
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); print(res[-1][0], n); return c
num = lambda s: float(s.replace('.', '').replace(',', '.'))
SAFRA = "()=>{const k='dap-proto-v1:dataset';const d=JSON.parse(localStorage.getItem(k));d.safra={nome:'Safra 2026/27',inicio:'2026-09-14',fim:'2027-06-17',metaHa:24000};localStorage.setItem(k,JSON.stringify(d));}"
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(accept_downloads=True, viewport={'width': 1440, 'height': 900}); pg = ctx.new_page(); er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    pg.goto(URL + '#/programacao'); pg.wait_for_selector('.prog-tab', state='attached'); pg.evaluate(SAFRA); pg.reload(); pg.wait_for_selector('.prog-tab', state='attached')
    ok('aba Programação no menu', pg.locator('nav a[href="#/programacao"]').count() >= 1)
    kp = pg.locator('.prog-kpis').inner_text()
    falta = num(re.search(r'Falta aplicar\s*([\d.,]+) ha', kp).group(1))
    ap = num(re.search(r'aplicado ([\d.,]+) ha de 24\.000', kp).group(1))
    ok(f'falta = meta − aplicado ({falta} = 24000 − {ap})', abs(falta - (24000 - ap)) < 1.5)
    linha = lambda rot: [c.strip() for c in pg.locator('.prog-tab tbody tr', has=pg.locator(f'th:text-is("{rot}")')).first.locator('td').all_text_contents()]
    nec = linha('Meta necessária (ha)'); tot_nec = num(nec[-1])
    ok(f'soma da meta necessária = falta ({tot_nec} × {falta})', abs(tot_nec - falta) < 2)
    mm = linha('Meta do mês (aplicado + necessário)'); ok(f'meta do mês somada = meta da safra ({mm[-1]})', abs(num(mm[-1]) - 24000) < 2)
    cap = linha('Capacidade — referência (ha)'); aptos = linha('Dias aptos')
    ok('capacidade = dias aptos × 302 (total)', abs(num(cap[-1]) - num(aptos[-1]) * 302.4) < 40)
    prog = linha('Programado — OS que saíram (ha)')
    esperado = pg.evaluate("""()=>{const d=JSON.parse(localStorage.getItem('dap-proto-v1:dataset'));return d.ordens.filter(o=>o.status!=='cancelada'&&o.emissao>='2026-09-14'&&o.emissao<='2027-06-17').reduce((t,o)=>t+o.itens.reduce((x,i)=>x+i.areaPlanejadaHa,0),0)}""")
    ok(f'programado automático = área das OS pela data de emissão ({prog[-1]} × {esperado:.0f})', abs(num(prog[-1]) - esperado) < 1.5)
    # potencial de aplicação por mês: uma barra por mês da safra, valor fixo e acumulado = soma
    nmes = pg.locator('.prog-tab thead th').count() - 2
    rot = [float(t.replace('.', '').replace(',', '.')) for t in pg.eval_on_selector_all('#g-prog-mes svg text.g-rotulo', 'e => e.map(x => x.textContent)')]
    ok(f'potencial por mês: {len(rot)} valores fixos para {nmes} meses', len(rot) == nmes and all(v > 0 for v in rot))
    ult = pg.eval_on_selector_all('#g-prog-mes svg text.g-eixo', 'e => e.map(x => x.textContent)')[-1]
    acum = float(ult.replace(' mil', '').replace('.', '').replace(',', '.')) * 1000
    ok(f'acumulado do último mês = soma dos meses ({acum:.0f} × {sum(rot):.0f})', abs(acum - sum(rot)) <= 60)
    ok('cartões "Potencial de aplicação até hoje"', 'Potencial de aplicação até hoje' in pg.locator('.prog-cap').text_content())
    # OS nova emitida hoje entra no programado do mês atual
    pg.evaluate("""()=>{const k='dap-proto-v1:dataset';const d=JSON.parse(localStorage.getItem(k));const o=JSON.parse(JSON.stringify(d.ordens[0]));o.id='os-teste';o.numero='99999';o.status='programada';o.emissao=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);o.itens=[{talhaoId:o.itens[0].talhaoId,areaPlanejadaHa:500}];d.ordens.push(o);localStorage.setItem(k,JSON.stringify(d));}""")
    pg.reload(); pg.wait_for_selector('.prog-tab', state='attached')
    idx = [i for i, t in enumerate(pg.locator('.prog-tab thead th').all_text_contents()) if 'em andamento' in t][0] - 1
    ok('OS que sai hoje entra no programado do mês atual (+500)', num(linha('Programado — OS que saíram (ha)')[idx]) >= 500)
    ok('cobertura da programação conta a OS nova', num(re.search(r'([\d.,]+) ha em \d+ OS abertas', pg.locator('.prog-kpis').inner_text()).group(1)) >= 500)
    sem = pg.locator('.prog-sem tbody tr').all_inner_texts()
    ok(f'próximas 2 semanas: 2 linhas com meta e liberado ({len(sem)})', len(sem) == 2)
    ok('cenário "pelo real" aparece com capacidade', 'Pelo real' in pg.text_content('body') and 'Capacidade — pelo real (ha)' in pg.text_content('.prog-tab'))
    # premissas: aproveitamento 50% muda o ha/dia realista
    pg.click('[data-prog-param]'); pg.fill('.modal [name="aproveitamento"]', '50'); pg.click('.modal [data-salvar]'); pg.wait_for_timeout(500)
    ok('premissas: aproveitamento 50% → ha/dia realista 240', '240 ha/dia realista' in pg.locator('.cartao-cab').first.inner_text() or '× 240 ha/dia' in pg.inner_text('body') or '240 ha/dia' in pg.inner_text('body'))
    ok('premissas gravadas junto das metas', abs(pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset')).metas.programacao.aproveitamento") - 0.5) < 1e-9)
    pg.goto(URL + '#/configuracoes'); pg.wait_for_selector('#form-meta', state='attached')
    ok('Configurações abre normalmente com as premissas gravadas', 'Erro ao abrir' not in pg.inner_text('#conteudo'))
    pg.evaluate("document.querySelector('#form-meta').requestSubmit()"); pg.wait_for_timeout(400)
    if True:
        ok('salvar a meta operacional não apaga as premissas da programação', pg.evaluate("!!JSON.parse(localStorage.getItem('dap-proto-v1:dataset')).metas.programacao"))
    # relatório
    pg.goto(URL + '#/relatorios'); pg.wait_for_timeout(400)
    ok('relatório "Programação e ritmo" na central', 'Programação e ritmo' in pg.inner_text('body'))
    pg.goto(URL + '#/relatorios/ver?id=programacao'); pg.wait_for_timeout(800)
    ok('relatório sem filtros que não se aplicam', pg.locator('#rel-filtros select, #rel-filtros input').count() == 0 and 'Próximas 2 semanas' in pg.inner_text('body'))
    pg.goto(URL + '#/programacao'); pg.wait_for_selector('.prog-tab', state='attached')
    pg.click('details[data-mais="tabela"] > summary')
    with pg.expect_download() as d: pg.click('[data-exp="xlsx"]')
    f = pathlib.Path(tempfile.mkdtemp()) / d.value.suggested_filename; d.value.save_as(f)
    txt = '\n'.join(' | '.join(str(c) for c in r if c is not None) for ws in openpyxl.load_workbook(f, data_only=True).worksheets for r in ws.iter_rows(values_only=True))
    ok('Excel com mês a mês, diagnóstico e premissas', all(t in txt for t in ['Mês a mês', 'Meta necessária', 'Diagnóstico', 'Premissas']))
    pc = ctx.new_page(); pc.set_viewport_size({'width': 390, 'height': 844}); pc.goto(URL + '#/programacao'); pc.wait_for_selector('.prog-tab', state='attached'); pc.click('details[data-mais="tabela"] > summary'); pc.wait_for_timeout(300)
    ok('celular: tabela rola até o mês atual', pc.evaluate("document.querySelector('.prog-tab-wrap').scrollLeft") > 0)
    ok('celular: sem rolagem lateral da página', pc.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))
    # tela enxuta: três respostas no topo; detalhes recolhidos e lembrados no aparelho
    pg.evaluate("localStorage.removeItem('dap-proto-v1:prog-abertos')"); pg.goto(URL + '#/programacao'); pg.reload(); pg.wait_for_selector('.prog-q')
    q = pg.locator('.prog-q .prog-kpi em').all_inner_texts()
    ok(f'três perguntas no topo ({q})', q == ['Fechamos no prazo?', 'Quanto liberar agora?', 'A programação acompanha a equipe?'])
    ok('detalhes começam recolhidos (6 blocos)', pg.locator('details.prog-mais').count() == 6 and pg.locator('details.prog-mais[open]').count() == 0)
    pg.click('details[data-mais="diagnostico"] > summary'); pg.reload(); pg.wait_for_selector('.prog-q')
    ok('bloco aberto fica lembrado ao voltar', pg.locator('details[data-mais="diagnostico"][open]').count() == 1)
    pg.click('details[data-mais="acumulado"] > summary'); pg.wait_for_timeout(300)
    ok('gráfico acumulado desenha ao abrir', pg.eval_on_selector('#g-prog-acum svg', 'e => e.getBoundingClientRect().width') > 500)
    ok('sem erros na página', not er)
print(f"{sum(r[0]=='PASSOU' for r in res)}/{len(res)} passaram")

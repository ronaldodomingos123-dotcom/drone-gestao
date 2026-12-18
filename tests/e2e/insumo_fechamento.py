"""Fechamento do dia: quadro "Insumos por talhão" na prévia (OS com 2 produtos) — mostra a área estimada por talhão,
desmarcar o produto tira a área dele no rodapé, e ao gravar a marcação vai para a OS (ItemOS.semProdutos + Histórico)."""
import pathlib, re, sys
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
SAIDA = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
SEED = re.search(r'SEED = """(.*?)"""', pathlib.Path('tests/e2e/fechamento.py').read_text(), re.S).group(1)
SEED = SEED.replace("fim: '2026-12-01'", "fim: '2026-12-31'").replace(
    "const calda = { volumeLHa: 10, produtos: [{ produtoId: 'pr1', dosePlanejada: 0.5, doseReal: null, unidade: 'L/ha' }] };",
    "d.produtos.push({ id: 'pr2', nome: 'ALTACOR', classe: 'Inseticida', unidadeDose: 'kg/ha', unidadeTotal: 'kg' });\n  const calda = { volumeLHa: 10, produtos: [{ produtoId: 'pr1', dosePlanejada: 0.5, doseReal: null, unidade: 'L/ha' }, { produtoId: 'pr2', dosePlanejada: 0.07, doseReal: null, unidade: 'kg/ha' }] };")
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); return c
num = lambda t: float(t.split(' ha')[0].replace('.', '').replace(',', '.'))
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 1000}); er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    pg.goto(URL); pg.wait_for_selector('.destaque-valor')
    pg.goto(URL + '#/configuracoes'); pg.wait_for_timeout(250); pg.click('[data-acao="base-propria"]'); pg.click('[data-ok]'); pg.wait_for_url(re.compile('#/fazendas')); pg.wait_for_selector('#fz-tab')
    pg.evaluate(SEED); pg.reload(); pg.wait_for_timeout(300)
    pg.goto(URL + '#/fechamento'); pg.wait_for_selector('#fch-previa')
    pg.fill('[data-f="data"]', '2026-12-16'); pg.dispatch_event('[data-f="data"]', 'change'); pg.wait_for_timeout(150)
    pg.fill('[data-f="inicio"]', '07:00'); pg.fill('[data-f="fim"]', '12:00')
    pg.select_option('[data-f="turnoId"]', pg.eval_on_selector_all('[data-f="turnoId"] option', 'e=>e.map(x=>x.value)')[1]); pg.wait_for_timeout(200)
    pg.click('[data-acao="add-drone"]'); pg.fill('[data-d="0"][data-k="area"]', '32,70')
    pg.click('[data-acao="add-faz"]'); pg.select_option('[data-z="0"][data-k="osId"]', 'o1'); pg.fill('[data-z="0"][data-k="real"]', '32,70')
    for k, v in [('tIni', '24'), ('urIni', '55'), ('vIni', '6'), ('tFim', '20'), ('urFim', '70'), ('vFim', '5')]: pg.fill(f'[data-c="{k}"]', v)
    pg.wait_for_timeout(700)
    ins = pg.locator('.fch-ins')
    ok('quadro "Insumos por talhão · OS 3416" na prévia', ins.count() == 1 and 'OS 3416' in ins.locator('summary').inner_text())
    ins.locator('summary').click(); pg.wait_for_timeout(150)
    linhas = ins.locator('tbody tr')
    ok('4 talhões da OS, com a área estimada neste fechamento', linhas.count() == 4 and all(re.search(r'\d+,\d{2}', linhas.nth(i).locator('td').nth(1).inner_text()) for i in range(4)))
    rod = lambda k: ins.locator('tfoot td').nth(2 + k).inner_text()
    a_total = num(rod(1)); a_t20 = num(linhas.nth(1).locator('td').nth(1).inner_text())
    pg.locator('[data-fins="o1|t20|pr2"]').uncheck(); pg.wait_for_timeout(500)
    ins = pg.locator('.fch-ins')
    ok(f'ao desmarcar ALTACOR no t20, a área do ALTACOR cai {a_t20:.2f} ha ({a_total:.2f} → {num(rod(1)):.2f}) e o outro produto não muda', abs((a_total - num(rod(1))) - a_t20) < 0.011 and abs(num(rod(0)) - a_total) < 0.011 and '3 de 4' in rod(1))
    ok('o quadro fica aberto e o resumo mostra "ALTACOR: 3 de 4 talhões"', ins.get_attribute('open') is not None and 'ALTACOR: 3 de 4 talhões' in ins.locator('summary').inner_text())
    ins.screenshot(path=f'{SAIDA}/previa-insumos-fechamento.png')
    pg.reload(); pg.wait_for_selector('.fch-ins')
    ok('a marcação fica guardada na ficha (recarregar)', not pg.locator('[data-fins="o1|t20|pr2"]').is_checked())
    pg.click('[data-fins-todos="o1|pr2"]'); pg.wait_for_timeout(300)
    ok('clicar no nome marca todos de novo', all(c.is_checked() for c in pg.locator('[data-fins$="|pr2"]').all()))
    pg.locator('[data-fins="o1|t20|pr2"]').uncheck(); pg.wait_for_timeout(400)
    pg.click('[data-acao="gravar"]'); pg.wait_for_timeout(900)
    d = pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")
    o1 = next(o for o in d['ordens'] if o['id'] == 'o1')
    ok('gravado na OS: t20 sem ALTACOR', {i['talhaoId']: i.get('semProdutos') for i in o1['itens'] if i.get('semProdutos')} == {'t20': ['pr2']})
    ok('Histórico: "ALTACOR não aplicado em 1 talhão(ões)"', any('ALTACOR não aplicado em 1 talhão' in a['resumo'] for a in d['auditoria']))
    ok('voos gravados normalmente', sum(1 for o in d['operacoes'] if o.get('fechamentoDia') == '2026-12-16') >= 1)
    # OS com 1 produto também tem o quadro; OS com calda vazia mostra aviso
    pg.evaluate("""() => { const k='dap-proto-v1:dataset'; const d=JSON.parse(localStorage.getItem(k));
      const o2 = d.ordens.find(o => o.id === 'o2'); o2.calda = { ...o2.calda, produtos: [o2.calda.produtos[0]] };
      d.ordens.push({ ...o2, id: 'o3', numero: '3417', sequencia: 3, sequenciaGeral: undefined, calda: { ...o2.calda, produtos: [] } });
      localStorage.setItem(k, JSON.stringify(d)); }""")
    pg.goto('about:blank'); pg.goto(URL + '#/fechamento'); pg.wait_for_selector('#fch-previa')
    pg.fill('[data-f="data"]', '2026-12-17'); pg.dispatch_event('[data-f="data"]', 'change'); pg.wait_for_timeout(150)
    pg.fill('[data-f="inicio"]', '07:00'); pg.fill('[data-f="fim"]', '12:00')
    pg.select_option('[data-f="turnoId"]', pg.eval_on_selector_all('[data-f="turnoId"] option', 'e=>e.map(x=>x.value)')[1]); pg.wait_for_timeout(200)
    pg.click('[data-acao="add-drone"]'); pg.fill('[data-d="0"][data-k="area"]', '30,00')
    pg.click('[data-acao="add-faz"]'); pg.select_option('[data-z="0"][data-k="osId"]', 'o2'); pg.fill('[data-z="0"][data-k="real"]', '15,00')
    pg.click('[data-acao="add-faz"]'); pg.select_option('[data-z="1"][data-k="osId"]', 'o3'); pg.fill('[data-z="1"][data-k="real"]', '15,00')
    pg.wait_for_timeout(700)
    t = pg.locator('#fch-previa').inner_text()
    ok('OS com 1 produto (3415) também tem o quadro', pg.locator('.fch-ins summary', has_text='OS 3415').count() == 1)
    ok('OS com calda vazia (3417) mostra aviso "sem produtos"', 'OS 3417' in t and 'sem produtos' in t)
    ok('sem erros de página', not er)
    b.close()
for r, n in res: print(r, n)
print(f"{sum(r == 'PASSOU' for r, _ in res)}/{len(res)} passaram")

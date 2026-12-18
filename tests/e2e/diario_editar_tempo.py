"""Diário · "Para onde foi o tempo de cada drone": botão Editar por drone abre as horas em voo (app do drone) do dia,
pré-preenchidas; salvar grava o registro e o quadro passa a mostrar o novo tempo no ar."""
import pathlib, re
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); return c
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 1000}); er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    pg.goto(URL + '#/relatorios/diario'); pg.wait_for_selector('.tdr-tab')
    d = pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")
    bts = pg.locator('[data-tdr-editar]')
    ok(f'botão Editar em cada drone do quadro ({bts.count()})', bts.count() == pg.locator('.tdr-tab tbody tr').count() and bts.count() >= 1)
    aid = bts.first.get_attribute('data-tdr-editar')
    bts.first.click(); pg.wait_for_selector('[data-v="h"]')
    dia = pg.input_value('[data-v="de"]')
    ok(f'formulário abre no drone e no dia ({dia})', pg.input_value('[data-v="ac"]') == aid and pg.input_value('[data-v="ate"]') == dia)
    pg.fill('[data-v="h"]', '5:00'); pg.fill('[data-v="a"]', '70,00'); pg.fill('[data-v="n"]', '20')
    pg.click('[data-v="ok"]'); pg.wait_for_timeout(700)
    d = pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")
    reg = [r for r in d.get('voosApp', []) if r['aeronaveId'] == aid and r['de'] <= dia <= r['ate']]
    ok(f'registro gravado: 5 h, 70 ha, 20 voos ({reg})', len(reg) == 1 and abs(reg[0]['horasVoo'] - 5) < 1e-6 and reg[0]['areaHa'] == 70 and reg[0]['voos'] == 20)
    linha = pg.locator('.tdr-tab tbody tr').filter(has=pg.locator(f'[data-tdr-editar="{aid}"]'))
    ok('quadro mostra 14,00 ha/h em voo (70 ha ÷ 5 h) e 20 voos', '14,00' in linha.inner_text() and re.search(r'\b20\b', linha.inner_text()) is not None)
    ok('barra mostra "No ar 5h"', 'No ar 5h' in pg.locator('.tdr').inner_text())
    # reabrir edita o mesmo registro
    pg.locator(f'[data-tdr-editar="{aid}"]').click(); pg.wait_for_selector('[data-v="h"]')
    ok('ao reabrir, vem com os valores salvos', pg.input_value('[data-v="h"]') == '5' and pg.input_value('[data-v="n"]') == '20')
    pg.locator('.modal [data-fechar]').last.click()
    ok('sem erros de página', not er)
    b.close()
for r, n in res: print(r, n)
print(f"{sum(r == 'PASSOU' for r, _ in res)}/{len(res)} passaram")

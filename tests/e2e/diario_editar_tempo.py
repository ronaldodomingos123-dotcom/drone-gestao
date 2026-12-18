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
    # como no fechamento do dia: registro do outro drone COM turno — editar pelo Diário não pode acusar sobreposição
    aid2 = [x.get_attribute('data-tdr-editar') for x in pg.locator('[data-tdr-editar]').all() if x.get_attribute('data-tdr-editar') != aid][0]
    pg.evaluate("""([aid2, dia]) => { const k='dap-proto-v1:dataset'; const d=JSON.parse(localStorage.getItem(k));
      const tn = d.turnos[0].id; (d.voosApp ??= []).push({ id: 'vapp-fech', criadoEm: '2026-12-18T10:00:00Z', aeronaveId: aid2, de: dia, ate: dia, horasVoo: 4.58, areaHa: 71.32, voos: 18, litros: 1067, observacao: 'Fechamento do dia', turnoId: tn });
      localStorage.setItem(k, JSON.stringify(d)); }""", [aid2, dia])
    pg.reload(); pg.wait_for_selector('.tdr-tab')
    pg.locator(f'[data-tdr-editar="{aid2}"]').click(); pg.wait_for_selector('[data-v="h"]')
    pg.fill('[data-v="h"]', '3,08'); pg.click('[data-v="ok"]'); pg.wait_for_timeout(700)
    msg = pg.locator('[data-v="msg"]').inner_text() if pg.locator('[data-v="msg"]').count() else ''
    d = pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")
    r2 = [r for r in d['voosApp'] if r['aeronaveId'] == aid2 and r['de'] <= dia <= r['ate']]
    ok(f'registro do fechamento (com turno) editado sem "cruza este período" ({msg or "sem erro"}; {[(r["id"], r["horasVoo"], r.get("turnoId")) for r in r2]})', not msg and len(r2) == 1 and r2[0]['id'] == 'vapp-fech' and abs(r2[0]['horasVoo'] - 3.08) < 1e-6 and r2[0].get('turnoId') == d['turnos'][0]['id'])
    ok('sem erros de página', not er)
    b.close()
for r, n in res: print(r, n)
print(f"{sum(r == 'PASSOU' for r, _ in res)}/{len(res)} passaram")

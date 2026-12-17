"""Ordens de serviço: filtro "Situação da OS" (Em aberto = aberta + em execução; demais por status; Limpar volta a Todas)."""
import pathlib
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); return c
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 900}); er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    pg.goto(URL + '#/ordens'); pg.wait_for_selector('#os-tab table')
    d = pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")
    st = [o['status'] for o in d['ordens']]
    import re
    def ids():
        m = re.search(r'de (\d+)\s*\n', pg.locator('#os-tab').inner_text())
        return int(m.group(1)) if m else pg.locator('#os-tab tbody tr').count()
    total = ids()
    ok(f'campo "Situação da OS" na barra ({total} OS em Todas)', pg.locator('[data-f="situacaoOS"]').count() == 1 and total == len(st))
    esp = {'abertas': sum(s in ('aberta', 'em_execucao') for s in st), 'aberta': st.count('aberta'), 'em_execucao': st.count('em_execucao'), 'concluida': st.count('concluida'), 'cancelada': st.count('cancelada')}
    for v, n in esp.items():
        pg.select_option('[data-f="situacaoOS"]', v); pg.wait_for_timeout(250)
        vis = ids() if n else 0
        ok(f'"{v}": {n} OS', (ids() == n) if n else ('Nenhum' in pg.locator('#os-tab').inner_text() or ids() <= 1))
    pg.select_option('[data-f="situacaoOS"]', 'abertas'); pg.wait_for_timeout(250)
    selos = pg.locator('#os-tab tbody tr').all_inner_texts()
    ok('Em aberto mostra só Aberta / Em execução', esp['abertas'] > 0 and all(('Aberta' in t or 'execução' in t) and 'Concluída' not in t for t in selos))
    pg.click('#os-filtros .btn-limpar'); pg.wait_for_timeout(250)
    ok('Limpar volta a Todas', pg.input_value('[data-f="situacaoOS"]') == '' and ids() == total)
    ok('sem erros de página', not er)
    b.close()
for r, n in res: print(r, n)
print(f"{sum(r == 'PASSOU' for r, _ in res)}/{len(res)} passaram")

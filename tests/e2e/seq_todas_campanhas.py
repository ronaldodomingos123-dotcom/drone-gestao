"""Sequência: "Todas as campanhas" (padrão sem preferência salva) — OS de todas as campanhas; com "Concluídas de/até",
as concluídas no período (de qualquer campanha, inclusive campanha já concluída) + as em aberto."""
import pathlib, sys
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
SAIDA = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); return c
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 1000}); er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    pg.goto(URL + '#/relatorios/sequencia'); pg.wait_for_selector('#seq-tab')
    d = pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")
    ok('sem preferência salva, abre em "Todas as campanhas"', pg.input_value('[data-k="campanha"]') == '*tudo' and 'Todas as campanhas' in pg.locator('.seq-tit h2').inner_text())
    ult = {}
    for x in d['operacoes'] + d.get('lancamentos', []):
        if any(i['areaHa'] > 0 for i in x['itens']) and ult.get(x['osId'], '') < x['data']: ult[x['osId']] = x['data']
    conc = [o for o in d['ordens'] if o['status'] == 'concluida' and o['id'] in ult]
    datas = sorted(ult[o['id']] for o in conc)
    de, ate = datas[len(datas) // 3], datas[-1]
    pg.select_option('[data-k="dias-conc"]', ''); pg.wait_for_timeout(300)
    ids = set(pg.locator('#seq-tab tbody tr[data-os]').evaluate_all('rs => rs.map(r => r.dataset.os)'))
    validas = {o['id'] for o in d['ordens'] if o['status'] != 'cancelada'}
    ok(f'"Mostrar todas": todas as OS de todas as campanhas ({len(ids)})', ids == validas and len({o['campanhaId'] for o in d['ordens'] if o['id'] in ids}) >= 2)
    pg.fill('[data-k="conc-de"]', de); pg.dispatch_event('[data-k="conc-de"]', 'change'); pg.fill('[data-k="conc-ate"]', ate); pg.dispatch_event('[data-k="conc-ate"]', 'change'); pg.wait_for_timeout(400)
    ids = set(pg.locator('#seq-tab tbody tr[data-os]').evaluate_all('rs => rs.map(r => r.dataset.os)'))
    no_per = {o['id'] for o in conc if de <= ult[o['id']] <= ate}
    abertas = {o['id'] for o in d['ordens'] if o['status'] in ('aberta', 'em_execucao')}
    ok(f'com período {de}–{ate}: concluídas nele ({len(no_per)}) + em aberto ({len(abertas)}), de todas as campanhas', ids == no_per | abertas)
    ok('cartão "Concluídas no período" lista as do período', pg.locator('.seq-card.c-conc .seq-card-lista > div').count() == len(no_per) or str(len(no_per)) in pg.locator('.seq-card.c-conc').inner_text())
    ok('cada linha mostra a campanha', all(r.locator('.seq-camp').count() == 1 for r in pg.locator('#seq-tab tbody tr[data-os]').all()[:5]))
    pg.locator('#seq').screenshot(path=f'{SAIDA}/previa-seq-todas-campanhas.png')
    # na imagem/PDF o cartão "Concluídas" mostra só as 6 primeiras + "e mais N concluídas"
    pg.select_option('[data-k="dias-conc"]', ''); pg.wait_for_timeout(300)
    n_conc = pg.locator('.seq-card.c-conc .seq-card-it').count()
    vis = pg.evaluate("() => { const s = document.querySelector('#seq'); s.classList.add('exportando'); const n = [...document.querySelectorAll('.seq-card.c-conc .seq-card-it')].filter(e => getComputedStyle(e).display !== 'none').length; const mais = getComputedStyle(document.querySelector('.seq-card.c-conc .seq-card-mais')).display; const t = document.querySelector('.seq-card.c-conc .seq-card-mais').innerText; s.classList.remove('exportando'); return [n, mais, t]; }") if n_conc > 6 else [n_conc, 'block', '']
    ok(f'exportando: cartão Concluídas com 6 de {n_conc} + "{vis[2]}"', n_conc <= 6 or (vis[0] == 6 and vis[1] == 'block' and f'e mais {n_conc - 6} concluídas' in vis[2]))
    pg.reload(); pg.wait_for_selector('#seq-tab')
    ok('a escolha "Todas as campanhas" fica guardada', pg.input_value('[data-k="campanha"]') == '*tudo')
    ok('sem erros de página', not er)
    b.close()
for r, n in res: print(r, n)
print(f"{sum(r == 'PASSOU' for r, _ in res)}/{len(res)} passaram")

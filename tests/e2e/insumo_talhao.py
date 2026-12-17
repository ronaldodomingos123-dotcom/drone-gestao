"""Fechar a área da OS: quadro "Insumos por talhão" — desmarcar um produto num talhão grava ItemOS.semProdutos,
registra no Histórico e aparece no detalhe da OS. Gera prévia em SAIDA."""
import pathlib, sys
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
SAIDA = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); return c
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 1000}); er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    pg.goto(URL + '#/relatorios/sequencia'); pg.wait_for_selector('#seq-tab')
    alvo = pg.evaluate("""() => { const d = JSON.parse(localStorage.getItem('dap-proto-v1:dataset'));
      const op = d.operacoes.find(o => o.calda.produtos.length >= 2 && o.itens.filter(i => i.areaHa > 0).length >= 2);
      const os = d.ordens.find(o => o.id === op.osId);
      return { os: os.id, camp: os.campanhaId, prod: os.calda.produtos[1].produtoId, nprod: d.produtos.find(x => x.id === os.calda.produtos[1].produtoId).nome, tal: os.itens[0].talhaoId, n: os.itens.length, num: os.numero }; }""")
    pg.select_option('[data-k="campanha"]', alvo['camp']); pg.wait_for_timeout(300)
    pg.select_option('[data-k="dias-conc"]', ''); pg.wait_for_timeout(300)
    pg.click(f'[data-acao="aplicado"][data-id="{alvo["os"]}"]'); pg.wait_for_selector('.lanc-insumos')
    caixas = pg.locator(f'.lanc-insumos [data-ins-p="{alvo["prod"]}"]')
    ok(f'quadro "Insumos por talhão" com {alvo["n"]} talhões, tudo marcado', caixas.count() == alvo['n'] and all(c.is_checked() for c in caixas.all()))
    pg.locator(f'.lanc-insumos tr[data-ins="{alvo["tal"]}"] [data-ins-p="{alvo["prod"]}"]').uncheck()
    ok('rodapé conta os talhões com o produto', pg.locator(f'[data-ins-tot="{alvo["prod"]}"]').inner_text() == f'{alvo["n"] - 1} de {alvo["n"]}')
    pg.locator('.modal').last.screenshot(path=f'{SAIDA}/previa-insumos-por-talhao.png')
    pg.click('[data-l="salvar"]'); pg.wait_for_timeout(600)
    d = pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")
    os = next(o for o in d['ordens'] if o['id'] == alvo['os'])
    sem = {i['talhaoId']: i.get('semProdutos') for i in os['itens'] if i.get('semProdutos')}
    ok(f'gravado: só o talhão desmarcado sem o produto ({sem})', sem == {alvo['tal']: [alvo['prod']]})
    ok('Histórico registra "não aplicado em 1 talhão(ões)"', any('não aplicado em 1 talhão' in a['resumo'] and alvo['nprod'] in a['resumo'] for a in d['auditoria']))
    # reabrir: vem desmarcado; "marcar todos" pelo nome do produto
    pg.click(f'[data-acao="aplicado"][data-id="{alvo["os"]}"]'); pg.wait_for_selector('.lanc-insumos')
    ok('ao reabrir, o talhão vem desmarcado', not pg.locator(f'.lanc-insumos tr[data-ins="{alvo["tal"]}"] [data-ins-p="{alvo["prod"]}"]').is_checked())
    pg.click(f'[data-ins-todos="{alvo["prod"]}"]')
    ok('clicar no nome do produto marca todos', all(c.is_checked() for c in pg.locator(f'.lanc-insumos [data-ins-p="{alvo["prod"]}"]').all()))
    pg.click(f'[data-ins-todos="{alvo["prod"]}"]')
    ok('clicar de novo desmarca todos', not any(c.is_checked() for c in pg.locator(f'.lanc-insumos [data-ins-p="{alvo["prod"]}"]').all()))
    pg.locator('.modal [data-fechar]').last.click(); pg.wait_for_timeout(300)
    # detalhe da OS mostra a observação
    pg.goto(URL + '#/ordens'); pg.wait_for_selector('#os-tab table')
    pg.fill('#os-tab input[type="search"]', alvo['num']); pg.wait_for_timeout(300)
    pg.locator('#os-tab tbody tr').first.click(); pg.wait_for_selector('.modal')
    ok('detalhe da OS: "<produto> não aplicado em 1 talhão(ões)"', f'{alvo["nprod"]} não aplicado em 1 talhão' in pg.locator('[data-sem-produto]').first.inner_text())
    ok('sem erros de página', not er)
    b.close()
for r, n in res: print(r, n)
print(f"{sum(r == 'PASSOU' for r, _ in res)}/{len(res)} passaram")

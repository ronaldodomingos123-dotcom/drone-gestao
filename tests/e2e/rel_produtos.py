"""Relatórios → Produtos aplicados (base para filtro): Excel com abas de dados (filtro + cabeçalho congelado),
quantidade = dose × área conferida por conta própria, "Área única" sem repetir, resumos batendo com a base,
filtro de Produto, CSV e PDF.  Uso: python3 tests/e2e/rel_produtos.py [pasta_saida]"""
import sys, pathlib, tempfile, collections
import openpyxl
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
SAIDA = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(tempfile.mkdtemp())
SAIDA.mkdir(parents=True, exist_ok=True)
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); return c
CONV = {'L/ha': 1, 'kg/ha': 1, 'mL/ha': 1 / 1000, 'g/ha': 1 / 1000}

with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}, accept_downloads=True)
    er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    pg.goto(URL + '#/relatorios'); pg.wait_for_selector('.rel-lista, .cartao')
    ok('relatório aparece na lista', 'Produtos aplicados — base para filtro' in pg.inner_text('body'))
    pg.goto(URL + '#/relatorios/ver?id=produtos'); pg.wait_for_selector('.rel-doc')
    d = pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")
    de, ate = pg.input_value('[data-f="de"]'), pg.input_value('[data-f="ate"]')
    # conta própria: operações no período (sem outros filtros), cada produto × talhão
    esperado_q = collections.defaultdict(float); area_un = 0.0; nlin = 0
    for o in d['operacoes']:
        if not (de <= o['data'] <= ate): continue
        prods = o['calda']['produtos']
        for it in o['itens']:
            if not (it.get('areaHa') or 0) > 0 or not prods: continue
            area_un += it['areaHa']
            for pr in prods:
                dose = pr['doseReal'] if pr.get('doseReal') is not None else pr['dosePlanejada']
                esperado_q[pr['produtoId']] += dose * it['areaHa'] * CONV[pr['unidade']]; nlin += 1
    for l in d.get('lancamentos', []):
        if not (de <= l['data'] <= ate): continue
        os_ = next((x for x in d['ordens'] if x['id'] == l['osId']), None)
        prods = (os_ or {}).get('calda', {}).get('produtos', [])
        for it in l['itens']:
            if not (it.get('areaHa') or 0) > 0 or not prods: continue
            area_un += it['areaHa']
            for pr in prods:
                dose = pr['doseReal'] if pr.get('doseReal') is not None else pr['dosePlanejada']
                esperado_q[pr['produtoId']] += dose * it['areaHa'] * CONV[pr['unidade']]; nlin += 1
    ok(f'demo tem linhas para testar ({nlin})', nlin > 20)
    with pg.expect_download() as dl: pg.click('[data-exp="xlsx"]')
    arq = SAIDA / 'produtos.xlsx'; dl.value.save_as(arq)
    wb = openpyxl.load_workbook(arq)
    ok(f'abas {wb.sheetnames}', wb.sheetnames == ['Produtos aplicados', 'Por OS x produto', 'Por fazenda x produto', 'Sobre'])
    ws = wb['Produtos aplicados']
    cab = [c.value for c in ws[1]]
    ok('abre direto na base: cabeçalho na linha 1', cab[:6] == ['Data', 'Dia da semana', 'Turno', 'Início', 'Fim', 'OS'] and 'Produto' in cab and 'Fazenda' in cab)
    ok(f'filtro automático ({ws.auto_filter.ref})', ws.auto_filter.ref == f'A1:{openpyxl.utils.get_column_letter(len(cab))}{ws.max_row}')
    ok(f'cabeçalho congelado ({ws.freeze_panes})', ws.freeze_panes == 'A2')
    linhas = [r for r in ws.iter_rows(min_row=2, values_only=True)]
    ok(f'uma linha por produto × talhão ({len(linhas)} = {nlin})', len(linhas) == nlin)
    ci = {c: i for i, c in enumerate(cab)}
    ok('OS, fazenda e produto preenchidos em todas as linhas', all(r[ci['OS']] and r[ci['Fazenda']] and r[ci['Produto']] for r in linhas))
    ok('data como data do Excel', hasattr(linhas[0][ci['Data']], 'year'))
    nomep = {x['id']: x['nome'] for x in d['produtos']}
    q = collections.defaultdict(float)
    for r in linhas: q[r[ci['Produto']]] += r[ci['Quantidade']] or 0
    dif = max(abs(q[nomep[k]] - v) for k, v in esperado_q.items())
    ok(f'quantidade por produto = dose × área (dif. máx {dif:.4f})', dif < 0.01)
    au = sum(r[ci['Área única (ha)']] or 0 for r in linhas)
    ok(f'"Área única" soma a área sem repetir ({au:.2f} = {area_un:.2f})', abs(au - area_un) < 0.01)
    so = sum((r[6] or 0) for r in wb['Por OS x produto'].iter_rows(min_row=2, values_only=True))
    sf = sum((r[4] or 0) for r in wb['Por fazenda x produto'].iter_rows(min_row=2, values_only=True))
    tq = sum(q.values())
    ok(f'resumos batem com a base (OS {so:.2f} · fazenda {sf:.2f} · base {tq:.2f})', abs(so - tq) < 0.02 and abs(sf - tq) < 0.02)
    ok('resumos com filtro e cabeçalho congelado', all(wb[n].auto_filter.ref and wb[n].freeze_panes == 'A2' for n in ['Por OS x produto', 'Por fazenda x produto']))
    sobre = ' '.join(str(c) for r in wb['Sobre'].iter_rows(values_only=True) for c in r if c)
    ok('aba Sobre com período, filtros e notas', 'Período' in sobre and 'Filtros' in sobre and 'Área única' in sobre)
    # filtro de produto
    pid = max(esperado_q, key=esperado_q.get)
    pg.select_option('[data-k="prod"]', pid); pg.wait_for_timeout(300)
    with pg.expect_download() as dl: pg.click('[data-exp="xlsx"]')
    a2 = SAIDA / 'produtos-um.xlsx'; dl.value.save_as(a2)
    l2 = list(openpyxl.load_workbook(a2)['Produtos aplicados'].iter_rows(min_row=2, values_only=True))
    ok(f'filtro Produto: só "{nomep[pid]}" ({len(l2)} linhas)', l2 and all(r[ci['Produto']] == nomep[pid] for r in l2))
    ok('com um produto, Área = Área única', abs(sum(r[ci['Área (ha)']] for r in l2) - sum(r[ci['Área única (ha)']] or 0 for r in l2)) < 0.01)
    pg.select_option('[data-k="prod"]', '')
    with pg.expect_download() as dl: pg.click('[data-exp="csv"]')
    c = SAIDA / 'produtos.csv'; dl.value.save_as(c)
    ok('CSV gerado', 'Produtos aplicados' in c.read_text(encoding='utf-8-sig'))
    with pg.expect_download(timeout=90000) as dl: pg.click('[data-exp="pdf"]')
    pdf = SAIDA / 'produtos.pdf'; dl.value.save_as(pdf)
    ok(f'PDF gerado ({pdf.stat().st_size // 1024} KB)', pdf.read_bytes()[:4] == b'%PDF')
    ok('sem erros', not er)
    b.close()
for s, n in res: print(s, n)
print(f'{sum(s == "PASSOU" for s, _ in res)}/{len(res)} passaram')
sys.exit(0 if all(s == 'PASSOU' for s, _ in res) else 1)

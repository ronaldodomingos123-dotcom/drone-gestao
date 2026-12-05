"""Aplicações: botão "Exportar Excel" baixa a base completa (operações, paradas, dias sem aplicação) dos filtros atuais.
Confere que o arquivo abre, que a soma da área bate com o total da tela e que horários/turno/dia da semana estão lá."""
import pathlib, re, tempfile, openpyxl
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); print(res[-1][0], n); return c
num = lambda s: float(s.replace('.', '').replace(',', '.'))
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(accept_downloads=True, viewport={'width': 1366, 'height': 900}); pg = ctx.new_page(); er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    pg.goto(URL + '#/aplicacoes'); pg.wait_for_selector('[data-ap-excel]')
    ok('botão "Exportar Excel" aparece em Aplicações', pg.locator('[data-ap-excel]').is_visible())
    rod = pg.locator('#ap-tabela tfoot').inner_text()
    n_ops = int(re.search(r'\((\d+) operações\)', rod).group(1)); area_tela = num(re.search(r'([\d.,]+) ha', rod).group(1))
    with pg.expect_download() as d: pg.click('[data-ap-excel]')
    dl = d.value; caminho = pathlib.Path(tempfile.mkdtemp()) / dl.suggested_filename; dl.save_as(caminho)
    ok(f'baixa um .xlsx ({dl.suggested_filename})', caminho.suffix == '.xlsx')
    wb = openpyxl.load_workbook(caminho, data_only=True)
    texto = {ws.title: [[c for c in r] for r in ws.iter_rows(values_only=True)] for ws in wb.worksheets}
    tudo = '\n'.join(' | '.join('' if c is None else str(c) for c in r) for rows in texto.values() for r in rows)
    for t in ['Operações', 'Paradas', 'Dias sem aplicação', 'Dia da semana', 'Início', 'Fim', 'Turno', 'Tempo efetivo', 'Área (ha)']:
        ok(f'arquivo tem "{t}"', t in tudo)
    # localiza a tabela de operações: linha de cabeçalho com "Dia da semana" e "Área (ha)"
    linhas = [r for rows in texto.values() for r in rows]
    i = next(k for k, r in enumerate(linhas) if r and 'Dia da semana' in [str(c) for c in r] and 'Tempo efetivo' in [str(c) for c in r])
    cab = [str(c) for c in linhas[i]]; ia = cab.index('Área (ha)'); idia = cab.index('Dia da semana')
    dados = []
    for r in linhas[i + 1:]:
        if not r or r[0] is None or str(r[0]).startswith('Total'): break
        dados.append(r)
    soma = sum(float(r[ia]) for r in dados if isinstance(r[ia], (int, float)))
    ok(f'uma linha por operação ({len(dados)} × {n_ops} na tela)', len(dados) == n_ops)
    ok(f'soma da área = total da tela ({soma:.2f} × {area_tela:.2f})', abs(soma - area_tela) < 0.06)
    ok('dia da semana preenchido', all(str(r[idia]) in ('domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado') for r in dados))
    ok('sem erros na página', not er)
print(f"{sum(r[0]=='PASSOU' for r in res)}/{len(res)} passaram")

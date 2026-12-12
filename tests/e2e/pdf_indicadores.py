"""PDF: cartões de indicadores em grade (até 6 por linha), sem cortar rótulo nem valor.
Exporta o relatório "Programação e ritmo" (14 indicadores) e "Resumo por OS" e confere no texto do PDF
que cada valor da tela aparece inteiro e que nenhum cartão terminou em "...".
Uso: python3 tests/e2e/pdf_indicadores.py [pasta_para_png]"""
import sys, pathlib, re, subprocess, tempfile
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
SAIDA = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
TMP = pathlib.Path(tempfile.mkdtemp())
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); return c
norm = lambda s: re.sub(r'\s+', ' ', s).strip()

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1366, 'height': 900}, accept_downloads=True)
    for rid in ['programacao', 'os']:
        pg.goto(URL + f'#/relatorios/ver?id={rid}'); pg.wait_for_selector('.rel-doc')
        kpis = pg.eval_on_selector_all('.rel-kpis > div', 'els => els.map(e => [e.querySelector("span").textContent, e.querySelector("b").innerText])')
        with pg.expect_download(timeout=60000) as dl: pg.click('[data-exp="pdf"]')
        arq = TMP / f'{rid}.pdf'; dl.value.save_as(str(arq))
        txt = norm(subprocess.run(['pdftotext', '-l', '1', str(arq), '-'], capture_output=True, text=True).stdout)
        topo = txt.split('Mês a mês')[0] if rid == 'programacao' else txt
        ok(f'[{rid}] {len(kpis)} indicadores na tela', len(kpis) >= 4)
        faltam = [v for _, v in kpis if norm(v).replace('−', '-') not in topo]
        ok(f'[{rid}] todos os valores inteiros no PDF' + (f' (faltam: {faltam})' if faltam else ''), not faltam)
        ok(f'[{rid}] nenhum cartão cortado com "..."', '...' not in topo.split('Mês a mês')[0][:1500])
        palavras = [r.split()[0] for r, _ in kpis]
        ok(f'[{rid}] rótulos legíveis (1ª palavra de cada um)', all(w in topo for w in palavras))
        if SAIDA:
            SAIDA.mkdir(parents=True, exist_ok=True)
            subprocess.run(['pdftoppm', '-r', '70', '-png', '-f', '1', '-l', '1', str(arq), str(SAIDA / f'pdf-{rid}')])
    b.close()

for s, n in res: print(s, n)
print(f'{sum(s == "PASSOU" for s, _ in res)}/{len(res)}')
sys.exit(0 if all(s == 'PASSOU' for s, _ in res) else 1)

"""Programação → Salvar imagem: baixa um PNG em largura de computador (>= 1200 px × 2), também em tela de celular,
com cabeçalho, gráficos e tabela inteira; a tela volta ao normal depois.
Uso: python3 tests/e2e/prog_imagem.py [pasta_para_png]"""
import sys, pathlib, struct, tempfile
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local#/programacao'
SAIDA = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(tempfile.mkdtemp())
SAIDA.mkdir(parents=True, exist_ok=True)
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); return c
def dim(p):
    b = open(p, 'rb').read(24); return struct.unpack('>II', b[16:24])

with sync_playwright() as p:
    b = p.chromium.launch()
    for rot, vp in [('computador', {'width': 1366, 'height': 900}), ('celular', {'width': 390, 'height': 844})]:
        pg = b.new_page(viewport=vp, accept_downloads=True); er = []; pg.on('pageerror', lambda e: er.append(str(e)))
        pg.goto(URL); pg.wait_for_selector('#g-prog-mes svg')
        ok(f'[{rot}] botões Imagem: resumo e completa', pg.locator('[data-prog-img]').count() == 2)
        ok(f'[{rot}] cabeçalho da imagem escondido na tela', not pg.locator('.prog-img-cab').is_visible())
        hs = {}
        for tipo in ['resumo', 'completa']:
            with pg.expect_download(timeout=60000) as dl: pg.click(f'[data-prog-img="{tipo}"]')
            arq = SAIDA / f'programacao-{tipo}-{rot}.png'; dl.value.save_as(str(arq))
            w, h = dim(arq); hs[tipo] = h
            ok(f'[{rot}] {tipo}: PNG {w}×{h} em largura de computador', w >= 2400 and h > 1500)
        ok(f'[{rot}] resumo bem mais curto que a completa ({hs["resumo"]} × {hs["completa"]})', hs['resumo'] < hs['completa'] * 0.6)
        ok(f'[{rot}] tela volta ao normal', pg.locator('#prog-img.exportando').count() == 0 and pg.evaluate('document.documentElement.scrollWidth') <= vp['width'] + 1)
        ok(f'[{rot}] detalhes voltam recolhidos', pg.locator('details.prog-mais[open]').count() == 0)
        ok(f'[{rot}] sem erros', not er)
        pg.close()
    b.close()
for s, n in res: print(s, n)
print(f'{sum(s == "PASSOU" for s, _ in res)}/{len(res)} passaram')
sys.exit(0 if all(s == 'PASSOU' for s, _ in res) else 1)

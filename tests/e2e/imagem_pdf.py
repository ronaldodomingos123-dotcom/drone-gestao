"""Salvar PDF (Sequência, Diário, Programação): baixa um PDF de 1 página com a imagem em alta resolução (3×),
na folha certa (deitada para imagem larga; da largura do A4 para imagem comprida)."""
import io, pathlib
from playwright.sync_api import sync_playwright
from pypdf import PdfReader
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
res = []
def ok(n, c): res.append(c); print(('PASSOU ' if c else 'FALHOU ') + n)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 1000}, accept_downloads=True); er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    for rota, sel, botao, nome in [('#/relatorios/sequencia', '#seq-tab', '[data-acao="pdf"]', 'sequencia'), ('#/relatorios/diario', '.tdr-tab', '[data-acao="pdf"]', 'diario'), ('#/programacao', '#prog-img', '[data-prog-img="pdf"]', 'programacao')]:
        pg.goto(URL + rota); pg.wait_for_selector(sel, timeout=30000)
        with pg.expect_download(timeout=90000) as dl: pg.locator(botao).first.click()
        d = dl.value; dados = pathlib.Path(d.path()).read_bytes()
        ok(f'[{nome}] arquivo .pdf ({d.suggested_filename})', d.suggested_filename.endswith('.pdf') and dados[:4] == b'%PDF')
        r = PdfReader(io.BytesIO(dados)); pag = r.pages[0]; w, h = float(pag.mediabox.width), float(pag.mediabox.height)
        im = list(pag.images)[0].image
        ok(f'[{nome}] 1 página, imagem {im.size[0]} px de largura (3×)', len(r.pages) == 1 and im.size[0] >= 3000)
        ok(f'[{nome}] folha {w:.0f}×{h:.0f} pt sem borda (largura do A4, proporção da imagem)', round(w) in (595, 842) and abs(h / w - im.size[1] / im.size[0]) < 0.01)
    ok('sem erros', not er); b.close()
print(f'{sum(res)}/{len(res)} passaram')

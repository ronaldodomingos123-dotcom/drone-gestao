"""Sequência: números sem "S" e imagem com "A seguir" reduzido (só as primeiras + "e mais N")."""
import pathlib, tempfile
from PIL import Image
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); print(res[-1][0], n); return c
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(accept_downloads=True, viewport={'width': 1366, 'height': 900}); pg = ctx.new_page(); er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    pg.goto(URL + '#/relatorios/sequencia'); pg.wait_for_selector('#seq-tab')
    tags = pg.locator('.seq-card .seq-tag, .seq-card .seq-tag-prox').all_inner_texts()
    ok(f'etiquetas sem "S" ({tags[:3]})', tags and not any(t.strip().startswith('S') or '· S' in t for t in tags))
    ok('tabela sem o "S" antes do número', pg.locator('#seq-tab .seq-s').count() == 0)
    # semeia 8 OS a mais (cópias de uma OS ainda não aplicada) na campanha aberta, para "A seguir" ter mais de 6
    pg.evaluate("""() => { const k='dap-proto-v1:dataset'; const d=JSON.parse(localStorage.getItem(k));
      const ap=new Set([...d.operacoes, ...(d.lancamentos||[])].map(x=>x.osId)); const base=d.ordens.find(o=>!ap.has(o.id) && o.status!=='cancelada' && o.status!=='concluida');
      const mx=Math.max(...d.ordens.filter(o=>o.campanhaId===base.campanhaId).map(o=>o.sequencia||0));
      for(let i=1;i<=8;i++) d.ordens.push({...base, id:base.id+'-c'+i, numero:String(9000+i), sequencia:mx+i});
      localStorage.setItem(k, JSON.stringify(d)); }""")
    pg.reload(); pg.wait_for_selector('#seq-tab')
    melhor = (0, None)
    for v in pg.locator('[data-k="campanha"] option').evaluate_all('os => os.map(o => o.value)'):
        if v.startswith('*'): continue
        pg.select_option('[data-k="campanha"]', v); pg.wait_for_timeout(250)
        c = pg.locator('.seq-card.c-seg .seq-card-it').count()
        if c > melhor[0]: melhor = (c, v)
    pg.select_option('[data-k="campanha"]', melhor[1]); pg.wait_for_timeout(300)
    n_seg = pg.locator('.seq-card.c-seg .seq-card-it').count()
    ok(f'demo tem mais de 6 em "A seguir" ({n_seg})', n_seg > 6)
    ok('na tela, "A seguir" mostra todas e não mostra o "e mais"', pg.locator('.seq-card.c-seg .seq-card-it:visible').count() == n_seg and not pg.locator('.seq-card-mais').is_visible())
    # simula o estado de exportação para conferir o que entra na imagem
    pg.evaluate("document.querySelector('#seq').classList.add('exportando')")
    vis = pg.locator('.seq-card.c-seg .seq-card-it:visible').count()
    mais = pg.locator('.seq-card-mais').inner_text() if pg.locator('.seq-card-mais').is_visible() else ''
    ok(f'na imagem, "A seguir" mostra só 6 ({vis}) e "e mais {n_seg - 6}"', vis == 6 and f'e mais {n_seg - 6}' in mais)
    pg.evaluate("document.querySelector('#seq').classList.remove('exportando')")
    # fechamento aplicado × obstáculos: na tela sim, na imagem não
    pg.select_option('[data-k="dias-conc"]', ''); pg.wait_for_timeout(300)
    ok('fechamento aparece na tela', pg.locator('.seq-fech').is_visible())
    pg.evaluate("document.querySelector('#seq').classList.add('exportando')")
    ok('fechamento fora da imagem', pg.locator('.seq-fech').count() == 1 and not pg.locator('.seq-fech').is_visible())
    pg.evaluate("document.querySelector('#seq').classList.remove('exportando')")
    pg.emulate_media(media='print'); ok('fechamento fora da impressão', not pg.locator('.seq-fech').is_visible()); pg.emulate_media(media='screen')
    with pg.expect_download() as d: pg.click('[data-acao="imagem"]')
    f = pathlib.Path(tempfile.mkdtemp()) / d.value.suggested_filename; d.value.save_as(f)
    im = Image.open(f); ok(f'imagem gerada ({im.size[0]}×{im.size[1]})', im.size[0] > 1000)
    pathlib.Path('/home/claude/trabalho').mkdir(exist_ok=True); im.save('/home/claude/trabalho/seq-imagem.png')
    ok('sem erros na página', not er)
print(f"{sum(r[0]=='PASSOU' for r in res)}/{len(res)} passaram")

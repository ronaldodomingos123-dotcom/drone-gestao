"""Diário → Adicionar observação → "Drone que não operou no dia": lista os drones sem voo, pede o motivo,
mostra a observação com o nome do drone parado, edita e exclui; aparece no Excel do dia."""
import pathlib, sys, tempfile, openpyxl
import re
# mesma base do diario_obs.py (2 drones voando em 26/10), lida do arquivo para não rodar aquele teste
SEED = re.search(r'SEED = """(.*?)"""', (pathlib.Path(__file__).parent / 'diario_obs.py').read_text(encoding='utf-8'), re.S).group(1)
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
from playwright.sync_api import sync_playwright
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); return c
SO_UM = SEED.replace("d.operacoes.push(op('op1', 'a1'), op('op2', 'a2'));", "d.operacoes.push(op('op1', 'a1'));").replace(", { id: 'pa2', operacaoId: 'op2', motivo: 'Vento acima do limite', inicio: '2026-10-26T20:30', fim: '2026-10-26T21:00' }", '')
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1366, 'height': 900}, accept_downloads=True)
    pg = ctx.new_page(); er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    pg.goto(URL + '#/dashboard'); pg.wait_for_selector('.destaque-valor'); pg.evaluate(SO_UM); pg.goto('about:blank'); pg.goto(URL + '#/relatorios/diario'); pg.wait_for_selector('[data-obs-nova]')
    pg.click('[data-obs-nova]'); pg.wait_for_selector('.modal')
    ok('opção "Drone que não operou no dia"', pg.locator('.modal input[name="obs-tipo"][value="parado"]').is_enabled())
    pg.check('.modal input[name="obs-tipo"][value="parado"]')
    ops = pg.locator('.modal [data-np-ac] option').all_inner_texts()
    ok(f'lista só o drone que não voou ({ops})', len(ops) == 1 and 'DR-02' in ops[0])
    pg.click('.modal [data-no-ok]')
    ok('pede o motivo', 'motivo' in pg.locator('.modal [data-no-msg]').inner_text().lower())
    pg.select_option('.modal [data-np-mot]', 'Manutenção'); pg.fill('.modal [data-np-det]', 'troca da bomba de calda')
    pg.click('.modal [data-no-ok]'); pg.wait_for_timeout(400)
    li = pg.locator('.dia-obs li').all_inner_texts()
    ok(f'observação com o drone parado ({li})', any(t.startswith('T70-P DR-02') and 'Não operou — Manutenção: troca da bomba de calda' in t for t in li) and len(li) == 2 and any(t.startswith('T70-P DR-01') and 'fim do turno' in t for t in li))
    with pg.expect_download() as d: pg.click('[data-exp="xlsx"]')
    f = pathlib.Path(tempfile.mkdtemp()) / 'd.xlsx'; d.value.save_as(f)
    txt = ' '.join(str(c) for ws in openpyxl.load_workbook(f).worksheets for r in ws.iter_rows(values_only=True) for c in r if c)
    ok('aparece no Excel do dia', 'T70-P DR-02' in txt and 'Não operou — Manutenção' in txt)
    i = [n for n, t in enumerate(li) if 'DR-02' in t][0]
    pg.click(f'[data-obs-editar="{i}"]'); pg.wait_for_selector('.modal [data-obs-txt]')
    ok('editar mostra o texto completo', 'T70-P DR-02 não operou — Manutenção' in pg.input_value('.modal [data-obs-txt]'))
    pg.fill('.modal [data-obs-txt]', 'T70-P DR-02 não operou — Manutenção: bomba trocada, volta amanhã'); pg.click('.modal [data-obs-ok]'); pg.wait_for_timeout(400)
    ok('edição salva', any('bomba trocada' in t for t in pg.locator('.dia-obs li').all_inner_texts()))
    pg.once('dialog', lambda d: d.accept())
    i = [n for n, t in enumerate(pg.locator('.dia-obs li').all_inner_texts()) if 'DR-02' in t][0]
    pg.click(f'[data-obs-excluir="{i}"]'); pg.wait_for_timeout(300)
    if pg.locator('.modal [data-confirmar], .modal .btn-perigo').count(): pg.locator('.modal .btn-perigo, .modal [data-confirmar]').first.click(); pg.wait_for_timeout(400)
    fic = pg.locator('.dia-obs li').all_inner_texts()
    ok(f'exclusão tira só a do drone parado ({fic})', not any('DR-02' in t for t in fic) and any('fim do turno' in t for t in fic))
    ok('sem erros', not er)
    b.close()
for s, n in res: print(s, n)
print(f'{sum(s == "PASSOU" for s, _ in res)}/{len(res)} passaram')
sys.exit(0 if all(s == 'PASSOU' for s, _ in res) else 1)

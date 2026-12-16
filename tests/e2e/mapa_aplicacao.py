import pathlib, json, sys
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
import re, tempfile
# Uso: python3 tests/e2e/mapa_aplicacao.py [mapa.kml] [pasta_saida]  (padrão: fixture de 5 zonas)
KML = sys.argv[1] if len(sys.argv) > 1 else str(pathlib.Path('tests/fixtures/mapa-5zonas.kml').resolve())
SAIDA = sys.argv[2] if len(sys.argv) > 2 else tempfile.mkdtemp()
txt = open(KML, encoding='utf-8', errors='ignore').read()
T = []
for pm in re.findall(r'<Placemark[\s>][\s\S]*?</Placemark>', txt):
    d = {k.lower(): v.strip() for k, v in re.findall(r'<SimpleData\s+name="([^"]+)"\s*>([\s\S]*?)</SimpleData>', pm)}
    if d.get('cod_zona') and d.get('cod_talhao'): T.append({'z': d['cod_zona'].lstrip('0') or '0', 't': d['cod_talhao'].lstrip('0') or '0', 'a': float(d.get('area_plantada') or 1), 'n': d.get('nome_zona') or d.get('nome_fazenda') or ''})
TOTAL = len(T); NZ = len({t['z'] for t in T})
zs = sorted({t['z'] for t in T}, key=lambda z: -sum(1 for t in T if t['z'] == z))[:6]
ZON = {z: next(t['n'] for t in T if t['z'] == z) or f'Fazenda {z}' for z in zs}
tal = [{'z': t['z'], 't': t['t'], 'a': t['a']} for t in T if t['z'] in ZON]
res = []
def pg_a4(arq):
    import pypdf; r = pypdf.PdfReader(arq); p = r.pages[0]; mb = [round(float(x)) for x in p.mediabox]
    ims = [v.get_object() for v in p['/Resources']['/XObject'].values()]
    return len(r.pages) == 1 and mb == [0, 0, 842, 595] and any(i.get('/Filter') == '/DCTDecode' and i.get('/Width', 0) >= 3500 for i in ims)
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); return c
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1440, 'height': 950}, accept_downloads=True); pg = ctx.new_page()
    er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    pg.route('**/server.arcgisonline.com/**', lambda r: r.abort())  # sem internet aqui: o satélite não carrega no teste
    pg.goto(URL + '#/dashboard'); pg.wait_for_selector('.destaque-valor')
    pg.evaluate("""([zon, tal]) => { const k='dap-proto-v1:dataset'; const d=JSON.parse(localStorage.getItem(k)); const u=d.unidades[0].id;
      for (const [c,n] of Object.entries(zon)) d.fazendas.push({id:'fz'+c, unidadeId:u, codigo:c, nome:n, municipio:''});
      for (const t of tal) d.talhoes.push({id:'t'+t.z+'_'+t.t, fazendaId:'fz'+t.z, codigo:t.t, areaHa:t.a||1});
      const pr=d.produtos.slice(0,3), doses=[0.5,0.15,0.3];
      const calda={volumeLHa:15, produtos:pr.map((x,i)=>({produtoId:x.id, dosePlanejada:doses[i], doseReal:null, unidade:'L/ha'}))};
      d.campanhas.push({id:'cprev', nome:'Fungicida 26/27 (situação ilustrativa)', inicio:'2026-12-30', fim:'2027-06-18', taxaLHa:15, calda});
      const pl=[[.85,.10,.05],[.45,.10,0],[0,.08,0],[1,0,0],[.85,.05,.10],[.9,.05,.05]]; const plano={}; Object.keys(zon).forEach((z,i)=>plano[z]=pl[i]); let n=4400;
      for (const z of Object.keys(plano)) { const ts=tal.filter(t=>t.z===z).sort((a,b)=>Number(a.t)-Number(b.t)); const [pA,pP,pO]=plano[z];
        const os={id:'os'+z, numero:String(n++), campanhaId:'cprev', fazendaId:'fz'+z, status:pO>0?'concluida':'em_execucao', concluidaManual:pO>0, emissao:'2026-12-08', calda, itens:ts.map(t=>({talhaoId:'t'+t.z+'_'+t.t, areaPlanejadaHa:t.a||1}))};
        d.ordens.push(os); const itens=[];
        ts.forEach((t,i)=>{const r=i/ts.length, a=t.a||1; if (r<pA) itens.push({talhaoId:'t'+t.z+'_'+t.t, areaHa:a*0.99}); else if (r<pA+pP) itens.push({talhaoId:'t'+t.z+'_'+t.t, areaHa:a*0.5}); else if (pO>0) itens.push({talhaoId:'t'+t.z+'_'+t.t, areaHa:a*0.6});});
        if (itens.length) { d.lancamentos=d.lancamentos||[]; d.lancamentos.push({id:'l'+z, data:'2026-12-13', campanhaId:'cprev', osId:os.id, itens, origem:'manual'}); } }
      localStorage.setItem(k, JSON.stringify(d)); localStorage.removeItem('dap-proto-v1:mapa-filtro'); }""", [ZON, tal])
    pg.goto('about:blank'); pg.goto(URL + '#/mapa'); pg.wait_for_selector('[data-mapa-imp]')
    ok('sem mapa: convite para importar', 'Importar mapa (KML)' in pg.inner_text('body'))
    pg.click('[data-mapa-imp]'); pg.set_input_files('[data-mi="arq"]', KML)
    pg.wait_for_selector('[data-mi="ok"]:not([disabled])', timeout=120000)
    resumo = pg.inner_text('[data-mi="res"]'); print(resumo.replace('\n', ' | '))
    ok(f'prévia da importação: {TOTAL} talhões e {NZ} zonas', f'{TOTAL:,}'.replace(',', '.') in resumo and str(NZ) in resumo)
    pg.click('[data-mi="ok"]'); pg.wait_for_selector('#mapa-leaflet canvas', state='attached', timeout=60000); pg.wait_for_timeout(1500)
    ok('mapa guardado no aparelho (IndexedDB) e não na base de dados', pg.evaluate("localStorage.getItem('dap-proto-v1:dataset').length") < 2_500_000 and 'TalhaoBase' not in pg.evaluate("localStorage.getItem('dap-proto-v1:dataset').slice(0,100)"))
    leg = pg.inner_text('.mapa-leg'); print(leg.replace('\n', ' | '))
    nums = [int(x.replace('.', '')) for x in re.findall(r'(?m)^(\d[\d.]*)$', leg)][:5]; ok(f'legenda conta todos os talhões do mapa ({sum(nums)} = {TOTAL})', sum(nums) == TOTAL)
    pg.screenshot(path=f'{SAIDA}/app-todas.png')
    pg.select_option('[data-mf="campanhaId"]', 'cprev'); pg.wait_for_timeout(800)
    pg.select_option('[data-mf="zona"]', zs[1]); pg.wait_for_timeout(1500)
    leg2 = pg.inner_text('.mapa-leg'); print(leg2.replace('\n', ' | '))
    n1 = sum(1 for t in T if t['z'] == zs[1]); nums2 = [int(x.replace('.', '')) for x in re.findall(r'(?m)^(\d[\d.]*)$', leg2)][:5]; ok(f'fazenda escolhida: {n1} talhões pintados pelos lançamentos', sum(nums2) == n1 and nums2[4] == 0)
    box = pg.locator('#mapa-leaflet').bounding_box()
    for dx, dy in [(0.75, 0.3), (0.55, 0.45), (0.3, 0.5)]:
        pg.mouse.move(box['x'] + box['width'] * dx, box['y'] + box['height'] * dy); pg.wait_for_timeout(250)
        if pg.locator('.mapa-tip-l').count(): break
    tip = pg.locator('.mapa-tip-l').first.inner_text() if pg.locator('.mapa-tip-l').count() else ''
    print('TIP', tip.replace('\n', ' | '))
    ok('quadro do talhão com campanha, produtos e estágio', 'Campanha' in tip and ('Produtos' in tip) and 'estágio' in tip)
    pg.screenshot(path=f'{SAIDA}/app-ipe.png')
    prods = pg.inner_text('.mapa-lado table.mapa-tab'); print(prods.replace('\n', ' | '))
    # reabrir: o mapa vem do aparelho, sem importar de novo
    pg.goto('about:blank'); pg.goto(URL + '#/mapa'); pg.wait_for_selector('#mapa-leaflet canvas', state='attached', timeout=60000)
    ok('reabrindo, o mapa vem do aparelho', 'Atualizar mapa (KML)' in pg.inner_text('body'))
    with pg.expect_download(timeout=90000) as dl: pg.click('[data-mapa-img="png"]')
    dl.value.save_as(f'{SAIDA}/app-imagem.png'); png = open(f'{SAIDA}/app-imagem.png', 'rb').read()
    import struct; lw, lh = struct.unpack('>II', png[16:24])
    ok(f'Salvar imagem gera PNG em alta resolução ({lw}×{lh})', png[:4] == b'\x89PNG' and lw >= 3500 and lh >= 1900)
    with pg.expect_download(timeout=90000) as dl: pg.click('[data-mapa-img="pdf"]')
    dl.value.save_as(f'{SAIDA}/app-mapa.pdf'); pdf = open(f'{SAIDA}/app-mapa.pdf', 'rb').read()
    ok(f'Salvar PDF gera PDF A4 deitado com a imagem ({len(pdf)//1024} KB)', pdf[:5] == b'%PDF-' and pg_a4(f'{SAIDA}/app-mapa.pdf') and dl.value.suggested_filename.endswith('.pdf'))
    # 2ª aplicação na mesma campanha: o período separa uma passada da outra
    z = zs[1]
    pg.evaluate("""(z) => { const k='dap-proto-v1:dataset'; const d=JSON.parse(localStorage.getItem(k));
      const os1=d.ordens.find(o=>o.id==='os'+z); os1.emissao='2026-11-01'; const l1=d.lancamentos.find(l=>l.id==='l'+z); l1.data='2026-11-10';
      const os2={...os1, id:'os2'+z, numero:'4500', emissao:'2026-12-10', status:'em_execucao', concluidaManual:false};
      d.ordens.push(os2);
      d.lancamentos.push({id:'l2'+z, data:'2026-12-13', campanhaId:'cprev', osId:os2.id, origem:'manual', itens: os1.itens.slice(0,5).map(i=>({talhaoId:i.talhaoId, areaHa:i.areaPlanejadaHa}))});
      localStorage.setItem(k, JSON.stringify(d));
      localStorage.setItem('dap-proto-v1:mapa-filtro', JSON.stringify({campanhaId:'cprev', zona:z, sat:true, sit:true, rv:true, nomes:true, de:'', ate:''})); }""", z)
    pg.goto('about:blank'); pg.goto(URL + '#/mapa'); pg.wait_for_selector('#mapa-leaflet canvas', state='attached', timeout=60000)
    num = lambda: [int(x.replace('.', '')) for x in re.findall(r'(?m)^(\d[\d.]*)$', pg.inner_text('.mapa-leg'))][:5]
    sem = num(); n1 = sum(1 for t in T if t['z'] == z)
    ok(f'campanha toda (1ª + 2ª somadas): nenhum talhão "aplicado" inteiro ({sem})', sem[0] <= 5 and sum(sem) == n1)
    pg.fill('[data-mf="de"]', '2026-12-01'); pg.locator('[data-mf="de"]').dispatch_event('change'); pg.wait_for_timeout(800)
    com = num()
    ok(f'período da 2ª aplicação: 5 aplicados, {n1 - 5} a aplicar ({com})', com[0] == 5 and com[2] == n1 - 5)
    pg.screenshot(path=f'{SAIDA}/app-periodo.png')
    ok('aviso do período na tela', 'Mostrando só as aplicações de 01/12/2026' in pg.inner_text('.mapa-filtros'))
    pg.fill('[data-mf="de"]', '2026-10-01'); pg.locator('[data-mf="de"]').dispatch_event('change'); pg.wait_for_timeout(300)
    pg.fill('[data-mf="ate"]', '2026-11-30'); pg.locator('[data-mf="ate"]').dispatch_event('change'); pg.wait_for_timeout(800)
    pri = num(); n_l1 = pg.evaluate("(z)=>JSON.parse(localStorage.getItem('dap-proto-v1:dataset')).lancamentos.find(l=>l.id==='l'+z).itens.length", z)
    ok(f'período da 1ª aplicação: só os {n_l1} talhões do lançamento de novembro ({pri})', pri[0] + pri[1] + pri[3] == n_l1 and sum(pri) == n1)
    lado = pg.inner_text('.mapa-lado')
    ok('produtos: só os usados no período, com título do período', 'produtos usados no período' in lado.lower() and pg.locator('.mapa-lado table.mapa-tab').first.locator('tbody tr').count() >= 1)
    pg.fill('[data-mf="de"]', '2026-12-14'); pg.locator('[data-mf="de"]').dispatch_event('change'); pg.wait_for_timeout(300)
    pg.fill('[data-mf="ate"]', '2026-12-14'); pg.locator('[data-mf="ate"]').dispatch_event('change'); pg.wait_for_timeout(800)
    lado = pg.inner_text('.mapa-lado')
    ok('período sem aplicação: nenhum produto listado', 'Nenhum produto usado no período' in lado and '0,00 L' not in lado)
    pg.click('[data-mper="tudo"]'); pg.wait_for_timeout(800)
    ok('Campanha toda limpa o período', num() == sem and pg.input_value('[data-mf="de"]') == '')
    # dose do bloco lateral = a usada nas aplicações, mesmo se a calda da campanha estiver diferente
    pg.evaluate("""() => { const k='dap-proto-v1:dataset'; const d=JSON.parse(localStorage.getItem(k)); const c=d.campanhas.find(c=>c.id==='cprev'); c.calda.produtos[0].dosePlanejada=0.2; localStorage.setItem(k, JSON.stringify(d)); }""")
    pg.goto('about:blank'); pg.goto(URL + '#/mapa'); pg.wait_for_selector('#mapa-leaflet canvas', state='attached', timeout=60000)
    linha = [t for t in pg.locator('.mapa-lado table.mapa-tab').first.locator('tbody tr').all_inner_texts() if 'Maturador A' in t or 'Fungicida A' in t]
    ok(f'dose mostrada = a usada (0,500), não a da calda da campanha (0,200) ({linha[:1]})', bool(linha) and '0,500' in linha[0] and '0,200' not in linha[0])
    # filtro por produto: a 2ª OS leva um produto que só ela tem; o mapa pinta só onde ele entrou
    pg.evaluate("""(z) => { const k='dap-proto-v1:dataset'; const d=JSON.parse(localStorage.getItem(k));
      d.produtos.push({id:'pX', nome:'Produto Só da 2ª', codigo:'99999', classe:'Inseticida', ativo:true});
      const os2=d.ordens.find(o=>o.id==='os2'+z); os2.calda={...os2.calda, produtos:[...os2.calda.produtos, {produtoId:'pX', dosePlanejada:0.1, doseReal:null, unidade:'L/ha'}]};
      localStorage.setItem(k, JSON.stringify(d));
      const f=JSON.parse(localStorage.getItem('dap-proto-v1:mapa-filtro')); f.zona=''; f.de=''; f.ate=''; localStorage.setItem('dap-proto-v1:mapa-filtro', JSON.stringify(f)); }""", z)
    pg.goto('about:blank'); pg.goto(URL + '#/mapa'); pg.wait_for_selector('#mapa-leaflet canvas', state='attached', timeout=60000)
    todos_p = num()
    ok('filtro Produto lista os produtos da campanha', pg.locator('[data-mf="prod"] option').count() >= 4 and 'Produto Só da 2ª' in pg.inner_text('[data-mf="prod"]'))
    pg.select_option('[data-mf="prod"]', 'pX'); pg.wait_for_timeout(1500)
    sx = num()
    ok(f'produto escolhido: pinta só os 5 talhões onde foi aplicado e os {n1 - 5} programados da OS que o leva ({sx})', sx[0] == 5 and sx[1] == 0 and sx[2] == n1 - 5 and sx[4] == TOTAL - n1)
    nomes = pg.locator('.mapa-nome-l').all_inner_texts()
    ok(f'foco: só o nome da fazenda pintada ({nomes})', len(nomes) == 1 and nomes[0].startswith(z + ' '))
    pg.screenshot(path=f'{SAIDA}/app-foco.png')
    def zoom(): return pg.evaluate("() => { const e=document.querySelector('.leaflet-proxy'); return e ? e.style.transform : '' }")
    zcom = zoom()
    pg.uncheck('[data-mc="foco"]'); pg.wait_for_timeout(1500); zsem = zoom()
    esc = lambda tr: float(re.search(r'scale\(([\d.e-]+)\)', tr).group(1)) if 'scale' in tr else 1.0
    ok(f'"Aproximar nos talhões pintados" aproxima o mapa ({esc(zcom):.0f} > {esc(zsem):.0f})', esc(zcom) > esc(zsem))
    pg.check('[data-mc="foco"]'); pg.wait_for_timeout(1200)
    lado = pg.inner_text('.mapa-lado')
    linhas = pg.locator('.mapa-lado table.mapa-tab').first.locator('tbody tr').all_inner_texts()
    ok(f'bloco de produtos mostra só o filtrado ({len(linhas)})', len(linhas) == 1 and 'Produto Só da 2ª' in linhas[0] and 'produto filtrado' in lado.lower())
    ok('título da legenda e cabeçalho da imagem com o produto', 'Situação dos talhões — Produto Só da 2ª' in pg.text_content('.mapa-lado') and 'Produto Só da 2ª' in pg.text_content('.mapa-img-cab'))
    pg.screenshot(path=f'{SAIDA}/app-produto.png')
    pg.click('.mapa-prod-nota [data-mprod]'); pg.wait_for_timeout(1200)
    ok('"Ver todos" volta à situação de todos os produtos', num() == todos_p and pg.input_value('[data-mf="prod"]') == '')
    pg.locator('.mapa-prod-lin', has_text='Produto Só da 2ª').click(); pg.wait_for_timeout(1200)
    ok('clicar na linha do produto filtra o mapa', pg.input_value('[data-mf="prod"]') == 'pX' and num() == sx)
    pg.select_option('[data-mf="campanhaId"]', [o for o in pg.eval_on_selector_all('[data-mf="campanhaId"] option', 'e=>e.map(x=>x.value)') if o != 'cprev'][0]); pg.wait_for_timeout(1200)
    ok('outra campanha sem o produto: filtro volta a "Todos"', pg.input_value('[data-mf="prod"]') == '')
    m = ctx.new_page(); m.set_viewport_size({'width': 390, 'height': 844}); m.route('**/server.arcgisonline.com/**', lambda r: r.abort())
    m.goto(URL + '#/mapa'); m.wait_for_selector('#mapa-leaflet canvas', state='attached', timeout=60000); m.wait_for_timeout(800)
    m.screenshot(path=f'{SAIDA}/app-celular.png'); ok('celular sem rolagem lateral', m.evaluate('document.documentElement.scrollWidth') <= 391)
    ok('sem erros na página', not er); print(er[:3])
    b.close()
for s, n in res: print(s, n)
print(f'{sum(s == "PASSOU" for s, _ in res)}/{len(res)} passaram')

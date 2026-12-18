"""Sequência: ordem ÚNICA (a mesma na campanha e em "Todas em andamento", com o mesmo número); OS nova entra no fim;
filtros e campanha concluída não mudam os números; ao reordenar, em aberto primeiro."""
import pathlib, re, sys
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); return c
SEED = re.search(r'SEED = """(.*?)"""', pathlib.Path('tests/e2e/diario_obs.py').read_text(), re.S).group(1)
EXTRA = """() => { const k='dap-proto-v1:dataset'; const d=JSON.parse(localStorage.getItem(k));
  const calda = d.campanhas[0].calda;
  d.campanhas.push({ id: 'c2', nome: 'Inseticida 26/27', tipo: 'Inseticida', cultura: 'Cana-de-açúcar', inicio: '2026-10-31', fim: '2026-11-15', calda });
  d.fazendas.push({ id: 'f2', unidadeId: 'u1', codigo: '47', nome: 'Fazenda Paraiso', municipio: '' }, { id: 'f3', unidadeId: 'u1', codigo: '145', nome: 'Fazenda Fundao', municipio: '' }, { id: 'f4', unidadeId: 'u1', codigo: '118', nome: 'Fazenda Quatro', municipio: '' });
  d.talhoes.push({ id: 't2', fazendaId: 'f2', codigo: 'GERAL', areaHa: 51, geral: true }, { id: 't3', fazendaId: 'f3', codigo: 'GERAL', areaHa: 63, geral: true }, { id: 't4', fazendaId: 'f4', codigo: 'GERAL', areaHa: 40, geral: true });
  const os = (id, num, camp, fz, t, seq, area) => ({ id, numero: num, campanhaId: camp, unidadeId: 'u1', fazendaId: fz, tipo: 'Pulverização', status: 'aberta', emissao: '2026-10-30', sequencia: seq, itens: [{ talhaoId: t, areaPlanejadaHa: area }], calda });
  d.ordens.push(os('o4', '3420', 'c1', 'f4', 't4', 2, 40), os('o2', '3663', 'c2', 'f2', 't2', 1, 51), os('o3', '3662', 'c2', 'f3', 't3', 2, 63));
  localStorage.setItem(k, JSON.stringify(d)); }"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); erros = []; pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.goto(URL + '#/dashboard'); pg.wait_for_selector('.destaque-valor'); pg.evaluate(SEED); pg.evaluate(EXTRA)
    pg.goto('about:blank'); pg.goto(URL + '#/relatorios/sequencia'); pg.wait_for_selector('[data-k="campanha"]')
    ds = lambda: pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")
    ordem = lambda: pg.evaluate("[...document.querySelectorAll('tr[data-os]')].map(t => t.dataset.os)")
    ok('opção "Todas em andamento" no seletor', pg.locator('[data-k="campanha"] option', has_text='Todas em andamento').count() == 1)
    pg.select_option('[data-k="campanha"]', '*todas'); pg.wait_for_timeout(300)
    ok(f'Todas: campanha mais antiga primeiro, cada uma na sua ordem ({ordem()})', ordem() == ['o1', 'o4', 'o2', 'o3'])
    t = pg.locator('#seq').inner_text()
    ok('título "Todas as campanhas", total programado das 4 OS (654,00) e nome da campanha na linha', 'Todas em andamento' in t and '654,00' in t and 'Inseticida 26/27' in pg.locator('tr[data-os="o2"]').inner_text())
    ok('cada linha mostra a data em que a OS saiu (30/10/2026)', 'saiu 30/10/2026' in pg.locator('tr[data-os="o2"]').inner_text() and 'início' not in pg.locator('tr[data-os="o2"]').inner_text())
    if len(sys.argv) > 1: pg.locator('#seq-tab').screenshot(path=sys.argv[1])
    ok('sem botão "Nova OS" em Todas', pg.locator('[data-novo="ordem"]').count() == 0)
    pg.fill('tr[data-os="o3"] [data-pos]', '1'); pg.press('tr[data-os="o3"] [data-pos]', 'Enter'); pg.wait_for_timeout(400)
    d = ds(); g = {o['id']: o.get('sequenciaGeral') for o in d['ordens']}; sq = {o['id']: o.get('sequencia') for o in d['ordens']}
    ok(f'mover em Todas: o3 vai para 1º ({ordem()}) e grava a ordem geral {g}', ordem() == ['o3', 'o1', 'o4', 'o2'] and g == {'o1': 2, 'o4': 3, 'o2': 4, 'o3': 1})
    ok(f'ordem única: a posição dentro de cada campanha acompanha a ordem geral ({sq})', sq == {'o1': 1, 'o4': 2, 'o3': 1, 'o2': 2})
    ok('auditoria marca "(ordem única)"', any('ordem única' in a['resumo'] for a in d['auditoria']))
    # OS nova pela importação (colar tabela) na campanha Fungicida: entra no FIM da ordem geral
    pg.click('[data-acao="importar"]'); pg.wait_for_selector('.modal .imp-texto')
    pg.select_option('.modal [data-imp="campanha"]', 'c1')
    pg.fill('.modal .imp-texto', 'Sequência\tFazenda\tO.S\tÁrea\tTítulo\n1\tFazenda Nova Z\t3999\t12,5\tFungicida'); pg.wait_for_timeout(400)
    pg.click('.modal [data-imp="confirmar"]'); pg.wait_for_timeout(600)
    d = ds(); nova = [o for o in d['ordens'] if o['numero'] == '3999']
    ok(f'OS nova da Fungicida entra no fim da ordem geral (5ª) e continua em Todas ({ordem()})', len(nova) == 1 and nova[0].get('sequenciaGeral') == 5 and ordem()[-1] == nova[0]['id'] and pg.locator('[data-k="campanha"]').input_value() == '*todas')
    ok('na campanha Fungicida ela entra no fim da campanha (3ª)', nova[0].get('sequencia') == 3)
    pg.select_option('[data-k="campanha"]', 'c2'); pg.wait_for_timeout(300)
    nums_c = pg.evaluate("[...document.querySelectorAll('tr[data-os] [data-pos]')].map(i => i.value)")
    ok(f'campanha Inseticida mostra a MESMA ordem e os MESMOS números de Todas ({ordem()} {nums_c})', ordem() == ['o3', 'o2'] and nums_c == ['1', '4'])
    # filtro de período não muda ordem nem números
    pg.fill('[data-k="conc-de"]', '2026-01-01'); pg.dispatch_event('[data-k="conc-de"]', 'change'); pg.wait_for_timeout(300)
    ok('filtro "Concluídas de" não muda a ordem nem os números', ordem() == ['o3', 'o2'] and pg.evaluate("[...document.querySelectorAll('tr[data-os] [data-pos]')].map(i => i.value)") == ['1', '4'])
    pg.click('[data-limpar-conc]'); pg.wait_for_timeout(200)
    pg.select_option('[data-k="campanha"]', '*todas'); pg.wait_for_timeout(200)
    pg.click('[data-acao="copiar"]'); pg.wait_for_timeout(300)
    # campanha concluída sai de "Todas" e vai para o grupo "Concluídas"; nome repetido ganha o início
    pg.evaluate("""() => { const k='dap-proto-v1:dataset'; const d=JSON.parse(localStorage.getItem(k));
      for (const o of d.ordens) if (o.campanhaId === 'c1') { o.status = 'concluida'; o.concluidaManual = true; }
      d.campanhas.push({ ...d.campanhas.find(c => c.id === 'c2'), id: 'c3', inicio: '2026-11-10' });
      d.ordens.push({ ...d.ordens.find(o => o.id === 'o2'), id: 'o9', numero: '3700', campanhaId: 'c3', sequencia: 1, sequenciaGeral: undefined });
      localStorage.setItem(k, JSON.stringify(d)); }""")
    pg.goto('about:blank'); pg.goto(URL + '#/relatorios/sequencia'); pg.wait_for_selector('[data-k="campanha"]')
    pg.select_option('[data-k="campanha"]', '*todas'); pg.wait_for_timeout(300)
    o = ordem()
    ok(f'Todas em andamento: sem as OS da campanha concluída ({o})', all(x in ('o2', 'o3', 'o9') for x in o) and len(o) == 3)
    nums = pg.evaluate("[...document.querySelectorAll('tr[data-os] [data-pos]')].map(i => i.value)")
    ok(f'campanha concluída não muda os números das outras; OS nova ganha o próximo ({nums})', nums == ['1', '4', '6'])
    ok('campanha concluída fica no grupo "Concluídas" do seletor', pg.locator('[data-k="campanha"] optgroup[label="Concluídas"] option').all_inner_texts()[0] == 'Todas concluídas' and pg.locator('[data-k="campanha"] optgroup[label="Concluídas"] option').count() == 2 and 'Fungicida' in pg.locator('[data-k="campanha"] optgroup[label="Concluídas"] option').nth(1).inner_text())
    rot = pg.locator('[data-k="campanha"] option').all_inner_texts()
    ok(f'nomes repetidos ganham início e nº de OS ({rot})', any('Inseticida 26/27 · início 31/10/2026 · 2 OS' in r for r in rot) and any('Inseticida 26/27 · início 10/11/2026 · 1 OS' in r for r in rot))
    pg.select_option('[data-k="campanha"]', 'c1'); pg.wait_for_timeout(300)
    ok('a campanha concluída continua consultável sozinha', len(ordem()) == 3)
    # mesma campanha importada duas vezes: passar a OS nova para a campanha original pelo formulário da OS
    pg.select_option('[data-k="campanha"]', 'c3'); pg.wait_for_timeout(300)
    pg.click('tr[data-os="o9"] [data-editar="ordem"]'); pg.wait_for_selector('.modal [name="campanhaId"]')
    opts = pg.locator('.modal [name="campanhaId"] option').all_inner_texts()
    ok(f'formulário da OS diferencia as campanhas de mesmo nome ({opts})', any('início 31/10/2026' in x for x in opts) and any('início 10/11/2026' in x for x in opts))
    pg.select_option('.modal [name="campanhaId"]', 'c2'); pg.locator('.modal .btn-pri').last.click(); pg.wait_for_timeout(500)
    d = ds(); o9 = [o for o in d['ordens'] if o['id'] == 'o9'][0]
    ok(f'OS passou para a campanha original e entrou no fim da sequência dela (seq {o9.get("sequencia")})', o9['campanhaId'] == 'c2' and o9.get('sequencia') == 3)
    # imagem: largura mínima 1200 px (3600 px com pixelRatio 3), títulos dos grupos numa linha
    pg.set_viewport_size({'width': 1000, 'height': 800})
    with pg.expect_download() as dl: pg.click('[data-acao="imagem"]')
    caminho = dl.value.path(); import struct
    with open(caminho, 'rb') as fh: cab = fh.read(24)
    larg = struct.unpack('>I', cab[16:20])[0]
    ok(f'imagem da sequência com 1200 px de largura mesmo em tela de 1000 px ({larg} px)', larg == 3600)
    ok('títulos dos grupos não quebram linha nem são cortados ("…")', pg.evaluate("[...document.querySelectorAll('.seq-card header span')].every(s => getComputedStyle(s).whiteSpace === 'nowrap' && s.scrollWidth <= s.clientWidth + 1)"))
    for w in (360, 700, 1000):
        pg.set_viewport_size({'width': w, 'height': 800}); pg.wait_for_timeout(200)
        ok(f'tela de {w} px: "Em andamento" inteiro', pg.evaluate("(() => { const s = [...document.querySelectorAll('.seq-card header span')].find(x => /andamento/i.test(x.textContent)); return !!s && s.scrollWidth <= s.clientWidth + 1 && s.getBoundingClientRect().right <= s.closest('header').getBoundingClientRect().right + 1; })()"))
    ok('sem erros de página', not erros)
    b.close()
for r, n in res: print(r, n)
print(f"{sum(1 for r, _ in res if r == 'PASSOU')}/{len(res)} passaram")

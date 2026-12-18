"""Fechamento do dia de turno noturno (caso real: 2º turno do Raphael, 16/12 18:40 → 17/12 05:00): grava sem
"data no futuro", e todos os voos (inclusive os depois da meia-noite) entram no dia da ficha."""
import pathlib, re, sys
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
SEED = re.search(r'SEED = """(.*?)"""', pathlib.Path('tests/e2e/fechamento.py').read_text(), re.S).group(1)
SEED = SEED.replace("fim: '2026-12-01'", "fim: '2026-12-31'").replace("horaInicio: '12:00', horaFim: '23:59'", "horaInicio: '15:50', horaFim: '05:00'")
DATA = '2026-12-16'
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); return c
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 900}); er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    pg.goto(URL); pg.wait_for_selector('.destaque-valor')
    pg.goto(URL + '#/configuracoes'); pg.wait_for_timeout(250); pg.click('[data-acao="base-propria"]'); pg.click('[data-ok]'); pg.wait_for_url(re.compile('#/fazendas')); pg.wait_for_selector('#fz-tab')
    pg.evaluate(SEED); pg.reload(); pg.wait_for_timeout(300)
    pg.goto(URL + '#/fechamento'); pg.wait_for_selector('#fch-previa')
    pg.fill('[data-f="data"]', DATA); pg.dispatch_event('[data-f="data"]', 'change'); pg.wait_for_timeout(150)
    pg.fill('[data-f="inicio"]', '18:40'); pg.fill('[data-f="fim"]', '05:00')
    pg.select_option('[data-f="turnoId"]', 'tn'); pg.wait_for_timeout(200)
    print('turno opções:', pg.eval_on_selector_all('[data-f="turnoId"] option', 'e=>e.map(x=>x.textContent)'))
    pg.click('[data-acao="add-drone"]'); pg.fill('[data-d="0"][data-k="area"]', '40,00')
    pg.click('[data-acao="add-faz"]'); pg.select_option('[data-z="0"][data-k="osId"]', 'o1'); pg.fill('[data-z="0"][data-k="real"]', '25,00')
    pg.click('[data-acao="add-faz"]'); pg.select_option('[data-z="1"][data-k="osId"]', 'o2'); pg.fill('[data-z="1"][data-k="real"]', '15,00')
    for k, v in [('tIni', '24'), ('urIni', '55'), ('vIni', '6'), ('tFim', '20'), ('urFim', '70'), ('vFim', '5')]: pg.fill(f'[data-c="{k}"]', v)
    pg.wait_for_timeout(600)
    pg.wait_for_timeout(600)
    t = pg.locator('#fch-previa').inner_text()
    ok('sem "data no futuro" e pronto para gravar', 'futuro' not in t and not pg.is_disabled('[data-acao="gravar"]'))
    pg.click('[data-acao="gravar"]'); pg.wait_for_timeout(800)
    d = pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")
    ops = sorted([(o['horaInicio'], o['horaFim'], o['data'], o.get('fechamentoDia')) for o in d['operacoes'] if o.get('fechamentoDia')])
    ok(f'2 voos gravados, um depois da meia-noite, todos no dia 16/12 ({ops})', len(ops) == 2 and ops[0][0] < '05:00' and all(o[2] == DATA and o[3] == DATA for o in ops))
    area = sum(i['areaHa'] for o in d['operacoes'] if o.get('fechamentoDia') for i in o['itens'])
    ok(f'área do turno inteira no dia ({area:.2f} ha)', abs(area - 40) < 0.01)
    # Diário do dia 16/12: horas reais do turno (18:40 → 05:00 do dia seguinte), não o "menor horário" 01:xx
    pg.goto(URL + '#/relatorios/diario'); pg.wait_for_timeout(800)
    txt = pg.locator('main').inner_text()
    m_ini = re.search(r'HORA INICIAL\s*\n\s*(\d{2}:\d{2})', txt, re.I); m_fim = re.search(r'HORA FINAL\s*\n\s*(\d{2}:\d{2})\s*(\+1 dia)?', txt, re.I)
    ok(f'Diário: hora inicial 18:40 e final 05:00 +1 dia ({m_ini and m_ini.group(1)} / {m_fim and m_fim.group(0).split(chr(10))[-1]})', bool(m_ini and m_fim) and m_ini.group(1) == '18:40' and m_fim.group(1) == '05:00' and bool(m_fim.group(2)))
    pg.screenshot(path='/tmp/diario-noturno.png', full_page=False)
    d = pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")
    ok('fechamento novo marca o voo da madrugada (diaSeguinte)', [o.get('diaSeguinte', False) for o in sorted((o for o in d['operacoes'] if o.get('fechamentoDia')), key=lambda o: o['horaInicio'])] == [True, False])
    # como os dados já gravados do Raphael: sem a marca nova e com o turno "1º Turno" (05:00–15:50, não passa da meia-noite)
    pg.evaluate("""() => { const k='dap-proto-v1:dataset'; const d=JSON.parse(localStorage.getItem(k));
      d.turnos.push({ id: 'tn1', nome: '1º Turno', horaInicio: '05:00', horaFim: '15:50', liderId: d.turnos[0].liderId, ativo: true });
      for (const o of d.operacoes) if (o.fechamentoDia) { delete o.diaSeguinte; o.turnoId = 'tn1'; }
      localStorage.setItem(k, JSON.stringify(d)); }""")
    pg.goto('about:blank'); pg.goto(URL + '#/relatorios/diario'); pg.wait_for_timeout(800)
    txt = pg.locator('main').inner_text()
    m_ini = re.search(r'HORA INICIAL\s*\n\s*(\d{2}:\d{2})', txt, re.I); m_fim = re.search(r'HORA FINAL\s*\n\s*(\d{2}:\d{2})\s*(\+1 dia)?', txt, re.I)
    m_jor = re.search(r'JORNADA\s*\n\s*([^\n]+)', txt, re.I); m_t = re.search(r'TEMP\. INICIAL\s*\n\s*[\d,]+\s*°C\s*\n\s*(\d{2}:\d{2})', txt, re.I)
    ok(f'dados já gravados + "1º Turno": Diário 18:40 → 05:00 +1 dia, jornada 10h 20min, clima inicial às 18:40 ({m_ini and m_ini.group(1)} / {m_fim and m_fim.group(1)} / {m_jor and m_jor.group(1)} / {m_t and m_t.group(1)})',
       bool(m_ini and m_fim and m_jor and m_t) and m_ini.group(1) == '18:40' and m_fim.group(1) == '05:00' and bool(m_fim.group(2)) and '10h 20min' in m_jor.group(1) and m_t.group(1) == '18:40')
    # Trocar turno no Diário: gravado como 1º Turno, era o Turno B (2º)
    pg.click('[data-turno-trocar]'); pg.wait_for_selector('[data-tt-para]')
    pg.select_option('[data-tt-de]', 'tn1'); pg.select_option('[data-tt-para]', 'tn'); pg.fill('[data-tt-mot]', 'era o 2º turno')
    pg.click('[data-tt-ok]'); pg.wait_for_timeout(600)
    d = pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")
    ops = [o for o in d['operacoes'] if o.get('fechamentoDia')]
    ok('Trocar turno: voos passam para o turno certo, com o líder dele, e fica no Histórico', all(o['turnoId'] == 'tn' for o in ops) and any('Turno trocado' in a['resumo'] and '1º Turno → Turno B' in a['resumo'] for a in d['auditoria']))
    txt = pg.locator('main').inner_text()
    ok('Diário mostra o turno certo e as horas certas', 'Turno B' in txt and re.search(r'HORA INICIAL\s*\n\s*18:40', txt, re.I) is not None)
    # Editar turno: mudar a data (16/12 → 15/12): voos, fechamentoDia e paradas vão juntos; Diário vai para a nova data
    pg.click('[data-turno-trocar]'); pg.wait_for_selector('[data-tt-data]')
    pg.fill('[data-tt-data]', '2026-12-15'); pg.fill('[data-tt-mot]', 'lançado no dia errado')
    antes_p = [p['inicio'] for p in pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")['paradas']]
    pg.click('[data-tt-ok]'); pg.wait_for_timeout(700)
    d = pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")
    ops = [o for o in d['operacoes'] if o.get('fechamentoDia')]
    ok(f'Editar turno → data 15/12: voos e fechamentoDia movidos ({sorted(set((o["data"], o["fechamentoDia"]) for o in ops))})', all(o['data'] == '2026-12-15' and o['fechamentoDia'] == '2026-12-15' and o['turnoId'] == 'tn' for o in ops))
    ok('paradas do turno movidas 1 dia para trás', all(p['inicio'] < a for p, a in zip(d['paradas'], antes_p)) if antes_p else True)
    ok('Histórico: "data 16/12/2026 → 15/12/2026"', any('data 16/12/2026 → 15/12/2026' in a['resumo'] for a in d['auditoria']))
    txt = pg.locator('main').inner_text()
    ok('Diário vai para 15/12 com as horas certas', '15/12/2026' in txt and re.search(r'HORA INICIAL\s*\n\s*18:40', txt, re.I) is not None)
    ok('sem erros de página', not er)
    b.close()
for r, n in res: print(r, n)
print(f"{sum(r == 'PASSOU' for r, _ in res)}/{len(res)} passaram")

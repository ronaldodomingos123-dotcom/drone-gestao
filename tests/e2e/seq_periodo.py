"""Sequência: consultar as OS concluídas num período (data da conclusão = último dia com aplicação), conferido com conta própria."""
import pathlib, json
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); return c
def num(t): return float(t.replace('.', '').replace(',', '.').split()[0])
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    pg.goto(URL + '#/relatorios/sequencia'); pg.wait_for_selector('#seq-tab')
    d = pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")
    camp = pg.input_value('[data-k="campanha"]')
    if camp in ('*todas', '*tudo'):
        camp = d['campanhas'][0]['id']; pg.select_option('[data-k="campanha"]', camp); pg.wait_for_timeout(300)
    # conta própria: OS concluídas da campanha e o último dia com área de cada uma
    ult = {}
    for x in d['operacoes'] + d.get('lancamentos', []):
        if any((i.get('areaHa') or 0) > 0 for i in x['itens']): ult[x['osId']] = max(ult.get(x['osId'], ''), x['data'])
    conc = [o for o in d['ordens'] if o['campanhaId'] == camp and o['status'] == 'concluida']
    datas = sorted(ult[o['id']] for o in conc if o['id'] in ult)
    ok(f'demo tem OS concluídas para testar ({len(conc)})', len(datas) >= 3)
    de, ate = datas[1], datas[-2]
    esperadas = {o['id'] for o in conc if o['id'] in ult and de <= ult[o['id']] <= ate}
    abertas = {o['id'] for o in d['ordens'] if o['campanhaId'] == camp and o['status'] not in ('concluida', 'cancelada')}
    apl = {}
    for x in d['operacoes'] + d.get('lancamentos', []):
        for i in x['itens']: apl[x['osId']] = apl.get(x['osId'], 0) + (i.get('areaHa') or 0)
    pg.fill('[data-k="conc-de"]', de); pg.dispatch_event('[data-k="conc-de"]', 'change'); pg.wait_for_timeout(200)
    pg.fill('[data-k="conc-ate"]', ate); pg.dispatch_event('[data-k="conc-ate"]', 'change'); pg.wait_for_timeout(300)
    ids = set(pg.locator('#seq-tab tbody tr[data-os]').evaluate_all('rs => rs.map(r => r.dataset.os)'))
    ok(f'tabela com as concluídas entre {de} e {ate} + as {len(abertas)} em aberto ({len(ids)} de {len(esperadas) + len(abertas)})', ids == esperadas | abertas and len(abertas) > 0)
    tot = sum(apl.get(i, 0) for i in esperadas | abertas)
    rod = pg.locator('#seq-tab tfoot td').nth(4).inner_text()
    ok(f'total aplicado {rod} = {tot:.2f}', abs(num(rod) - tot) < 0.006)
    ok('cartão diz "Concluídas no período" com a contagem certa', 'no período' in pg.locator('.seq-card.c-conc header').inner_text().lower() and pg.locator('.seq-card.c-conc header b').inner_text() == str(len(esperadas)))
    ok('aviso resume o período e diz que as em aberto também aparecem', f'{len(esperadas)}' in pg.locator('.aviso').first.inner_text() and 'em aberto' in pg.locator('.aviso').first.inner_text())
    ok('fechamento lista só as do período com a data de conclusão', pg.locator('.seq-fech tbody tr').count() == len(esperadas) and 'concluída em' in pg.locator('.seq-fech thead').inner_text().lower())
    ok('linha concluída mostra "concluída dd/mm/aaaa"', 'concluída ' in pg.locator('#seq-tab tbody tr.seq-concluida').first.inner_text())
    grupos = pg.evaluate("[...document.querySelectorAll('#seq-tab tbody tr[data-os]')].map(t => t.classList.contains('seq-concluida'))")
    ok('em aberto primeiro, concluídas depois', grupos == sorted(grupos) and True in grupos and False in grupos)
    import datetime
    sem_conc = lambda: not any(t for t in pg.locator('#seq-tab tbody tr[data-os]').all_inner_texts() if 'concluída ' in t)
    pg.click('[data-limpar-conc]'); pg.wait_for_timeout(300)
    ids = set(pg.locator('#seq-tab tbody tr[data-os]').evaluate_all('rs => rs.map(r => r.dataset.os)'))
    corte = (datetime.date.today() - datetime.timedelta(days=7)).isoformat()
    recentes = {o['id'] for o in conc if ult.get(o['id'], '') >= corte}
    ok(f'Limpar período: padrão "Últimos 7 dias" = em aberto + concluídas desde {corte} ({len(recentes)})', pg.input_value('[data-k="dias-conc"]') == '7' and ids == abertas | recentes and pg.locator('[data-limpar-conc]').count() == 0)
    fora = len(conc) - len(recentes)
    ok(f'aviso das {fora} concluídas há mais de 7 dias fora da lista', fora == 0 or f'{fora} concluídas há mais de 7 dias fora da lista' in pg.locator('#seq-tab').inner_text())
    pg.select_option('[data-k="dias-conc"]', ''); pg.wait_for_timeout(300)
    ids = set(pg.locator('#seq-tab tbody tr[data-os]').evaluate_all('rs => rs.map(r => r.dataset.os)'))
    ok('"Mostrar todas": todas as concluídas voltam', ids == abertas | {o['id'] for o in conc})
    pg.fill('[data-k="conc-de"]', de); pg.dispatch_event('[data-k="conc-de"]', 'change'); pg.wait_for_timeout(300)
    pg.select_option('[data-k="dias-conc"]', '0'); pg.wait_for_timeout(300)
    ok('escolher "Esconder todas" limpa o período e esconde as concluídas', pg.input_value('[data-k="conc-de"]') == '' and pg.locator('[data-limpar-conc]').count() == 0 and sem_conc())
    pg.fill('[data-k="conc-de"]', de); pg.dispatch_event('[data-k="conc-de"]', 'change'); pg.wait_for_timeout(300)
    pg.reload(); pg.wait_for_selector('#seq-tab')
    ok('ao voltar à tela: período não fica guardado; a escolha "Concluídas na lista" fica', pg.input_value('[data-k="conc-de"]') == '' and pg.input_value('[data-k="dias-conc"]') == '0' and sem_conc())
    pg.select_option('[data-k="dias-conc"]', ''); pg.wait_for_timeout(300)
    ordem_antes = pg.evaluate("[...document.querySelectorAll('#seq-tab tbody tr[data-os]')].map(t => t.dataset.os)")
    pg.click('[data-acao="renumerar"]'); pg.wait_for_timeout(400)
    linhas_r = pg.evaluate("[...document.querySelectorAll('#seq-tab tbody tr[data-os]')].map(t => [t.dataset.os, t.querySelector('[data-pos]').value])")
    nums_r = [int(n) for _, n in linhas_r]
    todos = sorted(o.get('sequenciaGeral') for o in pg.evaluate("JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))")['ordens'] if o['status'] != 'cancelada')
    ok(f'Renumerar: mesma ordem na tela, números crescentes, e a numeração única fica 1..{len(todos)} sem buracos', [i for i, _ in linhas_r] == ordem_antes and nums_r == sorted(nums_r) and todos == list(range(1, len(todos) + 1)))
    ok('sem erros de página', not er)
    b.close()
for r, n in res: print(r, n)
print(f"{sum(1 for r, _ in res if r == 'PASSOU')}/{len(res)} passaram")

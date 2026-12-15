"""Campanhas e calda → Corrigir dose de produto: troca a dose na calda da campanha, das OS e das aplicações
lançadas (só onde a dose atual é a escolhida), pede motivo, registra no Histórico e a quantidade é recalculada.
Uso: python3 tests/e2e/corrigir_dose.py"""
import pathlib, sys
from playwright.sync_api import sync_playwright
URL = pathlib.Path('dist/index.html').resolve().as_uri() + '?modo=local'
res = []
def ok(n, c): res.append(('PASSOU' if c else 'FALHOU', n)); return c
LER = "JSON.parse(localStorage.getItem('dap-proto-v1:dataset'))"
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 900}); er = []; pg.on('pageerror', lambda e: er.append(str(e)))
    pg.goto(URL + '#/dashboard'); pg.wait_for_selector('.destaque-valor')
    d = pg.evaluate(LER)
    # campanha e produto com aplicações; uma OS fica com dose diferente de propósito (não pode mudar)
    camp = next(c for c in d['campanhas'] if any(o['campanhaId'] == c['id'] and o['calda']['produtos'] for o in d['operacoes']))
    ops = [o for o in d['operacoes'] if o['campanhaId'] == camp['id']]
    prod = ops[0]['calda']['produtos'][0]['produtoId']; dose0 = ops[0]['calda']['produtos'][0]['dosePlanejada']
    pg.evaluate("""([cid, pid]) => { const k='dap-proto-v1:dataset'; const d=JSON.parse(localStorage.getItem(k));
      const o=d.ordens.find(o=>o.campanhaId===cid && o.calda.produtos.some(p=>p.produtoId===pid)); const p=o.calda.produtos.find(p=>p.produtoId===pid); p.dosePlanejada=9.99; o.__marcada=true;
      for (const op of d.operacoes) if (op.campanhaId===cid) for (const x of op.calda.produtos) if (x.produtoId===pid) x.doseReal=null; // como nos dados reais: só a planejada
      localStorage.setItem(k, JSON.stringify(d)); }""", [camp['id'], prod])
    d = pg.evaluate(LER)
    def contar(dd, dose):
        n = lambda c: any(x['produtoId'] == prod and abs(x['dosePlanejada'] - dose) < 1e-9 for x in (c or {}).get('produtos', []))
        return (sum(1 for o in dd['ordens'] if o['campanhaId'] == camp['id'] and n(o['calda'])), sum(1 for o in dd['operacoes'] if o['campanhaId'] == camp['id'] and n(o['calda'])))
    antes_os, antes_ops = contar(d, dose0)
    area = sum(i['areaHa'] for o in d['operacoes'] if o['campanhaId'] == camp['id'] and any(x['produtoId'] == prod and abs(x['dosePlanejada'] - dose0) < 1e-9 and x.get('doseReal') is None for x in o['calda']['produtos']) for i in o['itens'] if i['areaHa'] > 0)
    nova = round(dose0 * 1.5, 4)
    pg.goto('about:blank'); pg.goto(URL + '#/campanhas'); pg.wait_for_selector('[data-corrigir-dose]')
    pg.click('[data-corrigir-dose]'); pg.wait_for_selector('.modal [data-cd="prod"]')
    pg.select_option('.modal [data-cd="camp"]', camp['id']); pg.select_option('.modal [data-cd="prod"]', prod)
    opts = pg.locator('.modal [data-cd="atual"] option').all_inner_texts()
    ok(f'mostra as doses atuais com onde aparecem ({len(opts)})', len(opts) >= 2 and any('9,990' in o for o in opts))
    pg.select_option('.modal [data-cd="atual"]', str(dose0))
    pg.fill('.modal [data-cd="nova"]', f'{nova}'.replace('.', ','))
    prev = pg.inner_text('.modal [data-cd="prev"]')
    ok(f'prévia com as contagens ({prev.strip()[:90]})', f'{antes_os} OS' in prev and f'{antes_ops} aplicações' in prev and 'Falta o motivo' in prev)
    ok('sem motivo não deixa corrigir', pg.is_disabled('.modal [data-cd="ok"]'))
    pg.fill('.modal [data-cd="motivo"]', 'teste: dose da OS está diferente'); pg.wait_for_timeout(100)
    pg.click('.modal [data-cd="ok"]'); pg.wait_for_timeout(500)
    d2 = pg.evaluate(LER)
    ok(f'trocou nas OS e aplicações ({contar(d2, nova)} = {(antes_os, antes_ops)})', contar(d2, nova) == (antes_os, antes_ops) and contar(d2, dose0) == (0, 0))
    ok('OS com dose diferente não mudou', any(o.get('__marcada') and any(abs(x['dosePlanejada'] - 9.99) < 1e-9 for x in o['calda']['produtos']) for o in d2['ordens']))
    au = [a for a in d2.get('auditoria', []) if 'Dose de' in a.get('resumo', '') and 'corrigida' in a.get('resumo', '')]
    ok('registrado no Histórico com motivo', bool(au) and au[-1].get('motivo') == 'teste: dose da OS está diferente')
    # quantidade recalculada no relatório de produtos
    pg.goto('about:blank'); pg.goto(URL + '#/relatorios/ver?id=produtos'); pg.wait_for_selector('.rel-doc')
    pg.fill('[data-f="de"]', '2000-01-01'); pg.locator('[data-f="de"]').dispatch_event('change'); pg.wait_for_timeout(300)
    pg.select_option('[data-f="campanhaId"]', camp['id']); pg.wait_for_timeout(300); pg.select_option('[data-k="prod"]', prod); pg.wait_for_timeout(500)
    tabs = pg.locator('.rel-sec').nth(1).inner_text()
    ok('relatório de produtos usa a dose nova', f'{nova:.3f}'.replace('.', ',') in tabs or f'{nova:.4f}'.replace('.', ',') in tabs)
    ok('sem erros', not er)
    b.close()
for s, n in res: print(s, n)
print(f'{sum(s == "PASSOU" for s, _ in res)}/{len(res)} passaram')
sys.exit(0 if all(s == 'PASSOU' for s, _ in res) else 1)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deltaT, classeDeltaT, insumosPorOS, linhaOS, metaAcumulada, novoTurno, textoWhatsApp, type TurnoCalda } from '../src/domain/cadernoCalda';

const turno = (): TurnoCalda => ({ ...novoTurno('t1', '2026-12-18'), lider: 'Ronaldo', taxa: '15',
  caldas: [
    { id: 'a', ha: '60', os: '4325', rec: 'Fungicida', hora: '00:00', t: '23', ur: '87', v: '6', real: '' },
    { id: 'b', ha: '60', os: '4325/4326', rec: 'Fungicida', hora: '02:20', t: '22', ur: '89', v: '4', real: '' },
    { id: 'c', ha: '45', os: '4326', rec: 'Fungicida', hora: '08:40', t: '25', ur: '85', v: '4', real: '221.39' }],
  os: [{ id: 'o', os: '4326', faz: 'Bela Vista', zona: '10', area: '137.82', vol: '2128.18', ins: '' }] });

test('Delta T (Stull 2011): 25 °C e 50% ≈ 7,0; faixas', () => {
  // bulbo úmido de 25 °C / 50% ≈ 18,0 °C → Delta T ≈ 7,0
  assert.ok(Math.abs(deltaT(25, 50) - 7.0) < 0.2);
  assert.ok(deltaT(23, 87) > 0 && deltaT(23, 87) < 2);
  assert.equal(classeDeltaT(deltaT(23, 87)).nivel, 'baixo');
  assert.equal(classeDeltaT(5).nivel, 'bom');
  assert.equal(classeDeltaT(9).nivel, 'limite');
  assert.equal(classeDeltaT(11).nivel, 'parar');
  assert.ok(Number.isNaN(deltaT(NaN, 50)));
});

test('meta acumulada soma sobra + caldas; calda com 2 OS divide os hectares', () => {
  const t = turno();
  assert.equal(metaAcumulada(t), 165);
  assert.equal(metaAcumulada({ ...t, sobraHa: '6.5' }), 171.5);
  assert.deepEqual(insumosPorOS(t), { 4325: 90, 4326: 75 });
  const r = linhaOS(t, t.os[0]);
  assert.equal(r.ins, 75);
  assert.ok(Math.abs(r.taxa - 2128.18 / 137.82) < 1e-9);
});

test('texto do WhatsApp no formato do caderno', () => {
  const s = textoWhatsApp(turno());
  assert.ok(s.startsWith('*RELATÓRIO DE CALDA 18/12/26 – RONALDO*'));
  assert.ok(s.includes('Calda pra 60ha (Fungicida – OS 4325/4326)'));
  assert.ok(s.includes('Meta 165'));
  assert.ok(s.includes('Real: 221.39'));
});

test('novo turno herda líder e taxa e transforma a sobra na bomba em sobra (ha)', () => {
  const ant = { ...turno(), sobraL: '90', taxa: '15' };
  const n = novoTurno('t2', '2026-12-19', ant);
  assert.equal(n.sobraHa, '6.00');
  assert.equal(n.sobraDe, 'Ronaldo');
  assert.equal(n.caldas.length, 0);
});

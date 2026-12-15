/**
 * Camada base do mapa (contornos de todas as fazendas do KML): ~3 MB, por isso fica FORA da base de dados
 * (que é enviada inteira a cada alteração). Na nuvem: tabela própria, lida só por quem tem acesso e gravada só
 * pelo Gestor. No aparelho: IndexedDB (baixa uma vez; só baixa de novo quando a versão da nuvem muda).
 */
import type { MapaBase } from '../domain/mapaTalhoes';
import { nuvem } from './nuvem';
import { ErroNuvem, lerMapaNuvem, rpc } from './supabase';

const BANCO = 'dap-proto-v1-mapa', LOJA = 'mapa', CHAVE = 'base';
let memoria: MapaBase | null | undefined;

function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, erro) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(LOJA);
    r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error);
  });
}
async function lerLocal(): Promise<MapaBase | null> {
  try { const db = await abrir(); return await new Promise((ok) => { const q = db.transaction(LOJA).objectStore(LOJA).get(CHAVE); q.onsuccess = () => ok((q.result as MapaBase) ?? null); q.onerror = () => ok(null); }); } catch { return null; }
}
async function gravarLocal(m: MapaBase | null) {
  try { const db = await abrir(); await new Promise<void>((ok) => { const tx = db.transaction(LOJA, 'readwrite'); if (m) tx.objectStore(LOJA).put(m, CHAVE); else tx.objectStore(LOJA).delete(CHAVE); tx.oncomplete = () => ok(); tx.onerror = () => ok(); }); } catch { /* sem IndexedDB: fica só na memória */ }
}

/** Mapa base: do aparelho; na nuvem, confere a versão e baixa se mudou. `aviso` explica quando ficou a cópia do aparelho. */
export async function carregarMapaBase(): Promise<{ mapa: MapaBase | null; aviso?: string }> {
  if (memoria === undefined) memoria = await lerLocal();
  if (nuvem.modo === 'local') return { mapa: memoria };
  try {
    const v = await lerMapaNuvem(false);
    if (!v || !v.versao) { if (memoria) { memoria = null; await gravarLocal(null); } return { mapa: null }; }
    if (memoria && memoria.versao === v.versao) return { mapa: memoria };
    const c = await lerMapaNuvem(true);
    memoria = c?.dados ? { ...(c.dados as MapaBase), versao: c.versao } : null;
    await gravarLocal(memoria);
    return { mapa: memoria };
  } catch (e) {
    const er = e as ErroNuvem;
    if (/mapa_talhoes|does not exist|schema cache/i.test(er.message)) return { mapa: memoria ?? null, aviso: 'A nuvem ainda não tem a tabela do mapa: rode o SQL da v1.12.0 no Supabase.' };
    return { mapa: memoria ?? null, aviso: memoria ? 'Sem conexão: mostrando a cópia do mapa guardada neste aparelho.' : 'Sem conexão para baixar o mapa.' };
  }
}

/** Grava a camada base (só o Gestor). Na nuvem vai para a tabela própria; sempre fica a cópia no aparelho. */
export async function salvarMapaBase(m: MapaBase): Promise<MapaBase> {
  let final = { ...m, versao: (memoria?.versao ?? 0) + 1 };
  if (nuvem.modo !== 'local') {
    const r = await rpc<{ versao: number }>('salvar_mapa', { p_dados: { ...m, versao: 0 } });
    final = { ...m, versao: r.versao };
  }
  memoria = final; await gravarLocal(final);
  return final;
}

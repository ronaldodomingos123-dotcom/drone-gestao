/** Exporta um elemento da página como PNG ou PDF (compartilha no celular, baixa no computador). */
import { toCanvas } from 'html-to-image';
import { toast } from './dom';
import { carregarMotor } from './motores';

export async function exportarPNG(el: HTMLElement, arquivo: string, titulo: string, botao?: HTMLButtonElement, ocultarClasses: string[] = [], /** blocos que mantêm o tamanho de letra da tela (cabeçalhos justos, tabelas largas) */ semAmpliar?: string, formato: 'png' | 'pdf' = 'png') {
  const pdf = formato === 'pdf';
  if (pdf) arquivo = arquivo.replace(/\.png$/i, '.pdf');
  const rotulo = botao?.innerHTML;
  if (botao) { botao.disabled = true; botao.textContent = pdf ? 'Gerando PDF…' : 'Gerando imagem…'; }
  // largura da imagem: a da tela, quando for maior que a mínima de exportação (ex.: com o menu recolhido)
  el.style.setProperty('--larg-tela', `${Math.round(el.getBoundingClientRect().width)}px`);
  el.classList.add('exportando');
  // o que não entra na imagem sai do layout (senão a imagem fica com a altura dele, em branco)
  const fora = [...el.querySelectorAll<HTMLElement>('[data-nav],[data-sem-exportar]' + ocultarClasses.map((c) => `,.${c}`).join(''))];
  const dispAntes = fora.map((x) => x.style.display);
  fora.forEach((x) => { x.style.display = 'none'; });
  const desfazerDatas = datasBrasileiras(el);
  const desfazer = ampliarTexto(el, semAmpliar);
  try {
    const cv = await toCanvas(el, {
      pixelRatio: 3, // nítida também ao ampliar no celular
      backgroundColor: '#f3f5f9',
      skipFonts: true, // a fonte externa não é embutida; a imagem usa a fonte do sistema
      filter: (n) => !(n instanceof Element && (ocultarClasses.some((c) => n.classList.contains(c)) || (n instanceof HTMLElement && (n.dataset.nav !== undefined || n.dataset.semExportar !== undefined)))),
    });
    const paraBlob = (tipo: string, q?: number) => new Promise<Blob>((ok, erro) => cv.toBlob((b) => (b ? ok(b) : erro(new Error('o navegador não gerou a imagem'))), tipo, q));
    let blob: Blob;
    if (pdf) {
      const m = await carregarMotor<{ pdfImagem(j: Uint8Array, t: string): Promise<Uint8Array> }>('motor-export', '__motorExport');
      const bytes = await m.pdfImagem(new Uint8Array(await (await paraBlob('image/jpeg', 0.93)).arrayBuffer()), titulo);
      blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
    } else blob = await paraBlob('image/png');
    const file = new File([blob], arquivo, { type: blob.type });
    const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    if (nav.canShare && nav.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
      await nav.share({ files: [file], title: titulo });
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = arquivo;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
    toast(pdf ? 'PDF gerado.' : 'Imagem gerada.', 'ok');
  } catch (err) {
    if ((err as Error).name !== 'AbortError') toast(`Não foi possível gerar ${pdf ? 'o PDF' : 'a imagem'}: ${(err as Error).message}`, 'erro');
  } finally {
    desfazer();
    desfazerDatas();
    fora.forEach((x, i) => { x.style.display = dispAntes[i]; });
    el.classList.remove('exportando');
    el.style.removeProperty('--larg-tela');
    if (botao && rotulo !== undefined) { botao.disabled = false; botao.innerHTML = rotulo; }
  }
}

/**
 * Letras um pouco maiores só na imagem: textos pequenos (rótulos, legendas) crescem mais que os grandes.
 * Mede tudo antes de mudar (para um aumento não somar ao do pai) e devolve a função que desfaz.
 */
function ampliarTexto(raiz: HTMLElement, semAmpliar?: string): () => void {
  const els = [raiz, ...raiz.querySelectorAll<HTMLElement>('*')].filter((e) => !(e instanceof SVGElement) && !(semAmpliar && e.closest(semAmpliar)));
  const tam = els.map((e) => parseFloat(getComputedStyle(e).fontSize) || 0);
  const antes = els.map((e) => e.style.fontSize);
  els.forEach((e, i) => {
    const t = tam[i];
    if (!t) return;
    const f = t <= 12 ? 1.18 : t <= 14 ? 1.12 : t <= 20 ? 1.06 : 1;
    if (f > 1) e.style.fontSize = `${(t * f).toFixed(2)}px`;
  });
  return () => els.forEach((e, i) => { e.style.fontSize = antes[i]; });
}

/** Campo de data na imagem como dd/mm/aaaa (o navegador pode mostrar no formato dele, ex.: 10/19/2026). */
function datasBrasileiras(raiz: HTMLElement): () => void {
  const feitos: [HTMLInputElement, HTMLSpanElement, string][] = [];
  raiz.querySelectorAll<HTMLInputElement>('input[type="date"]').forEach((inp) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(inp.value);
    if (!m) return;
    const cs = getComputedStyle(inp);
    const sp = document.createElement('span');
    sp.textContent = `${m[3]}/${m[2]}/${m[1]}`;
    sp.style.cssText = `display:inline-block;font:${cs.font};color:${cs.color};letter-spacing:${cs.letterSpacing};padding:${cs.padding};width:${cs.width};box-sizing:border-box`;
    feitos.push([inp, sp, inp.style.display]);
    inp.style.display = 'none';
    inp.after(sp);
  });
  return () => feitos.forEach(([inp, sp, d]) => { sp.remove(); inp.style.display = d; });
}

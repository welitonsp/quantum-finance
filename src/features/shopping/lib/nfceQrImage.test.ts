import { describe, expect, it } from 'vitest';
import { parseGoNfceAccessEntry } from './nfceAccessEntry';
import { decodeNfceQrPixels, readNfceQrImage } from './nfceQrImage';

// QR fictício gerado para este teste. Matriz sem borda; a área quieta é adicionada abaixo.
const MATRIX = `
#######.##..##.#..#....#.####.#...#######
#.....#.###..##.#.##.#..#.#.#.###.#.....#
#.###.#.##.#..##.##..#.##.#..#.##.#.###.#
#.###.#.#.###...##....####.....##.#.###.#
#.###.#..###.#..##.#...##..#....#.#.###.#
#.....#.##.###.#.#..#.#......#.##.#.....#
#######.#.#.#.#.#.#.#.#.#.#.#.#.#.#######
..........###.#..#.###......###..........
##..###...##..####..###......#.##..#.####
###.#..#.####..#.##...##.###..#.#.###.###
#..##.####.#.####.#..#.##.####...####..##
##...#.###..##.##...##.#....##.#..#..#...
......#.####.#..#..#.#.##.#.###....#.....
##.#.#..##..###...###.#..#.#.#..###.#####
...#..#...####.#..#.#.######..#...##.##.#
.#.###.#.#.#...###...#..#..####...###..##
##.#.##.###...#.##.###..#...####.......#.
###..#.#.#.###.##.#....#.####.#...#######
.....##.##.##..#.#..#..##.####..#.###..##
.#..#....###..#..#####....#.##...#..##.#.
#.##..###...####..#.#.#...#.####...#.....
##.###..##...#..#..#.#.###.#.#..###.#####
.###.##.#....#..####...##.##..#.#....##.#
.....#.###..#....#####.##.####...#.#...##
###.#.#..#.#..###...###......#.###......#
###....###.##..#.##.#..#.#.##.#..########
....###.#..#####..#.#.########....#.#####
#####....###.#.#....##..#....#.##.#.#..#.
.#..####.#...#..#..#.#.##.######...#.....
######.##.#.###..#########.#....###.###.#
..#.#.#.##.#####..#.#..#.###..#..###....#
..#....#.#.#...###...###..#.###....#...#.
##..###.##....#....####.#....#.######..##
........##.###.##.#....#####..###...##.##
#######..#.##..#.#..####.#####.##.#.#.###
#.....#.###.#.#.####.#....#..####...#..#.
#.###.#.#...###...###.....#.##########...
#.###.#..##..#..#..#...###.#.#..##...##.#
#.###.#..#......#.##...#..###.##.#.#....#
#.....#.##..#....#.#####..#.#######.#..##
#######.##.#..##....#####...##.##..#...#.
`.trim().split('\n');

describe('leitor local de imagem do QR fiscal', () => {
  it('decodifica os pixels de um QR real e identifica a chave fictícia', () => {
    const zoom = 6;
    const width = (MATRIX.length + 8) * zoom;
    const rgba = new Uint8ClampedArray(width * width * 4).fill(255);
    for (const [y, row] of MATRIX.entries()) {
      for (const [x, pixel] of [...row].entries()) {
        if (pixel !== '#') continue;
        for (let dy = 0; dy < zoom; dy++) {
          for (let dx = 0; dx < zoom; dx++) {
            const i = (((y + 4) * zoom + dy) * width + (x + 4) * zoom + dx) * 4;
            rgba.fill(0, i, i + 3);
          }
        }
      }
    }
    const decoded = decodeNfceQrPixels(rgba, width, width);
    expect(decoded).toBe(
      'https://nfe.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe?p=52260711222333000181650010000001231123456780%7C3%7C1',
    );
    expect(parseGoNfceAccessEntry(decoded ?? '')?.mode).toBe('qr');
  });

  it('não inventa conteúdo em uma imagem sem código', () => {
    const width = 64;
    const rgba = new Uint8ClampedArray(width * width * 4).fill(255);
    expect(decodeNfceQrPixels(rgba, width, width)).toBeNull();
  });

  it('recusa formato vetorial e arquivo acima de 8 MB antes de decodificar', async () => {
    const svg = new File(['<svg/>'], 'qr.svg', { type: 'image/svg+xml' });
    const tooBig = new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'qr.png', { type: 'image/png' });
    await expect(readNfceQrImage(svg)).rejects.toThrow(/JPG, PNG ou WebP/);
    await expect(readNfceQrImage(tooBig)).rejects.toThrow(/8 MB/);
  });
});

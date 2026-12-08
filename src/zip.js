// ZIP simples (sem dependências): cada arquivo comprimido com deflate.
import zlib from "node:zlib";

export function criarZip(arquivos) { // [{ nome, dados: Buffer }]
  const partes = [], central = [];
  let pos = 0;
  const d = new Date(), dosHora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosData = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const a of arquivos) {
    const nome = Buffer.from(a.nome, "utf8"), dados = Buffer.isBuffer(a.dados) ? a.dados : Buffer.from(a.dados);
    const comp = zlib.deflateRawSync(dados), crc = zlib.crc32(dados);
    const loc = Buffer.alloc(30);
    loc.writeUInt32LE(0x04034b50, 0); loc.writeUInt16LE(20, 4); loc.writeUInt16LE(0x0800, 6); loc.writeUInt16LE(8, 8);
    loc.writeUInt16LE(dosHora, 10); loc.writeUInt16LE(dosData, 12); loc.writeUInt32LE(crc >>> 0, 14);
    loc.writeUInt32LE(comp.length, 18); loc.writeUInt32LE(dados.length, 22); loc.writeUInt16LE(nome.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(dosHora, 12); cen.writeUInt16LE(dosData, 14); cen.writeUInt32LE(crc >>> 0, 16);
    cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(dados.length, 24); cen.writeUInt16LE(nome.length, 28); cen.writeUInt32LE(pos, 42);
    partes.push(loc, nome, comp); central.push(cen, nome);
    pos += 30 + nome.length + comp.length;
  }
  const cd = Buffer.concat(central), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(cd.length, 12); fim.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, cd, fim]);
}

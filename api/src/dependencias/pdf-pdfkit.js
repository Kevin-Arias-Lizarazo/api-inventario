// @ts-check
// Minimal PDF builder over pdfkit (A4, built-in Helvetica fonts).
import PDFDocument from 'pdfkit';

/** Cell padding in points (Java PdfPCell default padding is 2). */
const RELLENO = 2;

/** @returns {import('./contratos.js').GeneradorPdf} */
export const crearGeneradorPdfkit = () => ({
  crear(opciones = {}) {
    const doc = new PDFDocument({
      size: 'A4',
      layout: opciones.horizontal ? 'landscape' : 'portrait',
      margin: opciones.margen ?? 40,
      bufferPages: false,
    });
    /** @type {Buffer[]} */
    const partes = [];
    doc.on('data', (/** @type {Buffer} */ b) => partes.push(b));
    const fin = new Promise((resolver, rechazar) => {
      doc.on('end', () => resolver(Buffer.concat(partes)));
      doc.on('error', rechazar);
    });
    const ancho = () => doc.page.width - doc.page.margins.left - doc.page.margins.right;

    return {
      titulo(texto, estilo = {}) {
        doc.font('Helvetica-Bold').fontSize(estilo.tamano ?? 16).text(texto, { align: 'center' });
        if (estilo.espacioDespues != null) doc.y += estilo.espacioDespues;
        else doc.moveDown(0.5);
      },
      texto(texto, estilo = {}) {
        doc.font(estilo.negrita ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(estilo.tamano ?? 10)
          .text(texto, { align: estilo.alinear ?? 'left' });
      },
      tabla(encabezados, filas, anchos, estilo = {}) {
        const total = ancho();
        const cols = anchos ?? encabezados.map(() => total / encabezados.length);
        const x0 = doc.page.margins.left;
        const bordes = estilo.bordes ?? false;
        /** @param {string[]} celdas @param {boolean} negrita */
        const fila = (celdas, negrita) => {
          doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica')
            .fontSize(negrita ? (estilo.tamanoEncabezado ?? 8) : (estilo.tamanoCelda ?? 8));
          const alto = Math.max(...celdas.map((c, i) => doc.heightOfString(c ?? '', { width: cols[i] - 2 * RELLENO }))) + 2 * RELLENO;
          if (doc.y + alto > doc.page.height - doc.page.margins.bottom) doc.addPage();
          const y = doc.y;
          let x = x0;
          celdas.forEach((c, i) => {
            doc.text(c ?? '', x + RELLENO, y + RELLENO, { width: cols[i] - 2 * RELLENO });
            if (bordes) doc.rect(x, y, cols[i], alto).lineWidth(0.5).stroke();
            x += cols[i];
          });
          if (!bordes) doc.moveTo(x0, y + alto).lineTo(x0 + total, y + alto).lineWidth(0.3).stroke();
          doc.x = x0;
          doc.y = y + alto;
        };
        fila(encabezados, true);
        for (const f of filas) fila(f, false);
        doc.moveDown(0.5);
      },
      espacio(lineas = 1) {
        doc.moveDown(lineas);
      },
      nuevaPagina() {
        doc.addPage();
      },
      async terminar() {
        doc.end();
        return /** @type {Promise<Buffer>} */ (fin);
      },
    };
  },
});

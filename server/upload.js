import multer from 'multer';
import { extractText, getDocumentProxy } from 'unpdf';
import { fail } from './http.js';

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024, files: 1, fields: 30, fieldSize: 1_000_000, fieldNameSize: 100, parts: 32 },
});
const PAGES = 500,
  PATIENCE = 20_000;
const TYPES = { pdf: 'application/pdf', txt: 'text/plain', md: 'text/plain' };

/** A photo or a screenshot, as the AI takes it. The first bytes say what it really is. */
export function readPicture(file) {
  const b = file.buffer,
    type =
      b[0] === 0xff && b[1] === 0xd8
        ? 'jpeg'
        : b.subarray(1, 4).toString('latin1') === 'PNG'
          ? 'png'
          : b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'
            ? 'webp'
            : fail(400, 'Choose a photo or a screenshot (JPG, PNG or WEBP).');
  return `data:image/${type};base64,${b.toString('base64')}`;
}
/** Checks the real content, not only the extension, and pulls out text the AI can read. */
export async function readUpload(file) {
  const name = Buffer.from(file.originalname, 'latin1').toString('utf8').slice(-200);
  const ext = name.split('.').pop().toLowerCase();
  if (!TYPES[ext]) fail(400, 'Upload a PDF, TXT or MD file.');
  let body;
  if (ext === 'pdf') {
    if (file.buffer.subarray(0, 5).toString() !== '%PDF-') fail(400, 'This file is not a real PDF.');
    try {
      const pdf = await getDocumentProxy(new Uint8Array(file.buffer), { isEvalSupported: false });
      if (pdf.numPages > PAGES) fail(400, `A PDF can have at most ${PAGES} pages.`);
      let late;
      try {
        body = (
          await Promise.race([
            extractText(pdf, { mergePages: true }),
            new Promise((_, no) => {
              late = setTimeout(no, PATIENCE, new Error('too slow'));
            }),
          ])
        ).text;
      } finally {
        clearTimeout(late);
      }
    } catch (e) {
      if (e.status) throw e;
      fail(400, 'This PDF could not be read. It may be damaged or password protected.');
    }
  } else {
    body = file.buffer.toString('utf8');
  }
  return { name, mime: TYPES[ext], body: body.replaceAll('\0', '').slice(0, 200_000) };
}

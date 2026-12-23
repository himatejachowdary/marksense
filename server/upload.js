import multer from 'multer';
import { extractText, getDocumentProxy } from 'unpdf';
import { fail } from './http.js';

export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 1 } });
const TYPES = { pdf: 'application/pdf', txt: 'text/plain', md: 'text/plain' };

/** Checks the real content, not only the extension, and pulls out text the AI can read. */
export async function readUpload(file) {
  const name = Buffer.from(file.originalname, 'latin1').toString('utf8').slice(-200);
  const ext = name.split('.').pop().toLowerCase();
  if (!TYPES[ext]) fail(400, 'Upload a PDF, TXT or MD file.');
  let body;
  if (ext === 'pdf') {
    if (file.buffer.subarray(0, 5).toString() !== '%PDF-') fail(400, 'This file is not a real PDF.');
    try {
      const pdf = await getDocumentProxy(new Uint8Array(file.buffer));
      body = (await extractText(pdf, { mergePages: true })).text;
    } catch { fail(400, 'This PDF could not be read. It may be damaged or password protected.'); }
  } else {
    body = file.buffer.toString('utf8');
  }
  return { name, mime: TYPES[ext], body: body.replaceAll('\0', '').slice(0, 200_000) };
}

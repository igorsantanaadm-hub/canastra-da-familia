// Fotos de perfil: escolher imagem, recortar/reduzir e enviar ao Supabase Storage.
import { sb } from './remote.js';

const SIZE = 320; // pixels (quadrado)

/** Abre o seletor de arquivos e resolve com o File escolhido (ou null). */
export function pickImage() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.display = 'none';
    input.addEventListener('change', () => { resolve(input.files[0] || null); input.remove(); });
    input.addEventListener('cancel', () => { resolve(null); input.remove(); });
    document.body.append(input);
    input.click();
  });
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não foi possível abrir esta imagem. Tente uma foto em JPG ou PNG.')); };
    img.src = url;
  });
}

/** Recorta o centro em quadrado e reduz para SIZE×SIZE (JPEG). */
export async function squareJpeg(file) {
  if (!file.type.startsWith('image/')) throw new Error('Escolha um arquivo de imagem.');
  if (file.size > 25 * 1024 * 1024) throw new Error('Imagem grande demais (máx. 25 MB).');
  const img = await loadImage(file);
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const sx = (img.naturalWidth - side) / 2;
  const sy = (img.naturalHeight - side) / 2;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, side, side, 0, 0, SIZE, SIZE);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao processar a imagem.'))), 'image/jpeg', 0.85));
}

/** Envia a foto do participante e retorna o endereço público. */
export async function uploadPhoto(participantId, file) {
  if (!navigator.onLine) throw new Error('É preciso estar conectado à internet para enviar fotos.');
  const blob = await squareJpeg(file);
  const path = `${participantId}/${Date.now()}.jpg`;
  const bucket = sb().storage.from('fotos');
  const { error } = await bucket.upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
  if (error) {
    if (/bucket not found/i.test(error.message)) throw new Error('O armazenamento de fotos ainda não foi configurado (execute supabase/fotos.sql no Supabase).');
    if (/row-level security|unauthorized|403/i.test(error.message)) throw new Error('Sem permissão para enviar esta foto.');
    throw new Error(error.message);
  }
  return bucket.getPublicUrl(path).data.publicUrl;
}

/** Familiar altera a própria foto (função set_my_photo no banco). */
export async function setMyPhoto(url) {
  const { error } = await sb().rpc('set_my_photo', { p_url: url });
  if (error) {
    if (/could not find the function|PGRST202/i.test(error.message + error.code)) throw new Error('A função de fotos ainda não foi configurada (execute supabase/fotos.sql no Supabase).');
    throw new Error(error.message);
  }
}

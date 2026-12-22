import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

export const STATUSES = ['baru', 'dikonfirmasi', 'dp', 'selesai', 'batal'];
export const LEAD_STATUSES = ['baru', 'dihubungi', 'booking', 'batal'];
const str = (v, n = 500) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const arr = (v, n = 12) => (Array.isArray(v) ? v.map((x) => str(x, 80)).filter(Boolean).slice(0, n) : []);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => {
  const x = createHash('sha256').update(String(a)).digest();
  const y = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(x, y);
};

function decodeImage(d) {
  const m = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(d || '');
  if (!m) return null;
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length < 100 || buf.length > 1_400_000) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8) return { buf, ext: 'jpg', type: 'image/jpeg' };
  if (buf[0] === 0x89 && buf[1] === 0x50) return { buf, ext: 'png', type: 'image/png' };
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return { buf, ext: 'webp', type: 'image/webp' };
  return null;
}

export function makeApi(store, env) {
  const authed = async (req, res) => {
    if (!env.ADMIN_PASSWORD) { res.status(503).json({ error: 'Password admin belum diatur' }); return false; }
    const k = req.headers['x-admin-key'];
    if (typeof k === 'string' && same(k, env.ADMIN_PASSWORD)) return true;
    await sleep(600);
    res.status(401).json({ error: 'Password salah' });
    return false;
  };
  const okPath = (p) => typeof p === 'string' && /^orders\/\d{8}T\d{6}Z_[a-f0-9]{10}\.json$/.test(p);
  const okLead = (p) => typeof p === 'string' && /^leads\/\d{8}T\d{6}Z_[a-f0-9]{10}\.json$/.test(p);

  const collection = (prefix, okp, statuses, withRefs) => async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await authed(req, res))) return;
    if (req.method === 'GET') {
      const paths = (await store.list(prefix)).filter(okp);
      const out = [];
      for (let i = 0; i < paths.length; i += 10) {
        const part = await Promise.all(paths.slice(i, i + 10).map(async (p) => {
          try { const o = await store.getJson(p); return o ? { ...o, _path: p } : null; } catch { return null; }
        }));
        out.push(...part.filter(Boolean));
      }
      out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return res.status(200).json({ orders: out });
    }
    if (req.method === 'PATCH') {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      if (!okp(b.path)) return res.status(400).json({ error: 'Path tidak valid' });
      const o = await store.getJson(b.path);
      if (!o) return res.status(404).json({ error: 'Data tidak ditemukan' });
      if (b.status !== undefined) {
        if (!statuses.includes(b.status)) return res.status(400).json({ error: 'Status tidak valid' });
        o.status = b.status;
      }
      if (b.note !== undefined) o.note = str(b.note, 2000);
      o.updatedAt = new Date().toISOString();
      await store.putJson(b.path, o);
      return res.status(200).json({ ok: true, order: { ...o, _path: b.path } });
    }
    if (req.method === 'DELETE') {
      const path = req.query && req.query.path;
      if (!okp(path)) return res.status(400).json({ error: 'Path tidak valid' });
      const files = [path];
      if (withRefs) {
        const o = await store.getJson(path);
        if (o && Array.isArray(o.referensi)) files.push(...o.referensi.filter((r) => /^refs\/[a-f0-9]{10}\/\d\.(jpg|png|webp)$/.test(r)));
      }
      await store.del(files);
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  };

  return {
    async submit(req, res) {
      res.setHeader('Cache-Control', 'no-store');
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      if (b.website) return res.status(200).json({ ok: true, code: 'ARC-OK' });
      const o = {
        nama: str(b.nama, 100), hp: str(b.hp, 30), acara: str(b.acara, 40), acaraLain: str(b.acaraLain, 80),
        tanggal: str(b.tanggal, 10), jam: str(b.jam, 5), jamBongkar: str(b.jamBongkar, 5),
        alamat: str(b.alamat, 1500), maps: str(b.maps, 500), paket: str(b.paket, 300),
        jasa: arr(b.jasa), jasaLain: str(b.jasaLain, 120), lokasi: str(b.lokasi, 10),
        warnaBunga: str(b.warnaBunga, 200), modelBackdrop: str(b.modelBackdrop, 200), namaBackdrop: str(b.namaBackdrop, 150),
        welcomeSign: str(b.welcomeSign, 200), request: str(b.request, 2000), addons: arr(b.addons, 10), addonLain: str(b.addonLain, 120),
      };
      const miss = [];
      if (!o.nama) miss.push('nama');
      if (o.hp.replace(/\D/g, '').length < 8) miss.push('hp');
      if (!o.acara) miss.push('acara');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(o.tanggal)) miss.push('tanggal');
      if (!/^\d{2}:\d{2}$/.test(o.jam)) miss.push('jam');
      if (!o.alamat) miss.push('alamat');
      if (!o.jasa.length) miss.push('jasa');
      if (!['Indoor', 'Outdoor'].includes(o.lokasi)) miss.push('lokasi');
      if (miss.length) return res.status(400).json({ error: 'Data belum lengkap', fields: miss });

      const id = randomBytes(5).toString('hex');
      const now = new Date();
      const createdAt = now.toISOString();
      const stamp = createdAt.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
      const code = 'ARC-' + stamp.slice(2, 8) + '-' + randomBytes(2).toString('hex').toUpperCase();
      const refs = (Array.isArray(b.referensi) ? b.referensi : []).slice(0, 3).map(decodeImage).filter(Boolean);
      const referensi = [];
      for (let i = 0; i < refs.length; i++) {
        const p = `refs/${id}/${i}.${refs[i].ext}`;
        await store.putBuffer(p, refs[i].buf, refs[i].type);
        referensi.push(p);
      }
      const order = { id, code, createdAt, status: 'baru', note: '', ...o, hp: o.hp.replace(/[^\d+]/g, ''), referensi };
      await store.putJson(`orders/${stamp}_${id}.json`, order);
      return res.status(200).json({ ok: true, code });
    },

    orders: collection('orders/', okPath, STATUSES, true),
    leads: collection('leads/', okLead, LEAD_STATUSES, false),

    async lead(req, res) {
      res.setHeader('Cache-Control', 'no-store');
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
      let b = req.body;
      if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
      if (!b || typeof b !== 'object') b = {};
      if (b.website) return res.status(200).json({ ok: true });
      const o = {
        mode: b.mode === 'b' ? 'b' : 'a', nama: str(b.nama, 100), hp: str(b.hp, 30), acara: str(b.acara, 40), acaraLain: str(b.acaraLain, 80),
        tanggal: /^\d{4}-\d{2}-\d{2}$/.test(b.tanggal || '') ? b.tanggal : '', lokasi: str(b.lokasi, 160), io: str(b.io, 12),
        model: arr(b.model, 8), warna: str(b.warna, 120), catatan: str(b.catatan, 500), gaya: str(b.gaya, 80),
      };
      if (!o.nama || o.hp.replace(/\D/g, '').length < 8 || !o.acara) return res.status(400).json({ error: 'Data belum lengkap' });
      const id = randomBytes(5).toString('hex');
      const createdAt = new Date().toISOString();
      const stamp = createdAt.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
      const lead = { id, createdAt, status: 'baru', note: '', ...o, hp: o.hp.replace(/[^\d+]/g, '') };
      await store.putJson(`leads/${stamp}_${id}.json`, lead);
      return res.status(200).json({ ok: true });
    },

    async file(req, res) {
      if (!(await authed(req, res))) return;
      const p = req.query && req.query.path;
      if (typeof p !== 'string' || !/^refs\/[a-f0-9]{10}\/\d\.(jpg|png|webp)$/.test(p)) return res.status(400).json({ error: 'Path tidak valid' });
      const f = await store.getRaw(p);
      if (!f) return res.status(404).json({ error: 'Tidak ditemukan' });
      res.setHeader('Content-Type', f.type);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.status(200).send(f.buf);
    },
  };
}

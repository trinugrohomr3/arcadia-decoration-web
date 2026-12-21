import { put, get, list, del } from '@vercel/blob';

const readBuf = async (r) => Buffer.from(await new Response(r.stream).arrayBuffer());

export const store = {
  async putJson(pathname, obj) {
    await put(pathname, JSON.stringify(obj), { access: 'private', contentType: 'application/json', allowOverwrite: true, addRandomSuffix: false });
  },
  async putBuffer(pathname, buf, type) {
    await put(pathname, buf, { access: 'private', contentType: type, allowOverwrite: true, addRandomSuffix: false });
  },
  async getJson(pathname) {
    const r = await get(pathname, { access: 'private', useCache: false });
    if (!r || r.statusCode !== 200) return null;
    return JSON.parse((await readBuf(r)).toString('utf8'));
  },
  async getRaw(pathname) {
    const r = await get(pathname, { access: 'private' });
    if (!r || r.statusCode !== 200) return null;
    return { buf: await readBuf(r), type: r.blob.contentType };
  },
  async list(prefix) {
    const out = [];
    let cursor;
    do {
      const r = await list({ prefix, cursor, limit: 1000 });
      out.push(...r.blobs.map((b) => b.pathname));
      cursor = r.hasMore ? r.cursor : undefined;
    } while (cursor);
    return out;
  },
  async del(paths) {
    if (paths.length) await del(paths);
  },
};

import { makeApi } from '../lib/core.js';
import { store } from '../lib/store.js';

const api = makeApi(store, process.env);
export default function handler(req, res) {
  return api.orders(req, res);
}

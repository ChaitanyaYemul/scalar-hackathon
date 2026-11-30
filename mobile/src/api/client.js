import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const base = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, '');
export const localVerificationInbox = /^http:\/\/(localhost|127\.0\.0\.1):54321\//i.test(base)
  ? 'http://localhost:54324' : null;
const storageKey = 'paanibaari.session';
let token = '';
let onExpired = () => {};

export async function session(value) {
  if (value === undefined) {
    token = Platform.OS === 'web' ? sessionStorage.getItem(storageKey) ?? '' : await SecureStore.getItemAsync(storageKey) ?? '';
    return token;
  }
  token = value;
  if (Platform.OS === 'web') {
    if (value) sessionStorage.setItem(storageKey, value);
    else sessionStorage.removeItem(storageKey);
  } else if (value) await SecureStore.setItemAsync(storageKey, value);
  else await SecureStore.deleteItemAsync(storageKey);
}

export function handleExpiration(callback) {
  onExpired = callback;
  return () => { onExpired = () => {}; };
}

export async function api(path, options = {}) {
  if (!base) throw new Error('Set EXPO_PUBLIC_API_URL to connect PaaniBaari.');
  const { method = 'GET', body, anonymous = false } = options;
  let response;
  for (let attempt = 0; attempt < (method === 'GET' ? 2 : 1); attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      response = await fetch(base + path, {
        method,
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(!anonymous && token ? { Authorization: 'Bearer ' + token } : {}) },
        body: body ? JSON.stringify(body) : undefined, signal: controller.signal,
      });
      break;
    } catch {
      if (attempt === (method === 'GET' ? 1 : 0)) throw new Error('Could not reach PaaniBaari. Check your connection and try again.');
    } finally { clearTimeout(timer); }
  }
  const result = await response.json().catch(() => null);
  if (response.status === 401 && !anonymous) {
    try { await session(''); } finally { onExpired(); }
  }
  if (!response.ok || !result?.success) {
    const error = new Error(result?.error?.message ?? 'PaaniBaari is temporarily unavailable.');
    error.code = result?.error?.code;
    throw error;
  }
  return result.data;
}

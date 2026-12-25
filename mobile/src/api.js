import { Capacitor, CapacitorHttp } from '@capacitor/core';
const sessionKey = 'forest-mobile-session-v1';
export let session = readSession();
function readSession() {
  try { return JSON.parse(localStorage.getItem(sessionKey)) || null; } catch { return null; }
}
export function saveSession(value) {
  session = value;
  if (value) localStorage.setItem(sessionKey, JSON.stringify(value));
  else localStorage.removeItem(sessionKey);
  window.dispatchEvent(new Event('forest-native-session'));
}
const endpoint = typeof __FOREST_API_URL__ !== 'undefined' ? __FOREST_API_URL__ : 'https://47.112.222.105/api';
export async function call(action, data = {}) {
  if (!endpoint) throw new Error('当前安装包尚未配置服务地址');
  const publicAction = action === 'mobileLogin' || action === 'mobileRegister';
  const token = publicAction ? null : session?.token;
  const headers = { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) };
  let status, result;
  if (Capacitor.isNativePlatform()) {
    const response = await CapacitorHttp.post({ url: endpoint, headers, data: { action, data }, connectTimeout: 15000, readTimeout: 65000 });
    status = response.status;
    result = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
  } else {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 65000);
    try {
      const response = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ action, data }), signal: controller.signal });
      status = response.status;
      result = await response.json();
    } finally { clearTimeout(timer); }
  }
  if (!publicAction && token !== session?.token) throw new Error('账号已切换，本次结果已忽略');
  if (status === 401 && token) { saveSession(null); window.dispatchEvent(new Event('forest-session-expired')); }
  if (status < 200 || status >= 300 || result?.code === -1 || result?.success === false || result?.rejected === true) {
    const error = new Error(result?.message || '连接服务失败，请稍后重试');
    error.status = status;
    throw error;
  }
  return result.data === undefined ? result : result.data;
}

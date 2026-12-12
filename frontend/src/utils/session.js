const SESSION_KEYS = ['uuid_token', 'user_role', 'username', 'org_name', 'org_code'];

export function clearSession() {
  SESSION_KEYS.forEach((k) => localStorage.removeItem(k));
}

export function isManagerRole(role = localStorage.getItem('user_role')) {
  return role === 'MANAGER' || role === 'ADMIN';
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

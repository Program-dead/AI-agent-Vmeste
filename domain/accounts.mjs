export function isAccountLogin(login) {
  return typeof login === 'string' && /^[a-z0-9_-]{3,32}$/.test(login);
}

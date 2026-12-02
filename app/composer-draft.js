// Keep each open tab's own editor. A newly opened tab can restore the last edit for this account.
export function readComposer(key) {
  try { return JSON.parse(sessionStorage.getItem(key) ?? localStorage.getItem(key)); }
  catch { return null; }
}
export function writeComposer(key,draft) {
  const value=JSON.stringify(draft);
  sessionStorage.setItem(key,value);
  localStorage.setItem(key,value);
}
export function clearComposer(key) {
  if(localStorage.getItem(key)===sessionStorage.getItem(key))localStorage.removeItem(key);
  sessionStorage.removeItem(key);
}

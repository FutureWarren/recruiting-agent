export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key,value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  node.append(...children.filter(x => x !== null && x !== undefined));
  return node;
}
export const h = (title, detail) => el('header',{class:'page-title'},el('h1',{},title),detail ? el('p',{},detail) : null);
export const card = (...children) => el('section',{class:'card'},...children);
export const link = (label, href, className) => el('a',{href, class:className},label);
export const field = (label, control) => el('label',{class:'field'},el('span',{},label),control);
export const input = (value = '', attrs = {}) => { const node = el('input',attrs); node.value=value || ''; return node; };
export const area = (value = '', attrs = {}) => { const node=el('textarea', attrs); node.value=value || ''; return node; };
export const muted = value => el('p',{class:'muted'},value);
export function action(label, handler, secondary = false) {
  const button = el('button',{type:'button',class:secondary?'secondary':'primary'},label);
  button.addEventListener('click',async () => {
    if (button.disabled || button.getAttribute('aria-busy') === 'true') return;
    button.setAttribute('aria-busy','true');
    try { await handler(button); }
    catch (error) { if (button.isConnected) announce(error.message, true); }
    finally { button.removeAttribute('aria-busy'); }
  });
  return button;
}
export function announce(message, isError = false) {
  const notice = document.getElementById('notice');
  if (notice) {notice.textContent=message; notice.classList.toggle('error',isError);}
}
export function personLink(url) {
  try {
    const u = new URL(url);
    return u.protocol==='https:' && ['www.linkedin.com','linkedin.com'].includes(u.host) && /^\/in\/[^/]+\/?$/.test(u.pathname) && !u.username && !u.password ? u.origin+u.pathname : '';
  } catch { return ''; }
}
export function navigateProvider(url, hosts) {
  const target = new URL(url);
  if (target.protocol !== 'https:' || !hosts.includes(target.hostname) || target.username || target.password) throw Error('Orbit received an unexpected provider address.');
  location.assign(target.href);
}

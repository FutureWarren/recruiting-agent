// Which Orbit for Chrome releases this workspace accepts.
// Without minimumReleaseId only the exact releaseId matches (the original
// rule). With it, every release from the minimum up is accepted, so a Chrome
// Web Store update still in review does not disconnect anyone.
const VERSION=/^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/;
export function compareRelease(a,b){
  const x=VERSION.exec(a||''),y=VERSION.exec(b||'');
  if(!x || !y)return null;
  for(let i=1;i<=4;i++){const d=Number(x[i]||0)-Number(y[i]||0);if(d)return d;}
  if(x[5]===y[5])return 0;
  if(!x[5])return 1;
  if(!y[5])return -1;
  return x[5]<y[5]?-1:1;
}
export function releaseAccepted(config,release){
  if(!config?.releaseId && !config?.minimumReleaseId)return true;
  if(typeof release!=='string')return false;
  if(!config.minimumReleaseId)return release===config.releaseId;
  const order=compareRelease(release,config.minimumReleaseId);
  return order!==null && order>=0;
}

// Which links lead to one application Orbit for Chrome can fill. A copy of the
// extension's rule (autopilot-postings.mjs), so that the list can say so before
// anything starts; the extension checks again.
const SITES=[
  /^https:\/\/[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com\/(?:[^/?#]+\/)+job\/[^/?#]+\/[^/?#]+_(?=[a-z0-9-]*\d)[a-z0-9]+(?:-[a-z0-9]+)*(?:\/apply(?:\/applyManually)?)?\/?(?:[?#]|$)/i,
  /^https:\/\/[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com\/(?:[^/?#]+\/)+job\/[^/?#]+_(?:jr|req|r)[-_]?\d[a-z0-9-]*(?:\/apply(?:\/applyManually)?)?\/?(?:[?#]|$)/i,
  /^https:\/\/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/[\w-]+\/jobs\/\d+\/?(?:[?#]|$)/i,
  /^https:\/\/jobs(?:\.eu)?\.lever\.co\/[\w-]+\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}(?:\/apply)?\/?(?:[?#]|$)/i,
  /^https:\/\/jobs\.ashbyhq\.com\/[^/?#]+\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}(?:\/application)?\/?(?:[?#]|$)/i,
  /^https:\/\/jobs\.smartrecruiters\.com\/[^/?#]+\/\d{6,}(?:-[\w-]*)?\/?(?:[?#]|$)/i,
  /^https:\/\/[a-z0-9-]+\.icims\.com\/(?:[^/?#]+\/)*jobs\/\d+(?:[/?#]|$)/i,
  /^https:\/\/(?:[a-z0-9-]+\.)*oraclecloud\.com\/hcmUI\/(?:[^/?#]+\/)*sites\/[^/?#]+\/(?:job|jobs\/preview)\/\d+(?:[/?#]|$)/i,
  /^https:\/\/(?:[a-z0-9-]+\.)*taleo\.net\/careersection\/[^/?#]+\/[^?#]*\?(?:[^#]*&)?(?:job|requisition)=\w{1,40}(?:[&#]|$)/i,
  /^https:\/\/(?:[a-z0-9-]+\.)*(?:successfactors|sapsf)\.(?:com|eu)\/(?=[^#]*[?&]company=[\w.-]+)(?=[^#]*[?&]career_job_req_id=\d+(?:[&#]|$))/i,
  /^https:\/\/(?:www\.)?optiver\.com\/join-us\/jobs\/events\/[a-z0-9-]+\/[a-z0-9-]+(?:\/apply)?\/?(?:[?#]|$)/i
];
// Greenhouse's form on its own page. Needs Orbit for Chrome 0.11.12.
const FORM=/^https:\/\/job-boards(?:\.eu)?\.greenhouse\.io\/embed\/job_app\?for=[\w-]+&token=\d+$/i;
export const formOnly=url=>FORM.test(url || '');
export const fillable=url=>formOnly(url) || SITES.some(site=>site.test(url || ''));
// Where to apply: the list's own link, or the form the server found behind it.
export const applyUrl=job=>job.apply || job.url;
// The same posting, whatever a link says about where it was found.
const bare=url=>{
  if(!url)return '';
  try{
    const link=new URL(url);
    for(const key of [...link.searchParams.keys()])if(/^(utm_\w+|source|src|gh_src)$/i.test(key))link.searchParams.delete(key);
    link.searchParams.sort();
    return link.href;
  }catch{return url;}
};
export const isFor=(from,job)=>[job.url,applyUrl(job)].some(url=>url && bare(url)===bare(from));

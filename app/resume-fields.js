// Only propose facts explicitly present in the header or a single education
// record. Employment, work eligibility and protected answers stay out of scope.
export function resumeFields(text) {
  const lines=text.slice(0,100000).split(/\r?\n/).map(x=>x.trim().replace(/\s+/g,' ')).filter(Boolean);
  const data={};
  const education=lines.findIndex(x=>/^(education|academic background)\s*:?$/i.test(x));
  const start=lines.findIndex(x=>/^(?:education|academic background|(?:professional |work )?experience|skills|summary|objective|projects)\s*:?$/i.test(x));
  const header=lines.slice(0,start<0?5:Math.min(start,6)).join('\n');
  const titleCase=word=>word===word.toUpperCase()&&word.length>1?word[0]+word.slice(1).toLowerCase():word;
  const name=(lines[0]?.split(/\s*[|•]\s*/)[0].replace(/^(?:Full )?Name:\s*/i,'')||'')
    .replace(/^([\p{L}][\p{L}’'.-]+) [A-Z]\. ([\p{L}][\p{L}’'.-]+)$/u,'$1 $2').split(' ').map(titleCase).join(' ');
  const unique=items=>{const set=new Set(items);return set.size===1?[...set][0]:undefined;};
  const email=unique(header.match(/[\w.+%-]+@[\w.-]+\.[a-z]{2,}/ig)||[]);
  if(email)data.email=email;
  if(email && /^[\p{L}][\p{L}’'.-]+ [\p{L}][\p{L}’'.-]+$/u.test(name) &&
    !/\b(design(?:er)?|engineer|manager|software|economics|developer|consultant|student|analyst|resume|curriculum|vitae|résumé|intern|director|graduate|university|college|scientist|citizen(?:ship)?|visa|sponsorship|authorized|veteran|disability|personal|contact|profile|application|authorization|gender|eligible|permanent|resident)\b/i.test(name)){
    [data.firstName,data.lastName]=name.split(' ');
  }
  const phone=unique(header.match(/(?<!\d)(?:\+1[. -]?)?(?:\(\d{3}\) ?|\d{3}[. -])\d{3}[. -]\d{4}(?!\d)/g)||[]);
  if(phone)data.phone=phone;
  for(const [key,pattern] of [['linkedin',/(?<![\w.@/-])(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[\w%-]+\/?(?=$|[\s|•,])/ig],['github',/(?<![\w.@/-])(?:https?:\/\/)?(?:www\.)?github\.com\/[a-z\d-]+\/?(?=$|[\s|•,])/ig]]){
    const handle=unique(header.match(pattern)||[]);
    if(handle)data[key]='https://'+handle.replace(/^https?:\/\//i,'');
  }
  if(education>=0){
    const section=lines.slice(education+1);
    const end=section.findIndex(x=>/\b(experience|skills|projects|activities|awards|certifications|employment)\s*:?$/i.test(x));
    const rows=section.slice(0,end<0?section.length:end);
    if(rows.length>20)return data; // A long unbounded section cannot establish a single degree.
    const schools=rows.map(x=>x.split(/\s*[|•]|\s+[–—-]\s+/)[0].trim().replace(/^((?:[\p{L}.’'&-]+ )*(?:University|College|Institute of Technology)(?: of [\p{L} ]+?)?),.*$/u,'$1'))
      .filter(x=>/\b(university|college|institute of technology)\b/i.test(x));
    if(schools.length===1){
      if(/^[\p{L} .’'&-]{3,120}$/u.test(schools[0]))data.school=schools[0];
      // A degree can start its line, or follow the school on the same line ("…, B.S. in Economics"). There it
      // needs the word "in": "Boston, MA, USA" is a place.
      const degrees=rows.map(x=>x.match(/^((?:Bachelor|Master) of [\p{L} ]{2,32}?|[BM]\.?(?:A|S)\.?)(?: in |, )([\p{L} &’'-]{2,80}?)(?=$|\s*[|•,;(]|\s+[–—-]\s)/iu) ||
        x.match(/[,|•]\s*((?:Bachelor|Master) of [\p{L} ]{2,32}?|[BM]\.?(?:A|S)\.?) in ([\p{L} &’'-]{2,80}?)(?=$|\s*[|•,;(]|\s+[–—-]\s)/iu)).filter(Boolean);
      if(degrees.length===1 && !/\b(?:gpa|graduation|expected|minor|honors)\b/i.test(degrees[0][2])){data.degree=degrees[0][1].trim();data.major=degrees[0][2].trim();}
      const year=unique([...rows.join('\n').matchAll(/\b(?:graduation(?: year| date)?|expected)\s*:?\s*(?:[A-Za-z]+\.?\s+)?(20\d\d)\b/ig)].map(m=>m[1]));
      if(year)data.graduationYear=year;
    }
  }
  return data;
}

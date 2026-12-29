// How many people a goal asks for in its own words: "one alum", "12 analysts",
// "三位校友". Null when it names no number, or names several.
const WORDS=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen','twenty'];
const ONE='alum|alumnus|alumna|person|contact|analyst|associate|banker|student|recruiter|partner|vp|vice president|founder|investor|professional|manager|director|consultant|engineer|trader|researcher|candidate|intern|employee|lawyer|developer|expert|email|draft';
const MANY='alumni|alums|alumnae|people|persons|contacts|analysts|associates|bankers|students|recruiters|partners|vps|vice presidents|founders|investors|professionals|managers|directors|consultants|engineers|traders|researchers|candidates|interns|employees|lawyers|developers|experts|emails|drafts';
const COUNTED=new RegExp(`(?<![\\w$.,-])(\\d{1,3}|${WORDS.slice(1).join('|')})\\s+((?:(?!of\\b|and\\b|or\\b|to\\b)[\\p{L}\\d'’&./-]+\\s+){0,5}?)(${MANY}|${ONE})\\b`,'giu');
const SINGLE=new RegExp(`\\b(?:to|find|email|contact|message|meet|with)\\s+(?:me\\s+)?(?:someone\\b|an?\\s+(?:(?!to\\b|for\\b|and\\b)[\\p{L}'’&./-]+\\s+){0,4}?(?:${ONE.replace('|email|draft','')})\\b)`,'iu');
const HAN={一:1,两:2,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10},CHINESE=/(\d{1,3}|[一两二三四五六七八九十]{1,3})\s*(?:位|名|个(?=[^，。,.\d]{0,12}(?:人|校友|学长|学姐|分析师|同学|联系人|招聘|顾问|经理)))/g;
const han=text=>{const [tens,ones]=text.split('十');return text.includes('十')?(tens?HAN[tens]:1)*10+(ones?HAN[ones]:0):HAN[text];};
export function peopleIn(goal){
  const text=String(goal || ''),found=[];
  for(const [,number,between] of text.matchAll(COUNTED))
    if(!/\b(?:years?|months?|weeks?|days?|hours?|minutes?|sentences?|words?|banks?|firms?|companies|schools?|rounds?)\b/i.test(between))found.push(/^\d/.test(number)?+number:WORDS.indexOf(number.toLowerCase()));
  for(const [,number] of text.matchAll(CHINESE))found.push(/^\d/.test(number)?+number:han(number));
  const numbers=[...new Set(found.filter(n=>n>=1 && n<=200))];
  if(numbers.length)return numbers.length===1?numbers[0]:null;
  return SINGLE.test(text)?1:null;
}

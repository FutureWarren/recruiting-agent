// What Apply needs to know that only the person can say. Asked once in the
// setup, shown and changed in Settings. Kept only in Orbit for Chrome.
const YES_NO=[['yes','Yes'],['no','No']];
const DECLINE=['decline','I prefer not to answer'];
export const STAYS='This answer stays in Chrome on this computer. It is never saved to your Orbit account.';
const VOLUNTARY='Voluntary. Employers ask this for equal-opportunity reporting. '+STAYS;
// Answered in this dialog, kept only in Chrome. Values match Orbit for Chrome.
export const PRIVATE=[
  {id:'workAuthorizedUS',kicker:'Work eligibility',title:'Are you authorized to work in the United States?',description:STAYS,choices:YES_NO,name:'Authorized to work in the US'},
  {id:'needsSponsorship',kicker:'Work eligibility',title:'Will you now or in the future need visa sponsorship?',description:STAYS,choices:YES_NO,name:'Needs visa sponsorship'},
  {id:'workLocations',kicker:'Your preferences',title:'Where would you like to work?',description:'One city per line, your favorite first.',type:'lines',name:'Preferred cities'},
  {id:'willingToRelocate',kicker:'Your preferences',title:'Are you willing to relocate?',choices:YES_NO,name:'Willing to relocate',optional:true},
  {id:'gender',self:true,title:'What is your gender?',choices:[['female','Female'],['male','Male'],['nonbinary','Non-binary'],DECLINE],name:'Gender'},
  {id:'hispanicLatino',self:true,title:'Are you Hispanic or Latino?',choices:[...YES_NO,DECLINE],name:'Hispanic or Latino'},
  {id:'race',self:true,title:'How do you describe your race?',choices:[['american-indian','American Indian or Alaska Native'],['asian','Asian'],['black','Black or African American'],
    ['pacific-islander','Native Hawaiian or Other Pacific Islander'],['white','White'],['two-or-more','Two or more races'],DECLINE],name:'Race'},
  {id:'veteran',self:true,title:'Are you a protected veteran?',choices:[...YES_NO,DECLINE],name:'Veteran status'},
  {id:'disability',self:true,title:'Do you have a disability?',choices:[['yes','Yes, or I had one'],['no','No'],DECLINE],name:'Disability status'}
].map(q=>q.self?{...q,kicker:'About you · voluntary',description:VOLUNTARY,optional:true}:q);
// Forms ask these again and again, so they are asked once, on one screen. All
// optional, nothing preselected, and they stay in Chrome like the answers above.
const HEARD=[['linkedin','LinkedIn'],['handshake','Handshake'],['indeed','Indeed'],['company-website','Company website'],['job-board','Job board'],['career-fair','Career fair'],['social-media','Social media']];
export const COMMON=[
  {id:'usCitizenOrPR',title:'US citizen or green card holder?',name:'US citizen or permanent resident',choices:YES_NO},
  {id:'over18',title:'Are you 18 or older?',name:'18 or older',choices:YES_NO},
  {id:'inOfficeOk',title:'Can you work in the office?',name:'Can work in office',choices:YES_NO},
  {id:'nonCompete',title:'Are you bound by a non-compete?',name:'Non-compete',choices:YES_NO},
  {id:'criminalRecord',title:'Have you ever been convicted of a crime?',name:'Criminal conviction',choices:YES_NO},
  {id:'relativeEmployee',title:'Relatives working where you apply?',name:'Relatives at the employer',choices:[['no','No']]},
  {id:'howHeard',title:'Where do you usually find jobs?',name:'How you found the job',select:HEARD}
];
export const MAX_RESUME=3*1024*1024; // What Orbit for Chrome can attach.
export const base64=file=>new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result).split(',')[1]);
  reader.onerror=()=>reject(Error('This file could not be read.'));
  reader.readAsDataURL(file);
});

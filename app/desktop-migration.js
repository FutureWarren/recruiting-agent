import { syncContacts, profileProposal } from './archive-activation.js'

const root = '/api/workspace/migration'
const sections = {
  user_profile: 'Profile', campaigns: 'Tasks', prospects: 'Contacts and drafts',
  saved_prompts: 'Saved tasks', outreach_suppressions: 'Contact exclusions', activity: 'Activity',
  campaign_outcomes: 'Task outcomes', prospect_transitions: 'Contact history'
}
const el = (tag, text) => {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return node
}
const btn = label => {
  const button = el('button', label)
  button.type = 'button'
  return button
}
const post = body => ({method:'POST', body})

export async function mountMigration(container, api) {
  const active = () => container.isConnected
  const status = el('p')
  status.setAttribute('role','status')
  const message = error => { status.textContent = error.message || 'The request could not be completed.' }
  const section = el('details')
  section.append(el('summary','Desktop data'))
  container.append(section)
  section.append(status)
  let loaded = false
  section.addEventListener('toggle', async () => {
    if (!section.open || loaded) return
    loaded = true
    try {
      const config = await api(root)
      if (!active()) return
      if (!config.enabled) { status.textContent = 'Desktop import is unavailable in this environment.'; return }
      status.textContent = ''
      const help = el('p', 'Export the account’s recruiting-agent.sqlite file on the computer that ran Orbit. Keep the original database and the private JSON backup.')
      const download = el('a','Download the Python 3 exporter')
      download.href = '/app/export-orbit.py'
      download.download = 'export-orbit.py'
      const command = el('pre','python3 export-orbit.py "/path/to/recruiting-agent.sqlite" orbit-export.json')
      const file = el('input')
      file.type = 'file'
      file.accept = '.json,application/json'
      const label = el('label','Preview your desktop export ')
      label.append(file)
      const review = el('div')
      const history = el('div')
      section.append(help,download,command,label,review,history)
      function showImports(imports) {
        history.replaceChildren()
        for (const item of imports) {
          const total = Object.values(item.counts).reduce((a,b)=>a+b,0)
          const receipt = el('details')
          receipt.dataset.snapshot = item.snapshot
          receipt.append(el('summary', total+(total===1?' record · ':' records · ')+new Date(item.completed_at).toLocaleString()))
          history.append(receipt)
          let current = 0
          const view = el('div')
          const actions = el('div'), result = el('div')
          actions.className='actions'
          result.setAttribute('role','status')
          receipt.append(actions,result,view)
          const archivePage=index=>api(root+'/'+item.snapshot+'/pages/'+index)
          const currentReceipt=()=>active() && receipt.isConnected
          function operation(label,run){
            const button=btn(label)
            actions.append(button)
            button.onclick=async()=>{
              for(const child of actions.children) child.disabled=true
              result.replaceChildren()
              try {await run()} catch(error){if(currentReceipt())result.append(el('p',error.message))}
              finally {for(const child of actions.children)child.disabled=false}
            }
          }
          if(item.counts.prospects)operation('Add contacts to My Network',async()=>{
            result.textContent='Checking archived exclusions and contact identities…'
            await syncContacts(archivePage,api,currentReceipt,({processed,reasons})=>{
              if(!currentReceipt())return
              result.replaceChildren(el('p',processed+(processed===1?' record synced with My Network.':' records synced with My Network.')))
              for(const [reason,count] of reasons)result.append(el('p',count+' · '+reason))
            })
          })
          if(item.counts.user_profile || item.counts.saved_prompts)operation('Review profile and saved goals',async()=>{
            const {profile:current}=await api('/api/workspace/profile')
            const proposal=await profileProposal(archivePage,currentReceipt,current)
            if(!currentReceipt())return
            result.replaceChildren(el('p','Select the values to add to your profile. Existing values are preserved.'))
            const changes=[]
            function choice(label,update){
              const row=el('label'), checkbox=el('input')
              checkbox.type='checkbox'
              row.className='check'
              row.append(checkbox,document.createTextNode(' '+label))
              result.append(row)
              changes.push({checkbox,update})
            }
            for(const f of proposal.fields)choice(f.label+' · '+f.value,(values)=>{values[f.key]=f.value})
            for(const value of proposal.additions)choice('Saved goal · '+value,(values)=>{values.savedGoals.push(value)})
            if(proposal.overflow)result.append(el('p',proposal.overflow+' saved entries exceed workspace limits and remain available in the archive.'))
            if(!changes.length){result.append(el('p','No empty fields or new saved goals to import.'));return}
            const apply=btn('Apply selected values')
            result.append(apply)
            apply.onclick=async()=>{
              const selected=changes.filter(item=>item.checkbox.checked)
              if(!selected.length){message(Error('Select a profile field or saved goal.'));return}
              const values={...current,savedGoals:[...(current.savedGoals || [])]}
              for(const item of selected)item.update(values)
              if(!values.name){message(Error('Add your name in Profile before importing saved goals.'));return}
              apply.disabled=true
              try {
                await api('/api/workspace/profile',{method:'PUT',body:{...values,expectedProfile:current}})
                if(currentReceipt()){result.replaceChildren(el('p','Selected values saved.'));window.dispatchEvent(new Event('orbit:profile-updated'))}
              }catch(error){if(currentReceipt())result.append(el('p',error.status===409?'Your profile changed. Review it again before applying.':error.message))}
              finally {apply.disabled=false}
            }
          })
          async function read(index) {
            try {
              const page = await api(root+'/'+item.snapshot+'/pages/'+index)
              if (!active()) return
              current = index
              view.replaceChildren(el('h4',sections[page.section] || page.section))
              for (const row of page.records) {
                const entry = el('details')
                entry.append(el('summary',row.name || row.label || row.email || row.message || row.event_type || ('Record '+row.id)))
                const list = el('dl')
                for (const [field,value] of Object.entries(row)) {
                  if (value !== null && value !== '') list.append(el('dt',field.replaceAll('_',' ')),el('dd',String(value)))
                }
                entry.append(list)
                view.append(entry)
              }
              const previous = btn('Previous page'), next = btn('Next page')
              previous.disabled = index === 0
              next.disabled = index + 1 >= page.pages
              previous.onclick = () => read(current-1)
              next.onclick = () => read(current+1)
              view.append(previous,el('span',' '+(index+1)+' / '+page.pages+' '),next)
            } catch (error) { message(error) }
          }
          receipt.addEventListener('toggle', () => { if (receipt.open && !view.childNodes.length && total) void read(0) })
        }
      }
      showImports(config.imports)
      let selection = 0
      file.onchange = async () => {
        const revision = ++selection
        const selected = file.files[0]
        review.replaceChildren()
        status.textContent = ''
        if (!selected) return
        try {
          const {manifest,pages} = JSON.parse(await selected.text())
          const preview = await api(root+'/preview',post({manifest}))
          if (!active() || revision !== selection) return
          if (!Array.isArray(pages) || pages.length !== preview.pages) throw Error('The export is incomplete.')
          const counts = Object.entries(preview.counts).filter(([,n])=>n).map(([k,n])=>sections[k]+' '+n).join(' · ')
          const confirm = btn('Import these records')
          review.append(el('p',counts || 'Empty workspace'), el('p','Records will appear here as desktop history. Past tasks and Gmail actions stay inactive.'),confirm)
          confirm.onclick = async () => {
            confirm.disabled = file.disabled = true
            try {
              for (const [index,content] of pages.entries()) {
                if (!active()) return
                status.textContent = 'Importing page '+(index+1)+' of '+pages.length+'…'
                await api(root+'/import',post({manifest,index,content}))
              }
              if (!active()) return
              await api(root+'/commit',post({manifest}))
              if (!active()) return
              showImports((await api(root)).imports)
              review.replaceChildren()
              file.value = ''
              status.textContent = 'Record counts and checksums verified. Your desktop history is available below.'
            } catch (error) { message(error) }
            finally { confirm.disabled = file.disabled = false }
          }
        } catch (error) { if (revision === selection) message(error) }
      }
    } catch (error) { loaded = false; message(error) }
  })
}

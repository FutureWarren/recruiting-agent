"""Combine a built Orbit Apply 0.9.x and the pinned staging connector for internal Chrome testing."""
import argparse
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('apply', type=Path)
parser.add_argument('destination', type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parent.parent
origin = 'https://web-first-preview-staging.up.railway.app'

def files(archive):
    with ZipFile(archive) as z:
        entries = [f for f in z.infolist() if not f.is_dir()]
        manifests = [f.filename for f in entries if Path(f.filename).name == 'manifest.json' and not f.filename.startswith('__MACOSX/')]
        if len(manifests) != 1:
            parser.error(f'Expected one extension manifest in {archive.name}.')
        prefix = manifests[0][:-len('manifest.json')]
        return {f.filename[len(prefix):]: z.read(f) for f in entries if f.filename.startswith(prefix) and not f.filename.startswith('__MACOSX/')}

def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError('Unsupported package structure: ' + old)
    return text.replace(old, new)

apply = files(args.apply)
connector = files(root / 'app/assets/orbit-browser.zip')
manifest = json.loads(apply['manifest.json'])
reference = json.loads(connector['manifest.json'])
if not manifest['version'].startswith('0.9.') or manifest.get('side_panel', {}).get('default_path') != 'popup.html#apply':
    parser.error('Supply the built Orbit Apply 0.9.x side-panel edition.')
if "ORBIT_EDITION = 'apply'" not in apply['staging-config.js'].decode():
    parser.error('Use the Apply edition of the package.')
manifest['name'] = 'Orbit Apply · Internal Preview'
manifest['version_name'] = manifest['version'] + ' · Outreach staging'
manifest['key'] = reference['key']
manifest['minimum_chrome_version'] = '120'
manifest['permissions'] = sorted(set(manifest['permissions']) | {'alarms'})
manifest['externally_connectable'] = reference['externally_connectable']
manifest['host_permissions'] = sorted(set(manifest.get('host_permissions', [])) | set(reference['host_permissions']))
manifest['background'] = {'service_worker':'preview-worker.js','type':'module'}
apply['manifest.json'] = (json.dumps(manifest,indent=2)+'\n').encode()
apply['preview-worker.js'] = b"import './background.js';\nimport './workspace-connection/background.js';\n"
config = apply['staging-config.js'].decode().splitlines()
config = ['export const ORBIT_MATCH_API_ORIGIN = "'+origin+'"' if line.startswith('export const ORBIT_MATCH_API_ORIGIN =') else line for line in config]
apply['staging-config.js'] = ('\n'.join(config)+'\n').encode()
for filename in ['background.js','people.js','application.js','profile.js','config.js']:
    data = connector[filename]
    if filename == 'background.js':
        source = data.decode()
        before, marker, handlers = source.partition('chrome.runtime.onMessage.addListener(')
        if not marker: parser.error('Missing internal message handler.')
        handlers = replace_once(handlers, "sender.url !== chrome.runtime.getURL('popup.html')",
                                "sender.frameId > 0 || sender.url?.split('#', 1)[0] !== chrome.runtime.getURL('popup.html')")
        for event in ['status','stop','authorize','application','revoke','return-to-workspace']:
            handlers = replace_once(handlers,"msg?.type === '"+event+"'" if "msg?.type === '"+event+"'" in handlers else "msg?.type==='"+event+"'",
                                  "msg?.type === 'orbit-panel-"+event+"'")
        source = before + marker + handlers
        source = replace_once(source,'installed: true, extensionId:','installed: true, orbitApplyPanel: true, extensionId:')
        data = source.encode()
    apply['workspace-connection/'+filename] = data
html = apply['popup.html'].decode()
for anchor in ['id="mode-tracker"','id="mode-autofill"','class="mode-switch"']:
    if anchor not in html: parser.error('Apply panel navigation changed.')
html = replace_once(html,'</head>','<link rel="stylesheet" href="workspace-panel.css"></head>')
apply['popup.html'] = replace_once(html,'</body>','<script type="module" src="workspace-panel.js"></script></body>').encode()
for file in ['js','css']:
    apply['workspace-panel.'+file] = (root/'scripts/apply-preview'/('panel.'+file)).read_bytes()
with ZipFile(args.destination,'x') as z:
    for name,data in sorted(apply.items()):
        if Path(name).is_absolute() or '..' in Path(name).parts: parser.error('Invalid file path')
        entry=ZipInfo(name);entry.compress_type=ZIP_DEFLATED;entry.external_attr=0o100644 << 16
        z.writestr(entry,data)

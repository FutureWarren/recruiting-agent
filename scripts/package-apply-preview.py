"""Reproducibly combine an approved Apply build and account connector for internal Chrome testing."""
import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('apply', type=Path)
parser.add_argument('destination', type=Path)
parser.add_argument('--connector', type=Path, help='Explicit account connector ZIP; defaults to this Web revision\'s pinned connector.')
parser.add_argument('--release-id', default='0.10.0-rc.1')
parser.add_argument('--extension-version', default='0.10.0')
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
connector_path = args.connector or root / 'app/assets/orbit-browser.zip'
connector = files(connector_path)
manifest = json.loads(apply['manifest.json'])
reference = json.loads(connector['manifest.json'])
input_version = manifest['version']
if not re.fullmatch(r'\d+(?:\.\d+){2,3}', args.extension_version) or manifest.get('side_panel', {}).get('default_path') != 'popup.html#apply':
    parser.error('Supply the built Orbit Apply side-panel edition and a valid Chrome version.')
if not re.search(r"ORBIT_EDITION\s*=\s*['\"]apply['\"]", apply['staging-config.js'].decode()):
    parser.error('Use the Apply edition of the package.')
if not re.fullmatch(r'[0-9A-Za-z][0-9A-Za-z._-]{0,63}', args.release_id):
    parser.error('Invalid release ID.')
connector_config = connector['config.js'].decode()
def configured(name):
    found = re.search(r'export const '+name+r'\s*=\s*[\'\"]([^\'\"]+)[\'\"]', connector_config)
    if not found:
        parser.error('Missing connector origin: '+name)
    return found.group(1)
workspace_origin, api_origin, relay_origin = [configured(k) for k in ['workspaceOrigin','apiOrigin','relayOrigin']]
if workspace_origin != origin or api_origin != origin or relay_origin != 'wss://web-first-relay-staging.up.railway.app':
    parser.error('This release packager accepts only the isolated Orbit staging environment.')
manifest['name'] = 'Orbit · Unified Preview'
manifest['version'] = args.extension_version
manifest['version_name'] = args.release_id
manifest['key'] = reference['key']
manifest['minimum_chrome_version'] = '120'
manifest['permissions'] = sorted(set(manifest['permissions']) | {'alarms'})
manifest['externally_connectable'] = reference['externally_connectable']
manifest['host_permissions'] = sorted(set(manifest.get('host_permissions', [])) | set(reference['host_permissions']))
manifest['background'] = {'service_worker':'preview-worker.js','type':'module'}
apply['manifest.json'] = (json.dumps(manifest,indent=2)+'\n').encode()
apply['preview-worker.js'] = b"import './background.js';\nimport './workspace-connection/background.js';\n"
config = apply['staging-config.js'].decode().splitlines()
settings = {'ORBIT_MATCH_API_ORIGIN':api_origin, 'ORBIT_WORKSPACE_ORIGIN':workspace_origin,
            'ORBIT_UNIFIED_ENVIRONMENT':' '.join([workspace_origin,api_origin,relay_origin]),
            'ORBIT_UNIFIED_WORKSPACE':True, 'ORBIT_RELEASE_ID':args.release_id}
for key,value in settings.items():
    line = 'export const '+key+' = '+json.dumps(value)+';'
    found = [i for i,current in enumerate(config) if re.match(r'export const '+key+r'\s*=',current)]
    if len(found)>1: parser.error('Duplicate package setting: '+key)
    if found: config[found[0]] = line
    else: config.append(line)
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
        if 'extensionId: chrome.runtime.id, releaseId, capabilities' in source:
            # The source connector exports zero native capabilities. Enable those
            # in its config only after combining the native account bridge below.
            if 'return {releaseId, capabilities, paired:Boolean(grant),' not in source:
                parser.error('The connector must report its release in status and pairing.')
            source = replace_once(source,'installed: true, extensionId:','installed: true, orbitApplyPanel: true, extensionId:')
        else:
            # Compatibility for the pinned pre-unification connector ZIP.
            metadata = 'releaseId: '+json.dumps(args.release_id)+', capabilities: {nativeProfileSync:1, unifiedWorkspace:1}, '
            source = replace_once(source,'installed: true, extensionId:','installed: true, orbitApplyPanel: true, '+metadata+'extensionId:')
            source = replace_once(source,'return {paired:Boolean(grant),','return {'+metadata+'paired:Boolean(grant),')
            source = replace_once(source, "{ code, deviceId, extensionId: chrome.runtime.id }", "{ code, deviceId, extensionId: chrome.runtime.id, "+metadata.rstrip(', ')+' }')
        data = source.encode()
    if filename == 'config.js' and re.search(r'export const releaseId\b', data.decode()):
        source = data.decode()
        source, count = re.subn(r'export const releaseId\s*=\s*[^\n]+', 'export const releaseId = '+json.dumps(args.release_id), source)
        if count != 1: parser.error('Invalid connector release setting.')
        source, count = re.subn(r'export const capabilities\s*=\s*[^\n]+', 'export const capabilities = { nativeProfileSync: 1, unifiedWorkspace: 1 }', source)
        if count != 1: parser.error('Missing connector capability setting.')
        data = source.encode()
    if filename == 'application.js':
        source = data.decode()
        if not re.search(r'const manual\s*=\s*true\b', source):
            source = replace_once(source, "const manual=button.type==='button' || verification()",
                                  "const manual=true // Unified preview: the user always submits on the employer website.")
        data = source.encode()
    apply['workspace-connection/'+filename] = data
html = apply['popup.html'].decode()
# A release is not accepted just because the old panel has the same navigation.
# Require the approved modern Apply shell before composing the account connector.
modern_panel = ['class="fill-card"', 'id="page-card"', 'id="apply-takeover"',
                'id="open-profile"', 'id="nav-settings"', 'id="apply-home"',
                'id="apply-settings"']
legacy_panel = ['This is a job page · show Fill and Save', 'How Orbit fills',
                'Application profile</a> · <a href="autopilot.html"']
if any(marker not in html for marker in modern_panel) or any(marker in html for marker in legacy_panel):
    parser.error('Obsolete Apply UI: use the approved modern PR #56-or-later Apply build, not the PR #49 Unified Preview input.')
if 'applyTakeover' not in apply['popup.js'].decode() or 'applyTakeover:' not in apply['background.js'].decode():
    parser.error('Modern Apply UI must include the real Start Autopilot handler.')
for anchor in ['id="mode-tracker"','id="mode-autofill"','class="mode-switch"']:
    if anchor not in html: parser.error('Apply panel navigation changed.')
html = replace_once(html,'</head>','<link rel="stylesheet" href="workspace-panel.css"></head>')
apply['popup.html'] = replace_once(html,'</body>','<script type="module" src="workspace-panel.js"></script></body>').encode()
for file in ['js','css']:
    apply['workspace-panel.'+file] = (root/'scripts/apply-preview'/('panel.'+file)).read_bytes()
release = {'releaseId':args.release_id,'extensionVersion':args.extension_version,'schemaVersion':1,
           'webCommit':subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip(),
           'applyVersion':input_version,'applySha256':hashlib.sha256(args.apply.read_bytes()).hexdigest(),
           'connectorSha256':hashlib.sha256(connector_path.read_bytes()).hexdigest(),
           'workspaceOrigin':workspace_origin,'apiOrigin':api_origin,'relayOrigin':relay_origin,
           'capabilities':{'nativeProfileSync':1,'unifiedWorkspace':1}}
apply['orbit-release.json'] = (json.dumps(release,sort_keys=True,indent=2)+'\n').encode()
args.destination.parent.mkdir(parents=True, exist_ok=True)
with ZipFile(args.destination,'x') as z:
    for name,data in sorted(apply.items()):
        if Path(name).is_absolute() or '..' in Path(name).parts: parser.error('Invalid file path')
        entry=ZipInfo(name);entry.compress_type=ZIP_DEFLATED;entry.external_attr=0o100644 << 16
        z.writestr(entry,data)
print(json.dumps({'releaseId':args.release_id,'zip':str(args.destination),'sha256':hashlib.sha256(args.destination.read_bytes()).hexdigest()}))

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
test('installation guide uses configured URLs and never invents completion',async()=>{
 const source=await readFile(new URL('../app/chrome-install-guide.js',import.meta.url),'utf8');
 assert.match(source,/storeUrl\?/);
 assert.match(source,/installed&&online\?'connected'/);
 assert.doesNotMatch(source,/for staging|preview extension|beta/i);
 const connection=await readFile(new URL('../app/browser-connection.js',import.meta.url),'utf8');
 assert.match(connection,/if\(!hasInstallIntent\(\)/);
 assert.match(connection,/guide\?\.installLinks\.forEach/);
});

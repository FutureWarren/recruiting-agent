import assert from 'node:assert/strict';

// Intended for an isolated, signed-in Playwright page with a completed, synthetic
// desktop archive containing a single valid prospect. All operations use the UI.
export async function verifyArchivedContactInNetwork(page,{
  name='Riley Archive',snapshot,installId,campaignId=1,prospectId=1
}={}) {
  const origin=new URL(page.url()).origin;
  if(snapshot!==undefined)assert.match(snapshot,/^[a-f0-9]{64}$/);
  const endpoint=(response,path,method)=>new URL(response.url()).origin===origin &&
    new URL(response.url()).pathname===path && response.request().method()===method;
  const sameOriginWrites=[];
  const observe=request=>{
    if(new URL(request.url()).origin===origin && ['POST','PUT','PATCH','DELETE'].includes(request.method()))
      sameOriginWrites.push(new URL(request.url()).pathname);
  };
  page.on('request',observe);
  let operation, contactId;
  try {
    for(let pass=0;pass<2;pass++){
      const accountMenu=page.locator('.account-menu');
      if(await accountMenu.count() && !await accountMenu.evaluate(node=>node.open)) await accountMenu.locator('summary').click();
      await page.getByRole('link',{name:'Settings',exact:true}).click();
      await page.getByText('Desktop data',{exact:true}).click();
      const summary=snapshot ? page.locator('details[data-snapshot="'+snapshot+'"] > summary')
        : page.locator('details > summary').filter({hasText:/^\d+ records? ·/});
      await summary.first().waitFor();
      assert.equal(await summary.count(),1,'select the specific completed archive when multiple receipts exist');
      await summary.click();
      const responsePromise=page.waitForResponse(response=>endpoint(response,'/api/tracker/sync/orbit','POST'));
      await page.getByRole('button',{name:'Add contacts to My Network',exact:true}).click();
      const response=await responsePromise, body=response.request().postDataJSON();
      assert.equal(response.status(),200,await response.text());
      const sync=await response.json();
      assert.deepEqual(sync.skipped || [],[]);
      assert.deepEqual(sync.invalidRows || [],[]);
      assert.equal(sync.synced,1);assert.ok(!sync.disabled);
      const row=body.rows.find(value=>value.name===name);
      assert.ok(row,'archive is projected into Tracker using the source prospect');
      assert.equal(row.campaignId,campaignId);assert.equal(row.prospectId,prospectId);
      assert.ok(body.installId);if(installId)assert.equal(body.installId,installId);
      assert.doesNotMatch(JSON.stringify(row),/"(?:email_subject|email_body|resume_text|mission_text)"/);
      if(pass)assert.deepEqual(body,operation,'both clicks reuse the same desktop identity and payload');
      operation=body;
      await page.getByText('1 record synced with My Network.',{exact:true}).waitFor();
      // The canonical workspace labels the same network route Contacts.
      const contactsLink=page.getByRole('link',{name:'Contacts',exact:true});
      if(await contactsLink.count()) await contactsLink.click();
      else await page.getByRole('link',{name:'My Network',exact:true}).click();
      await page.getByRole('searchbox').fill(name);
      const results=page.waitForResponse(r=>endpoint(r,'/api/tracker/contacts','GET') && new URL(r.url()).searchParams.get('q')===name);
      await page.getByRole('button',{name:'Search',exact:true}).click();
      const result=await results;
      assert.equal(result.status(),200);
      const matches=(await result.json()).contacts.filter(contact=>contact.name===name);
      assert.equal(matches.length,1);
      await page.getByText(name,{exact:true}).waitFor();
      assert.equal(await page.getByText(name,{exact:true}).count(),1);
      assert.ok(matches[0].id);
      if(pass)assert.equal(matches[0].id,contactId,'repeat activation preserves the Tracker contact ID');
      contactId=matches[0].id;
    }
    assert.deepEqual(sameOriginWrites,['/api/tracker/sync/orbit','/api/tracker/sync/orbit']);
    return {contactId,installId:operation.installId,campaignId,prospectId};
  } finally {page.off('request',observe);}
}

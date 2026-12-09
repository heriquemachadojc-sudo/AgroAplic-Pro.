const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root=path.join(__dirname,'../app/src/main/assets');
const server=http.createServer((req,res)=>{
  const file=new URL(req.url,'http://127.0.0.1').pathname==='/weather.js'?'weather.js':'index.html';
  res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':'text/html');
  res.end(fs.readFileSync(path.join(root,file)));
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--no-sandbox']});
  try{
    const ctx=await browser.newContext({viewport:{width:320,height:687},geolocation:{latitude:-10.27,longitude:-52.57},permissions:['geolocation']});
    const page=await ctx.newPage();
    const err=[];page.on('pageerror',x=>err.push(x.message));page.on('dialog',x=>x.accept());
    const points=[];
    let offline=false;
    await page.route('https://api.open-meteo.com/**',async route=>{
      const q=new URL(route.request().url()).searchParams;
      points.push([Number(q.get('latitude')),Number(q.get('longitude'))]);
      if(offline){await route.abort();return}
      await route.fulfill({json:{current:{time:Math.floor(Date.now()/1000)-600,temperature_2m:31,relative_humidity_2m:61,wind_speed_10m:18,wind_direction_10m:90,weather_code:95}}});
    });
    await page.route('https://geocoding-api.open-meteo.com/**',route=>route.fulfill({json:{results:[
      {name:'Campo Novo do Parecis',admin1:'Mato Grosso',country:'Brasil',country_code:'BR',latitude:-13.68,longitude:-57.89},
      {name:'Campo Novo',admin1:'Rio Grande do Sul',country:'Brasil',country_code:'BR',latitude:-27.68,longitude:-53.79}
    ]}}));
    const local=async()=>JSON.parse(await page.evaluate(()=>localStorage.agropro));
    const fill=async(id,value)=>page.locator('#'+id).fill(String(value));
    const click=async(name)=>page.getByRole('button',{name,exact:true}).click();
    const status=async(value)=>page.locator('#loc').filter({hasText:value}).waitFor();
    await page.goto('http://127.0.0.1:'+server.address().port);
    const nav=await page.locator('nav').evaluate(n=>[n.scrollWidth,n.clientWidth,n.getBoundingClientRect().bottom,innerHeight]);
    assert.equal(nav[0],nav[1]);assert.equal(nav[2],nav[3]);
    await click('▦ Cadastros');
    for(const [name,xy] of [['12','-13.01, -57.99'],['39','-13.27, -57.65']]){
      await fill('cf','Teste');await fill('cp',name);await fill('ca','10.5');await fill('cc',xy);await click('Salvar talhão');
    }
    await fill('cn','Produto de teste');await click('Salvar produto');
    await click('＋ Aplicar');await click('Criar aplicação');
    await fill('farm','Teste');await fill('plot','12');
    await click('📍 Localizar e buscar clima');await status('estimativa Open-Meteo');
    assert.deepEqual(points.at(-1),[-13.01,-57.99]);assert.equal(await page.locator('#sky').inputValue(),'Trovoada');
    assert.equal((await local()).draft.weather.length,0);
    await click('Registrar clima');
    const first=(await local()).draft.weather[0]; assert.equal(first.source,'Open-Meteo · estimativa');assert.equal(first.coordinates.lon,-57.99);assert.ok(first.observedAt&&first.fetchedAt&&first.recordedAt);
    // A new request invalidates the online values and provenance before it can fail.
    await click('📍 Localizar e buscar clima');await status('estimativa Open-Meteo');
    offline=true;await click('📍 Localizar e buscar clima');await status('indisponível');
    assert.equal(await page.locator('#temp').inputValue(),'');
    await fill('temp',22);await fill('hum',73);await fill('wind',5);await click('Registrar clima');
    const manual=(await local()).draft.weather[1];assert.equal(manual.source,'Manual');assert.equal(manual.temp,'22');assert.equal(manual.fetchedAt,undefined);assert.equal(manual.coordinates,undefined);
    offline=false;await fill('plot','39');await click('📍 Localizar e buscar clima');await status('estimativa Open-Meteo');
    assert.deepEqual(points.at(-1),[-13.27,-57.65]);
    await fill('temp',28);await click('Registrar clima');const edited=(await local()).draft.weather[2];
    assert.equal(edited.source,'Manual · estimativa editada');assert.equal(edited.editedFrom.provider,'Open-Meteo');assert.equal(edited.coordinates.lon,-57.65);assert.equal(edited.fetchedAt,undefined);
    // A city lookup shows the candidates; it doesn't silently use phone GPS.
    await fill('weatherPlace','Campo Novo do Parecis, MT');const count=points.length;
    await click('📍 Localizar e buscar clima');await page.getByText('Confirme o município.',{exact:false}).waitFor();
    assert.equal(points.length,count);
    await click('Campo Novo do Parecis · Mato Grosso · Brasil');await status('estimativa Open-Meteo');
    assert.deepEqual(points.at(-1),[-13.68,-57.89]);
    await click('Usar GPS do telefone');await status('estimativa Open-Meteo');assert.deepEqual(points.at(-1),[-10.27,-52.57]);
    await fill('opTime','2025-01-03T08:00');const pastCount=points.length;
    await click('📍 Localizar e buscar clima');await status('clima atual');assert.equal(points.length,pastCount);
    await fill('temp','20');await fill('hum','65');await fill('wind','4');await fill('measuredAt','2025-01-03T07:50');await click('Registrar clima');
    const past=(await local()).draft.weather[3];assert.ok(past.observedAt.startsWith('2025-01-03'));assert.equal(past.source,'Manual');
    await fill('area',10.5);await fill('prod','Produto de teste');await fill('dose',1);await click('＋ Adicionar produto');await click('▶ Iniciar aplicação');
    await fill('opTime','2025-01-03T09:00');
    // Explicit volume and manually entered time from the same form.
    page.removeAllListeners('dialog');page.on('dialog',d=>d.type()==='prompt'?d.accept('300'):d.accept());
    await click('＋ Abastecimento');
    await fill('opTime','2025-01-03T10:30');await fill('actual','10.5');await click('✓ Finalizar e gerar relatório');
    assert.match(await page.locator('main').innerText(),/Tempo ativo: 150 min/);
    assert.deepEqual((await local()).history[0].events.map(x=>x.name),['Início','Abastecimento: 300 L','Término']);
    await click('⌂ Início');await click('＋ Nova aplicação');await fill('operator','Rascunho de teste');
    const seed=await local();
    await click('⚙ Ajustes');
    const saved=page.waitForEvent('download');await click('Exportar backup JSON');const dl=await saved;
    assert.deepEqual(JSON.parse(fs.readFileSync(await dl.path(),'utf8')),seed);
    await page.evaluate(()=>localStorage.removeItem('agropro'));await page.reload();await click('⚙ Ajustes');
    await page.locator('input[type=file]').setInputFiles({name:'teste.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(seed))});
    await page.getByText('Restaurar backup (substitui dados locais)',{exact:true}).waitFor();
    for(let i=0;i<30&&!(await page.evaluate(()=>localStorage.agropro));i++)await new Promise(r=>setTimeout(r,100));
    assert.deepEqual(await local(),seed);assert.deepEqual(err,[]);
    console.log('PASS: navegação 320px, seleção de talhão/cidade/GPS, falha offline, edição, operação retroativa e restauração completa.');
  } finally {await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exit(1)});

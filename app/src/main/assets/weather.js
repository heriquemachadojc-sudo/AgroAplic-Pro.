'use strict';

const wxFields = ['temp','hum','wind','direction','sky','measuredAt'];
const compass = ['N','NE','L','SE','S','SO','O','NO'];
let wx, wxGeneration = 0;

function resetWeatherForm(){
  wx = {values:{}, notice:'', choices:[], model:null, busy:false, pendingPoint:null};
  wxGeneration++;
}
resetWeatherForm();

function sameName(a,b){
  return (a||'').trim().normalize('NFC').toLocaleLowerCase('pt-BR') === (b||'').trim().normalize('NFC').toLocaleLowerCase('pt-BR');
}
function makePoint(lat,lon){
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180 ? {lat,lon} : null;
}
function parsePoint(s) {
  const dot = s.trim().match(/^([+-]?\d+(?:\.\d+)?)\s*[,;\s]\s*([+-]?\d+(?:\.\d+)?)$/);
  const comma = s.trim().match(/^([+-]?\d+,\d+)\s*[;\s]\s*([+-]?\d+,\d+)$/);
  const parts = dot || comma;
  return parts ? makePoint(Number(parts[1].replace(',','.')),Number(parts[2].replace(',','.'))) : null;
}
function pointText(p){return p.lat.toFixed(5)+', '+p.lon.toFixed(5)}
function farmPoint(f){return f ? makePoint(f.lat,f.lon) : null}
function updatePlots(){
  const names = new Set(db.farms.filter(x=>sameName(x.farm,db.draft.farm)).map(x=>x.plot));
  $('plots').replaceChildren(...[...names].map(name=>new Option(name)));
}
function editFarm(i){
  const f=db.farms[i];if(!f)return;
  $('cf').value=f.farm;$('cp').value=f.plot;$('ca').value=f.area;
  $('cc').value=farmPoint(f)?pointText(farmPoint(f)):'';
  $('cc').focus();
}
function addFarm(){
  const farm=$('cf').value.trim(),plot=$('cp').value.trim(),area=+$('ca').value, coords=$('cc').value.trim();
  const point=coords?parsePoint(coords):null;
  if(!farm||!plot||!Number.isFinite(area)||area<=0)return alert('Informe a fazenda, o talhão e uma área positiva.');
  if(coords&&!point)return alert('Coordenadas inválidas. Use o formato latitude, longitude.');
  const i=db.farms.findIndex(f=>sameName(f.farm,farm)&&sameName(f.plot,plot));
  const f={farm,plot,area,...(point||{})};
  if(i>=0)db.farms[i]=f;else db.farms.push(f);
  save();render();
}

function wxStatus(){
  const loc=$('loc');if(!loc)return;
  const d=db.draft;
  const f=d&&db.farms.find(x=>sameName(x.farm,d.farm)&&sameName(x.plot,d.plot)&&farmPoint(x));
  loc.textContent=wx.notice||(f?'Talhão cadastrado: '+f.farm+' / '+f.plot+' ('+pointText(farmPoint(f))+').':'Selecione a localidade ou use as coordenadas do talhão.');
  const matches=$('weatherMatches');
  matches.replaceChildren(...wx.choices.map(({label,point})=>{
    const button=document.createElement('button');
    button.type='button';button.className='secondary';button.textContent=label;
    button.onclick=()=>{const ctx=beginWeather();applyForecast(ctx,point,label,'cidade')};
    return button;
  }));
}
function bindWeather(){
  for(const key of wxFields){
    const el=$(key);
    el.value=wx.values[key]??'';
    el.oninput=()=>{
      wx.values[key]=el.value;
      if(wx.model||wx.busy||wx.choices.length){
        // A human-edited set of values is not an unmodified online estimate.
        const p=wx.model||wx.pendingPoint;
        wxGeneration++;
        wx.model=null;wx.busy=false;wx.choices=[];
        wx.pendingPoint=p?{point:p.point,label:p.label,kind:p.kind,editedFrom:p.observationMs?new Date(p.observationMs).toISOString():p.editedFrom}:null;
        wx.notice='Dados editados: serão registrados como manuais; confirme o horário.';
        wxStatus();
      }
    };
  }
  $('weatherPlace').oninput=e=>{db.draft.weatherPlace=e.target.value;save();invalidateWeatherLocation()};
  wxStatus();
}
function invalidateWeatherLocation(){
  // Never attach one plot's online values to a different location.
  if(wx.model)wx.values={};
  wxGeneration++;wx.model=null;wx.busy=false;wx.choices=[];wx.pendingPoint=null;wx.notice='';
  if($('loc'))bindWeather();
}
function beginWeather(){
  invalidateWeatherLocation();
  wx.busy=true;
  return {id:wxGeneration,draft:db.draft};
}
function activeWeather(ctx){
  return ctx.id===wxGeneration&&db.draft===ctx.draft&&!!$('temp');
}
function finishWeather(ctx,notice){
  if(!activeWeather(ctx))return;
  wx.busy=false;wx.notice=notice;wxStatus();
}
async function getWeatherJSON(url) {
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),10000);
  try{
    const response=await fetch(url,{signal:controller.signal,credentials:'omit'});
    if(!response.ok)throw Error('http '+response.status);
    return await response.json();
  } finally {clearTimeout(timeout)}
}
function shownTime(ms){return new Date(ms).toLocaleString('pt-BR')}
function wxOperationTime(){
  const value=$('opTime')?.value||'';
  return value?new Date(value).getTime():null;
}
function isOutsideOperation(ms){
  const op=wxOperationTime();
  if(Number.isFinite(op))return Math.abs(ms-op)>60*60*1000;
  const last=db.draft.events[db.draft.events.length-1];
  return Number.isFinite(last?.ms)&&Math.abs(ms-last.ms)>12*60*60*1000;
}
function weatherCode(code){
  if(code===0)return 'Limpo';
  if([1,2].includes(code))return 'Parcialmente nublado';
  if(code===3)return 'Nublado';
  if([45,48].includes(code))return 'Nevoeiro';
  if([51,53,55,56,57].includes(code))return 'Garoa';
  if([61,63,65,66,67].includes(code))return 'Chuva';
  if([71,73,75,77,85,86].includes(code))return 'Neve';
  if([80,81,82].includes(code))return 'Pancadas';
  if([95,96,99].includes(code))return 'Trovoada';
  return 'Não informado';
}
async function applyForecast(ctx,p,label,kind){
  if(!activeWeather(ctx))return;
  if(isOutsideOperation(Date.now()))return finishWeather(ctx,'A consulta é do clima atual, não do horário da operação. Registre o clima passado manualmente.');
  wx.notice='Buscando clima em '+label+'…';wxStatus();
  try{
    const q=new URLSearchParams({latitude:p.lat,longitude:p.lon,current:'temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,weather_code',timeformat:'unixtime',wind_speed_unit:'kmh',temperature_unit:'celsius'});
    const payload=await getWeatherJSON('https://api.open-meteo.com/v1/forecast?'+q);
    if(!activeWeather(ctx))return;
    const c=payload.current;
    if(!c||![c.time,c.temperature_2m,c.relative_humidity_2m,c.wind_speed_10m,c.wind_direction_10m,c.weather_code].every(Number.isFinite)
      ||c.relative_humidity_2m<0||c.relative_humidity_2m>100||c.wind_speed_10m<0||c.wind_direction_10m<0||c.wind_direction_10m>360)throw Error('resposta inválida');
    const observationMs=c.time*1000;
    if(Math.abs(Date.now()-observationMs)>60*60*1000||isOutsideOperation(observationMs))
      return finishWeather(ctx,'O horário informado pelo serviço não corresponde ao da operação. Preencha o clima manualmente.');
    wx.values={temp:c.temperature_2m,hum:c.relative_humidity_2m,wind:c.wind_speed_10m,direction:compass[Math.round(c.wind_direction_10m/45)%8],sky:weatherCode(c.weather_code),measuredAt:''};
    wx.model={point:p,label,kind,observationMs,fetchedMs:Date.now()};
    finishWeather(ctx,label+' — '+shownTime(observationMs)+' · estimativa Open-Meteo. Confira e toque em Registrar clima.');
    bindWeather();
  }catch{finishWeather(ctx,'Clima online indisponível. Tente de novo ou registre os valores manualmente.')}
}
async function locateWeather(){
  const ctx=beginWeather(), d=ctx.draft, place=(d.weatherPlace||'').trim();
  if(isOutsideOperation(Date.now()))return finishWeather(ctx,'A consulta é do clima atual, não do horário da operação. Registre o clima passado manualmente.');
  if(place){
    const coordinates=parsePoint(place);
    if(coordinates)return applyForecast(ctx,coordinates,pointText(coordinates),'coordenadas');
    if(/^[+\-\d.,;\s]+$/.test(place))return finishWeather(ctx,'Coordenadas inválidas. Use o formato latitude, longitude.');
    if(place.length<3)return finishWeather(ctx,'Digite pelo menos três letras do nome da cidade.');
    const [city, region=''] = place.split(',').map(s=>s.trim());
    wx.notice='Procurando '+city+'…';wxStatus();
    try{
      const q=new URLSearchParams({name:city,count:'10',language:'pt',format:'json'});
      const result=await getWeatherJSON('https://geocoding-api.open-meteo.com/v1/search?'+q);
      if(!activeWeather(ctx))return;
      const normalized=s=>(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
      const raw=Array.isArray(result.results)?result.results:[];
      // Region is a ranking hint only; require confirmation even for one city match.
      const brUF={ac:'acre',al:'alagoas',ap:'amapa',am:'amazonas',ba:'bahia',ce:'ceara',df:'distrito federal',es:'espirito santo',go:'goias',ma:'maranhao',mt:'mato grosso',ms:'mato grosso do sul',mg:'minas gerais',pa:'para',pb:'paraiba',pr:'parana',pe:'pernambuco',pi:'piaui',rj:'rio de janeiro',rn:'rio grande do norte',rs:'rio grande do sul',ro:'rondonia',rr:'roraima',sc:'santa catarina',sp:'sao paulo',se:'sergipe',to:'tocantins'};
      const hint=brUF[normalized(region)]||normalized(region);
      const score=x=>(hint&&(normalized(x.admin1)===hint||normalized(x.country)===hint||normalized(x.country_code)===hint)?2:0)+(x.country_code==='BR'?1:0);
      wx.choices=raw.filter(x=>x&&x.name&&makePoint(x.latitude,x.longitude)).sort((a,b)=>score(b)-score(a)).map(x=>({label:[x.name,x.admin1,x.country].filter(Boolean).join(' · '),point:makePoint(x.latitude,x.longitude)}));
      finishWeather(ctx,wx.choices.length?'Confirme o município. Para mais precisão, use as coordenadas do talhão.':'Localidade não encontrada. Tente outro nome ou use coordenadas.');
    }catch{finishWeather(ctx,'Não consegui localizar a cidade agora. Tente novamente ou registre manualmente.')}
    return;
  }
  const f=db.farms.find(x=>sameName(x.farm,d.farm)&&sameName(x.plot,d.plot)&&farmPoint(x));
  if(f)return applyForecast(ctx,farmPoint(f),f.farm+' / '+f.plot,'talhão');
  finishWeather(ctx,'Informe uma cidade ou coordenadas, ou cadastre as coordenadas do talhão. Para usar sua posição atual, toque em Usar GPS do telefone.');
}
function gpsWeather(){
  const ctx=beginWeather();
  if(isOutsideOperation(Date.now()))return finishWeather(ctx,'O GPS busca clima atual. Registre o clima passado manualmente.');
  if(!navigator.geolocation)return finishWeather(ctx,'GPS indisponível. Digite a localidade ou as coordenadas.');
  wx.notice='Obtendo a localização do telefone…';wxStatus();
  navigator.geolocation.getCurrentPosition(pos=>{
    if(!activeWeather(ctx))return;
    const point=makePoint(pos.coords.latitude,pos.coords.longitude);
    if(!point)return finishWeather(ctx,'O GPS não retornou uma posição válida.');
    if(!confirm('Buscar clima na localização atual do telefone ('+pointText(point)+')? Esse ponto pode ser diferente do talhão.'))
      return finishWeather(ctx,'Busca pelo GPS cancelada.');
    applyForecast(ctx,point,'GPS do telefone','GPS');
  },()=>finishWeather(ctx,'GPS indisponível ou sem permissão. Digite a localidade ou as coordenadas.'),{timeout:12000,maximumAge:30000,enableHighAccuracy:true});
}
function weather(){
  if(wx.busy)return alert('Aguarde a busca ou edite um campo para registrar manualmente.');
  const w={};
  for(const key of wxFields.slice(0,-1))w[key]=$(key).value;
  if(['temp','hum','wind'].some(k=>w[k]===''||!Number.isFinite(Number(w[k])))||+w.hum<0||+w.hum>100||+w.wind<0)
    return alert('Informe temperatura, umidade de 0 a 100% e vento com valor igual ou superior a zero.');
  const model=wx.model;
  const manualAt=$('measuredAt').value;
  if(model&&(isOutsideOperation(model.observationMs)||Math.abs(Date.now()-model.observationMs)>60*60*1000)){
    invalidateWeatherLocation();
    return alert('O clima online não é do horário da operação. Faça outra busca para o clima atual ou preencha manualmente.');
  }
  if(!model&&!manualAt&&isOutsideOperation(Date.now()))return alert('Informe a data e o horário da medição passada.');
  const observed=model?model.observationMs:manualAt?new Date(manualAt).getTime():Date.now();
  if(!Number.isFinite(observed)||observed>Date.now()+60000)return alert('Informe um horário de medição válido, sem data futura.');
  const point=model||wx.pendingPoint;
  const d=db.draft;
  d.weather.push({...w,time:shownTime(observed),source:model?'Open-Meteo · estimativa':point?.editedFrom?'Manual · estimativa editada':'Manual',observedAt:new Date(observed).toISOString(),
    recordedAt:new Date().toISOString(),...(model?{fetchedAt:new Date(model.fetchedMs).toISOString()}:{}),...(point?.editedFrom?{editedFrom:{provider:'Open-Meteo',observedAt:point.editedFrom}}:{}),
    ...(point?{coordinates:point.point,place:point.label,placeKind:point.kind}:{place:[d.farm,d.plot].filter(Boolean).join(' / ')})});
  delete d.climateSource;save();resetWeatherForm();render();
}
function weatherLine(w){
  const source=w.observedAt?w.source||'Manual':typeof w.source==='string'&&w.source.startsWith('Open-Meteo')?'Registro antigo · origem online não verificável':w.source||'Registro antigo · origem não informada';
  const point=w.coordinates&&makePoint(w.coordinates.lat,w.coordinates.lon);
  const where=[w.place,point?pointText(point):null].filter(Boolean).join(' · ');
  return `<p>${esc(w.time)} — ${esc(w.temp)} °C / ${esc(w.hum)}% / ${esc(w.wind)} km/h${w.direction?' '+esc(w.direction):''}${w.sky?' / '+esc(w.sky):''} <br><small>${esc(source)}${where?' • '+esc(where):''}</small></p>`;
}

import { getAuth } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { renderRailwayMap, trainInfo } from './railwayMap.js';
const auth=getAuth();
const API_URL='https://script.google.com/macros/s/AKfycbxpO-JNiCblMe7N16cPYhnOG_cWm1hS4_hYcMFKQiLtakfGxfPXP_OJ2oTJRoX4yw31qQ/exec';
let role='Employee', busy=false, refreshing=false, valid=false, start='',end='',servers={},signals={},blocks={};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(action,data={}){
    const user=auth.currentUser,sessionID=sessionStorage.getItem('railwaySession');
    if(!user||!sessionID)throw new Error('Session saknas. Logga in igen.');
    const response=await fetch(API_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({...data,action,idToken:await user.getIdToken(),sessionID}),signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw new Error('HTTP-fel: '+response.status);
    const result=await response.json();if(result.success!==true)throw new Error(result.message||'Anropet misslyckades: '+action);return result;
}
const nav=document.createElement('button');nav.type='button';nav.className='nav-item';nav.setAttribute('onclick',"showPage('stallverk')");nav.innerHTML='<i data-lucide="waypoints"></i><span>Ställverk</span>';document.querySelector('.sidebar-navigation').append(nav);
const page=document.createElement('div');page.id='stallverk';page.className='page';page.innerHTML=`
<div class="breadcrumb">Personalportalen / Ställverk</div><div class="welcome-section"><h1>Ställverk</h1><p>Övervakning och trafikledning av järnvägsnätet.</p></div>
<div class="railway-panel"><div class="railway-header"><div><h2>TRAFIKLEDNING</h2><span id="railwayRole">Behörighet: —</span></div><span id="railwayConnection">Ej ansluten</span></div>
<div class="railway-toolbar"><label class="railway-field">Server<select id="railwayServer"></select></label><label class="railway-field">Trafikledningsområde<select id="railwaySection"></select></label><button id="railwayRefresh">Uppdatera</button></div>
<div class="railway-workspace"><div id="railwayMap" class="railway-map"></div><div class="railway-legend"><span>Grå: fritt / okänt (mörkgrå)</span><span>Grön: reserverat</span><span>Röd: belagt</span></div><h3>Signaler</h3><div id="railwaySignals" class="railway-signals"></div><h3>Spårblock</h3><div id="railwayBlocks" class="railway-blocks"></div></div>
<div class="railway-controls"><label class="railway-field">Startsignal<input id="railwayStart" readonly></label><label class="railway-field">Slutsignal<input id="railwayEnd" readonly></label><button id="railwaySetRoute" disabled>Lägg tågväg</button><button id="railwayClearSelection">Rensa val</button></div>
<div class="railway-controls"><label class="railway-field">Aktiv tågväg<select id="railwayRouteID"></select></label><button id="railwayCancelRoute" disabled>Annullera tågväg</button></div><div id="railwayMessage" role="status">Välj en server för att börja.</div></div>`;
document.querySelector('.main-content').append(page);window.lucide?.createIcons();
const get=id=>document.getElementById('railway'+id), server=get('Server'),section=get('Section'),route=get('RouteID');
const canDispatch=()=>['Admin','Dispatcher'].includes(role);
function message(text,error=false){get('Message').textContent=text;get('Message').style.color=error?'#ff7777':'#c5cbd3';}
function controls(){const locked=busy;server.disabled=section.disabled=locked;get('Refresh').disabled=locked;get('SetRoute').disabled=locked||!valid||!canDispatch()||!start||!end||start===end;get('CancelRoute').disabled=locked||!valid||!canDispatch()||!route.value;}
function options(select,values){const old=select.value;if(JSON.stringify(Array.from(select.options,o=>o.value))===JSON.stringify(values))return;select.replaceChildren();for(const v of values){const o=document.createElement('option');o.value=v;o.textContent=v||'Välj tågväg';select.append(o);}if(values.includes(old))select.value=old;}
function selection(){get('Start').value=start;get('End').value=end;get('Signals').querySelectorAll('button').forEach(b=>b.classList.toggle('selected',[start,end].includes(b.dataset.id)));renderRailwayMap(get('Map'),section.value,signals,blocks,start,end,selectSignal,valid,canDispatch()&&!busy);controls();}
function selectSignal(id){if(!valid||busy||!canDispatch()||!Object.hasOwn(signals,id))return;if(!start||end){start=id;end='';}else if(start!==id)end=id;selection();}
function clearSelection(){start=end='';selection();}
function connection(){get('Connection').textContent=valid?'● Ansluten':'● Ej ansluten';get('Connection').style.color=valid?'#65d88b':'#ff7777';}
function render(){
    const sc=get('Signals'),bc=get('Blocks');sc.replaceChildren();bc.replaceChildren();
    if(!valid){sc.textContent=bc.textContent='Ingen aktuell data';options(route,['']);connection();selection();return;}
    for(const [id,s] of Object.entries(signals)){const b=document.createElement('button');b.type='button';b.className='railway-signal';b.dataset.id=id;b.disabled=!canDispatch()||busy;const lamp=document.createElement('span');lamp.className='railway-lamp '+(s.Aspect==='Stop'?'stop':s.Aspect?.startsWith('Kor')?'proceed':'');const name=document.createElement('strong');name.textContent=id;const aspect=document.createElement('small');aspect.textContent=s.Aspect||'Okänd';b.append(lamp,name,aspect);b.onclick=()=>selectSignal(id);sc.append(b);}
    for(const [id,b] of Object.entries(blocks)){const d=document.createElement('div');d.className='railway-block '+(b.Occupied?'occupied':b.RouteID?'reserved':'free');const n=document.createElement('strong');n.textContent=id;const s=document.createElement('small');s.textContent=b.Occupied?'Belagt':b.RouteID?'Reserverat':'Fritt';d.append(n,s);for(const t of trainInfo(b)){const p=document.createElement('div');p.className='railway-train';p.textContent='Tåg '+(t.TrainNumber||'Okänt')+(t.Destination?' → '+t.Destination:'');d.append(p);}bc.append(d);}
    if(!sc.children.length)sc.textContent='Inga signaler';if(!bc.children.length)bc.textContent='Inga block';
    options(route,['',...new Set([...Object.values(signals),...Object.values(blocks)].map(x=>x.RouteID).filter(Boolean))]);if((start&&!Object.hasOwn(signals,start))||(end&&!Object.hasOwn(signals,end)))start=end='';connection();selection();
}
function invalidate(){valid=false;signals={};blocks={};render();}
function sections(){options(section,servers[server.value]?.Sections||[]);}
let generation=0, pendingRefresh=false;
function signature(){return JSON.stringify([valid,server.value,section.value,role,signals,blocks],(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);}
async function loadData(epoch=generation){
    const serverID=server.value,area=section.value;
    if(!serverID||!area){invalidate();message('Inga aktiva servrar eller områden.');return;}
    const r=await api('GetRailwayData',{serverID,section:area});
    if(epoch!==generation)return;
    signals=Object.fromEntries(Object.entries(r.data?.Signals||{}).map(([id,s])=>[s.SignalID||id,s]));blocks=r.data?.Blocks||{};valid=true;
}
async function refresh(full=false){
    if(busy)return;
    if(refreshing){pendingRefresh=pendingRefresh||full;return;}
    refreshing=true;const epoch=generation,before=signature();
    try{
        if(full||!server.value){
            const permission=await api('GetPermissions');
            const result=await api('GetServers');
            if(epoch!==generation)return;
            const old=server.value,oldSection=section.value;
            role=permission.role;get('Role').textContent='Behörighet: '+role;
            servers=result.servers||{};options(server,Object.keys(servers));sections();
            if(old!==server.value||oldSection!==section.value){start=end='';invalidate();}
        }
        await loadData(epoch);
        if(epoch===generation&&valid)message('Senast uppdaterad: '+new Date().toLocaleTimeString('sv-SE'));
    }catch(e){if(epoch===generation){invalidate();message(e.message,true);}}
    finally{
        refreshing=false;
        if(epoch===generation&&before!==signature())render();else controls();
        if(pendingRefresh&&!busy){pendingRefresh=false;refresh(true);}
    }
}
async function command(action,data){if(busy||!valid||!canDispatch())return;generation++;busy=true;render();const serverID=server.value;try{message('Skickar kommando till Roblox...');const r=await api(action,{serverID,...data});message('Väntar på Roblox: '+r.commandID);let done=false;for(let i=0;i<10;i++){await sleep(2000);const {command:c}=await api('GetCommandStatus',{serverID,commandID:r.commandID});if(c.Status==='Rejected')throw new Error(c.Result||'Kommandot avvisades.');if(c.Status==='Completed'){done=true;message(action==='SetRoute'?'Tågväg lagd: '+c.Result:'Tågvägen har annullerats.');break;}}if(!done)throw new Error('Inget slutligt svar. Kontrollera kommandot '+r.commandID+' innan nytt försök.');start=end='';await loadData();}catch(e){invalidate();message(e.message,true);}finally{busy=false;render();}}
nav.addEventListener('click',()=>refresh(true));server.onchange=()=>{generation++;start=end='';sections();invalidate();refresh(true);};section.onchange=()=>{generation++;start=end='';invalidate();refresh(true);};route.onchange=controls;get('Refresh').onclick=()=>refresh(true);get('ClearSelection').onclick=clearSelection;get('SetRoute').onclick=()=>{if(start&&end&&start!==end)command('SetRoute',{startSignal:start,endSignal:end});};get('CancelRoute').onclick=()=>{if(route.value)command('CancelRoute',{routeID:route.value});};
let count=0;async function poll(){try{if(page.classList.contains('active')&&!document.hidden&&auth.currentUser&&!busy&&!refreshing)await refresh(++count%6===0);}finally{setTimeout(poll,5000);}}setTimeout(poll,5000);render();

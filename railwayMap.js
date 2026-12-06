import { railwayLayouts } from './railwayLayout.js';
const NS='http://www.w3.org/2000/svg';
function el(type, attrs={}, text) {
    const e=document.createElementNS(NS,type);
    for(const [k,v] of Object.entries(attrs)) e.setAttribute(k,v);
    if(text!==undefined) e.textContent=text;
    return e;
}
function label(x,y,text,size=14) {
    return el('text',{x,y,fill:'#dce1e8','font-size':size,'text-anchor':'middle'},text);
}
export function trainInfo(block) {
    try { const t=typeof block.TrainInformation==='string'?JSON.parse(block.TrainInformation):block.TrainInformation; return Array.isArray(t)?t:[]; } catch { return []; }
}
export function renderRailwayMap(container, section, signals, blocks, start, end, onClick, valid, enabled) {
    container.replaceChildren();
    const layout=Object.hasOwn(railwayLayouts,section)?railwayLayouts[section]:null;
    if(!layout) {container.textContent='Ingen spårplan konfigurerad. Använd listorna nedan.';return;}
    const svg=el('svg',{viewBox:`0 0 ${layout.width} ${layout.height}`,class:'railway-map-svg'});
    const defs=el('defs'); const pattern=el('pattern',{id:'railwayGrid',width:25,height:25,patternUnits:'userSpaceOnUse'});
    pattern.append(el('path',{d:'M25 0 H0 V25',fill:'none',stroke:'#252d37'}));defs.append(pattern);svg.append(defs,el('rect',{width:layout.width,height:layout.height,fill:'url(#railwayGrid)'}));
    for(const b of layout.blocks){
        const d=valid?blocks[b.id]:null;
        const color=!d?'#444b55':d.Occupied===true?'#ed5555':d.RouteID?'#65d88b':'#8a949f';
        svg.append(el('polyline',{points:b.points.map(p=>p.join(',')).join(' '),fill:'none',stroke:color,'stroke-width':7,'stroke-linejoin':'round'}));
        const a=b.points[0],z=b.points.at(-1),x=(a[0]+z[0])/2,y=(a[1]+z[1])/2;
        svg.append(label(x,y+28,b.id+(d?'':' · okänd'),12));
        if(d?.Occupied) trainInfo(d).forEach((t,i)=>{
            const ty=y+65+i*38;
            svg.append(el('rect',{x:x-65,y:ty-18,width:130,height:24,rx:3,fill:'#50282d',stroke:'#ed5555'}),label(x,ty,t.TrainNumber||'Okänt'),label(x,ty+18,t.Destination||'',11));
        });
    }
    for(const s of layout.signals){
        const d=valid?signals[s.id]:null, selected=s.id===start||s.id===end, dir=s.direction==='left'?-1:1;
        const color=d?.Aspect==='Stop'?'#ed5555':d?.Aspect?.startsWith('Kor')?'#65d88b':'#555b64';
        const g=el('g',{transform:`translate(${s.x} ${s.y})`,class:'railway-map-signal'});
        g.append(el('line',{x1:0,y1:0,x2:0,y2:-25,stroke:'#89939f','stroke-width':2}),el('rect',{x:-14,y:-65,width:28,height:40,rx:4,fill:'#303944',stroke:selected?'#69aaff':'#66717e','stroke-width':selected?3:1.5}),el('circle',{cx:0,cy:-45,r:8,fill:color}),el('polygon',{points:`${dir*20},-50 ${dir*30},-45 ${dir*20},-40`,fill:'#aeb6c1'}),label(0,-78,s.id),el('title',{},d?.Aspect||'Okänd signalbild'));
        if(d&&enabled){g.setAttribute('tabindex','0');g.setAttribute('role','button');g.setAttribute('aria-label',s.id);g.addEventListener('click',()=>onClick(s.id));g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onClick(s.id);}});}else{g.style.cursor='default';if(!d)g.style.opacity='.5';}
        svg.append(g);
    }
    container.append(svg);
    const note=document.createElement('div');note.className='railway-note';note.textContent=valid?'Manuellt konfigurerad spårplan. Grå okända objekt saknar data.':'Ingen aktuell data – spårplanen är inte aktiv.';container.append(note);
}

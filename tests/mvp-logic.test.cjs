const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('script.js','utf8');
const boundary=source.indexOf("$('searchInput').addEventListener");
assert(boundary>0,'Expected application event section');
const definitions=source.slice(0,boundary);
const original=JSON.parse(fs.readFileSync('data.json','utf8'));

// Small DOM replacement for function tests, not a substitute for browser checks.
function node(){
 const values=new Set();
 return {innerHTML:'',textContent:'',value:'',disabled:false,style:{},dataset:{},children:[],
  classList:{add(...a){a.forEach(x=>values.add(x));},remove(...a){a.forEach(x=>values.delete(x));},contains(x){return values.has(x);},toggle(x,on){const v=on===undefined?!values.has(x):on;v?values.add(x):values.delete(x);return v;}},
  setAttribute(k,v){this[k]=v;},addEventListener(){},append(...a){this.children.push(...a);},appendChild(a){this.children.push(a);},
  querySelector(){return node();},focus(){},scrollIntoView(){},remove(){},click(){}};
}
function setup({data=structuredClone(original),stored='[]',storageFails=false}={}){
 const elements=new Map();const storage=new Map([['pitanie-favorites',stored]]);const body=node();
 const document={body,head:node(),getElementById(id){if(!elements.has(id))elements.set(id,node());return elements.get(id);},querySelectorAll(){return [];},createElement(){return node();}};
 const localStorage={getItem(k){if(storageFails)throw Error('Storage disabled');return storage.get(k)||null;},setItem(k,v){if(storageFails)throw Error('Storage disabled');storage.set(k,v);}};
 const c=vm.createContext({window:{PITANIE_DATA:data,MAPS_CONFIG:{apiKey:''}},document,localStorage,console,Intl,Date,Map,Promise,setTimeout:()=>0,clearTimeout(){},URL,Blob});
 vm.runInContext(definitions,c,{filename:'script.js'});
 return {run:s=>vm.runInContext(s,c),get:id=>document.getElementById(id),storage,body,c};
}
const plain=v=>JSON.parse(JSON.stringify(v));

test('L01: search by name/address ignores letter case and handles empty results',()=>{
 const x=setup();x.run("searchQuery='coFIX';render()");assert.deepEqual(plain(x.run('filteredPlaces.map(p=>p.name)')),['Cofix']);
 x.run("searchQuery='Рязанский';render()");assert.equal(x.run('filteredPlaces.length'),7);
 x.run("searchQuery='нет-такого-места-123';render()");assert.equal(x.run('filteredPlaces.length'),0);assert.match(x.get('placesList').innerHTML,/Нет подходящих/);
 x.run('resetAll()');assert.equal(x.run('filteredPlaces.length'),12);
});
test('L02: search and favourites filter work together',()=>{
 const x=setup({stored:'[1,2]'});x.run("searchQuery='Roll';applyFilter('favorites')");assert.deepEqual(plain(x.run('filteredPlaces.map(p=>p.id)')),[2]);
 x.run("searchQuery='Cofix';applyFilter('verified')");assert.deepEqual(plain(x.run('filteredPlaces.map(p=>p.id)')),[1]);
});
test('L03: budget filter accepts verified food up to 500, not drinks or average bill',()=>{
 const data=structuredClone(original);const price=(kind,amount)=>({status:'confirmed',kind,amount,source:'https://example.test/branch-menu',checked_at:'2026-12-06'});
 data.places.forEach(p=>p.price={status:'unknown',amount:null});data.places[0].price={...price('item',100),food_type:'drink'};data.places[1].price=price('meal',500);data.places[2].price=price('average',100);data.places[3].price=price('meal',501);
 const x=setup({data});x.run("applyFilter('cheap')");assert.deepEqual(plain(x.run('filteredPlaces.map(p=>p.id)')),[2]);
 const y=setup();y.run("applyFilter('cheap')");assert.deepEqual(plain(y.run('filteredPlaces.map(p=>p.id)')),[3]);y.run("searchQuery='Cofix';render()");assert.equal(y.run('filteredPlaces.length'),0);assert.match(y.get('placesList').innerHTML,/Нет подтверждённых блюд/);
});
test('L04: discount filter excludes unknown, absent and expired offers',()=>{
 const data=structuredClone(original);data.places[0].student_discount={status:'confirmed',details:'Учебный пример, не реальная акция',source:'https://example.test/discount',checked_at:'2026-12-06',valid_until:'2099-12-31',student_card_required:true};
 data.places[1].student_discount={...data.places[0].student_discount,valid_until:'2000-01-01'};
 data.places[2].student_discount={status:'unavailable',source:'https://example.test/answer',checked_at:'2026-12-06'};
 const x=setup({data});x.run("applyFilter('student')");assert.deepEqual(plain(x.run('filteredPlaces.map(p=>p.id)')),[1]);
 const y=setup();y.run("applyFilter('student')");assert.equal(y.run('filteredPlaces.length'),0);assert.match(y.get('placesList').innerHTML,/Подтверждённых студенческих скидок пока нет/);assert.match(y.run('discountLabel(allPlaces[0])'),/уточняйте/);
});
test('L05: hours use Moscow time and preserve unknown schedules',()=>{
 const x=setup();assert.equal(x.run("isOpenNow(allPlaces.find(p=>p.id===1),new Date('2026-12-07T06:00:00Z'))"),true);
 assert.equal(x.run("isOpenNow(allPlaces.find(p=>p.id===1),new Date('2026-12-07T17:00:00Z'))"),false);
 assert.equal(x.run("isOpenNow(allPlaces.find(p=>p.id===1),new Date('2026-12-06T09:00:00Z'))"),null);
 assert.equal(x.run("isOpenNow({schedule:null})"),null);
 assert.equal(x.run("isOpenNow({schedule:{days:{1:[['22:00','02:00']],2:[]}}},new Date('2026-12-07T22:00:00Z'))"),true);
});
test('L06: favourites survive reload and bad or unavailable storage',()=>{
 const x=setup();x.run('toggleFavorite({stopPropagation(){}},2)');assert.deepEqual(JSON.parse(x.storage.get('pitanie-favorites')),[2]);
 const reloaded=setup({stored:x.storage.get('pitanie-favorites')});assert.deepEqual(plain(reloaded.run('favorites')),[2]);
 reloaded.run('toggleFavorite({stopPropagation(){}},2)');assert.deepEqual(plain(reloaded.run('favorites')),[]);
 assert.deepEqual(plain(setup({stored:'{broken'}).run('favorites')),[]);
 assert.deepEqual(plain(setup({stored:'[999,2]'}).run('favorites')),[2]);
 const blocked=setup({storageFails:true});blocked.run('toggleFavorite({stopPropagation(){}},2)');assert.deepEqual(plain(blocked.run('favorites')),[2]);
});
test('L07: comparison requires two items and limits selection to three',()=>{
 const x=setup();x.run('toggleCompare({stopPropagation(){}},1)');assert.equal(x.get('compareGoBtn').disabled,true);
 x.run('toggleCompare({stopPropagation(){}},2)');assert.equal(x.get('compareGoBtn').disabled,false);
 x.run('toggleCompare({stopPropagation(){}},3);toggleCompare({stopPropagation(){}},4)');assert.deepEqual(plain(x.run('compareList')),[1,2,3]);
 x.run('showCompare()');assert.match(x.get('modalContent').innerHTML,/Cofix/);assert.match(x.get('modalContent').innerHTML,/Roll X/);assert.match(x.get('modalContent').innerHTML,/Rostic/);
 x.run('clearCompare()');assert.equal(x.run('compareList.length'),0);
});
test('L08: sorting uses names and puts unknown prices after verified prices',()=>{
 const x=setup();x.run('render()');const names=plain(x.run('filteredPlaces.map(p=>p.name)'));assert.deepEqual(names,[...names].sort((a,b)=>a.localeCompare(b,'ru')));
 x.run("allPlaces.forEach(p=>p.price={status:'unknown',amount:null});allPlaces[0].price={status:'confirmed',amount:200,source:'https://example.test',checked_at:'2026-12-20'};allPlaces[1].price={status:'confirmed',amount:100,source:'https://example.test',checked_at:'2026-12-20'};currentSort='price';render()");assert.deepEqual(plain(x.run('filteredPlaces.slice(0,2).map(p=>p.id)')),[2,1]);
});
test('L09: route contains selected address and pedestrian mode',()=>{
 const x=setup();const url=new URL(x.run('routeUrl(allPlaces.find(p=>p.id===5))'));assert.equal(url.hostname,'yandex.ru');assert.equal(url.searchParams.get('rtt'),'pd');assert.match(url.searchParams.get('rtext'),/Рязанский проспект, 44/);
 assert.match(x.run("routeUrl({name:'Пример',address:'Адрес неизвестен',verification:{status:'pending'}})"),/text=/);
});
test('L10: map markers follow filtered places and open the correct card',async()=>{
 const x=setup();x.c.ymaps={Placemark:class{constructor(coords,properties){this.coords=coords;this.properties=properties;this.handlers={};this.events={add:(name,fn)=>this.handlers[name]=fn};}}};
 x.c.markerGroup={items:[],removeAll(){this.items=[];},add(m){this.items.push(m);},getBounds(){return null;}};
 x.run('myMap={};placeMarkers=markerGroup;render()');await x.run('updateMapMarkers()');assert.equal(x.c.markerGroup.items.length,12);
 x.run("searchQuery='Чилл';render()");await x.run('updateMapMarkers()');assert.equal(x.c.markerGroup.items.length,1);const marker=x.c.markerGroup.items[0];assert.match(marker.properties.hintContent,/Чилл/);marker.handlers.click();assert.match(x.get('modalContent').innerHTML,/Рязанский проспект, 44/);
 const campus=original.places.filter(p=>p.id===1||p.id===11);assert.deepEqual(campus[0].coords,campus[1].coords);
});
test('L11: missing map key shows an error while catalogue still works',async()=>{
 const x=setup();x.run('render()');await x.run('initMap()');assert.equal(x.run('filteredPlaces.length'),12);assert.match(x.get('map').children[0].textContent,/Каталог доступен/);
 const buttons=x.get('map').children[0].children;assert(buttons.some(b=>b.textContent==='Повторить загрузку карты'));
 x.run("searchQuery='Roll';render()");assert.deepEqual(plain(x.run('filteredPlaces.map(p=>p.id)')),[2]);
});
test('L12: labels separate average bill/minimum price and CSV escapes formulas',()=>{
 const x=setup();assert.match(x.run("priceLabel({price:{status:'confirmed',kind:'average',amount:500,source:'https://example.test',checked_at:'2026-12-06'}})"),/^Средний чек/);
 assert.match(x.run("priceLabel({price:{status:'confirmed',kind:'minimum',amount:100,source:'https://example.test',checked_at:'2026-12-06'}})"),/^От/);
 assert.equal(x.run("priceLabel({price:{status:'confirmed',kind:'meal',amount:100,source:null,checked_at:null}})"),'Цены уточняются');assert.equal(x.run("priceLabel({price:{status:'confirmed',kind:'item',amount:100,source:'https://example.test',checked_at:'2000-01-01',valid_until:'2000-01-02'}})"),'Цены уточняются');
 assert.match(x.run("priceLabel(allPlaces.find(p=>p.id===3))"),/^ЛанчБаскет 5 за 250: 250/);assert.equal(x.run("priceLabel(allPlaces.find(p=>p.id===6))"),'Цены уточняются');assert.match(x.run("priceLabel({price:{status:'confirmed',kind:'item',amount:405,scope:'delivery',source:'https://example.test',checked_at:'2026-12-20'}})"),/^В доставке: 405/);
 assert.equal(x.run("esc('<script>')"),'&lt;script&gt;');assert.equal(x.run("sourceLink('javascript:alert(1)','Источник')"),'');assert.equal(x.run("csv('=2+2')"),'"\'=2+2"');
});

test('L13: demo offers cannot enter the confirmed student discount filter',()=>{const x=setup();x.run("renderStudentPanels();applyFilter('student')");assert.equal(x.run('filteredPlaces.length'),0);assert.match(x.get('offerCards').innerHTML,/Пример · не действует/);x.run("showDemoOffer('demo-coffee')");assert.match(x.get('modalContent').innerHTML,/Скидка не действует/);});
test('L14: real offers exclude expired and future promotions',()=>{const x=setup();assert.equal(x.run("offerValid({status:'confirmed',source:'https://example.test',checked_at:'2026-12-20',valid_until:'2000-01-01'})"),false);assert.equal(x.run("offerValid({status:'confirmed',source:'https://example.test',checked_at:'2026-12-20',valid_from:'2099-01-01',valid_until:'2099-02-01'})"),false);x.run("setOfferMode('real')");assert.match(x.get('offerCards').innerHTML,/Для всех гостей/);assert.doesNotMatch(x.get('offerCards').innerHTML,/Пример · не действует/);});
test('L15: delivery filter uses only branch evidence and composes with search',()=>{const x=setup();x.run("applyFilter('delivery')");assert.deepEqual(plain(x.run('filteredPlaces.map(p=>p.id).sort((a,b)=>a-b)')),[2,3,9,10,13]);x.run("searchQuery='Roll';render()");assert.deepEqual(plain(x.run('filteredPlaces.map(p=>p.id)')),[2]);x.run('renderStudentPanels()');assert.match(x.get('deliveryCards').innerHTML,/Доставка сервиса сети/);assert.match(x.get('deliveryCards').innerHTML,/target="_blank" rel="noopener noreferrer"/);});
test('L16: unsafe delivery links and missing evidence never become buttons',()=>{const x=setup();assert.equal(x.run("deliveryValid({delivery:{status:'confirmed',scope:'branch',source:'https://example.test',checked_at:'2026-12-20',order_url:'javascript:alert(1)'}})"),false);assert.match(x.run("deliveryDetails({delivery:{status:'unknown'}})"),/Информации о доставке пока нет/);});
test('L17: cards visibly identify generic images and preserve venue identity',()=>{const x=setup();assert.match(x.run('card(allPlaces.find(p=>p.id===4))'),/Фото: иллюстрация/);x.run('openModal(4)');assert.match(x.get('modalContent').innerHTML,/не фото этого заведения/);assert.match(x.get('modalContent').innerHTML,/75Б/);});

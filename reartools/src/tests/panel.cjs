// Offline behavioral tests for the shared UI. Dimensions below are fixtures, not hardware readings.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM,VirtualConsole}=require('jsdom');
const html=fs.readFileSync(__dirname+'/../app/assets/index.html','utf8');
function make(t,role='preview'){
 const sent=[],errors=[];
 const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message.slice(0,100)));
 let now=5000;
 const dom=new JSDOM(html,{url:'https://appassets.androidplatform.net/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
  if(role!=='preview')w.RearApp={role:()=>role,post:m=>sent.push(JSON.parse(m))};
  w.ResizeObserver=class { observe(){} };
  w.HTMLElement.prototype.setPointerCapture=()=>{};
  Object.defineProperty(w.performance,'now',{value:()=>now});
  Object.defineProperty(w.HTMLElement.prototype,'clientWidth',{get(){return 976}});
  Object.defineProperty(w.HTMLElement.prototype,'clientHeight',{get(){return this.id==='list'?212:596}});
  w.HTMLElement.prototype.getBoundingClientRect=()=>({left:0,right:300,top:0,bottom:200,x:0,y:0,width:300,height:200});
 }});
 const w=dom.window,d=w.document,$=id=>d.getElementById(id);
 t.after(()=>{w.close();assert.deepEqual(errors,[])});
 const fire=(el,type,x=100,y=70,id=1)=>{const e=new w.Event(type,{bubbles:true,cancelable:true});Object.assign(e,{button:0,clientX:x,clientY:y,pointerId:id,isPrimary:id===1});el.dispatchEvent(e);if(!('on'+type in w.HTMLElement.prototype))el['on'+type]?.(e)};
 const key=cmd=>d.querySelector('[data-cmd="'+cmd+'"]');
 const press=(cmd,duration=100)=>{fire(key(cmd),'pointerdown');now+=duration;fire(key(cmd),'pointerup')};
 return {w,d,$,sent,fire,press,key,run:m=>w.receive(JSON.stringify(m)),later:n=>{now+=n}};
}
test('offline preview, unique ids, no network dependencies',t=>{
 const {$,d}=make(t);const ids=Array.from(d.querySelectorAll('[id]'),el=>el.id);
 assert.equal(ids.length,new Set(ids).size);assert.equal(d.querySelectorAll('[src],link[href]').length,0);
 assert.equal($('list').children.length,8);assert.equal($('deckPage').hidden,true);
 assert.match($('screen').style.transform,/scale\(1\)/);
});
test('open, single-step exit, restart',t=>{
 const {$}=make(t);$('openPad').click();assert(!$('padPage').hidden);
 $('exit').click();assert(!$('cover').hidden);$('resume').click();assert($('cover').hidden);assert(!$('homePage').hidden);
});
test('tap selects, movement does not click',t=>{
 const {$,fire}=make(t);$('openPad').click();let p=$('track');
 fire(p,'pointerdown');fire(p,'pointermove',126,140);fire(p,'pointerup',126,140);
 assert.equal($('list').querySelectorAll('.chosen').length,0);
 fire(p,'pointerdown');fire(p,'pointerup');assert.equal($('list').querySelectorAll('.chosen').length,1);
 assert(!$('meter')&&!$('taps'));assert($('press').hidden);
});
test('two-finger scroll, no synthetic selection after lift',t=>{
 const {$,fire}=make(t);$('openPad').click();let p=$('track');
 fire(p,'pointerdown');fire(p,'pointerdown',60,70,2);fire(p,'pointermove',60,15,2);
 fire(p,'pointerup',60,15,2);fire(p,'pointerup');assert($('list').scrollTop>0);
 assert.equal($('list').querySelectorAll('.chosen').length,0);
});
test('mirror, scale and left margin adjustment',t=>{
 const {d,$,fire}=make(t);$('speed').value=1.5;$('speed').oninput();assert($('mirror').checked);
 $('margin').value=40;$('margin').oninput();assert.equal($('content').style.left,'390.4px');
 d.querySelector('[data-tone="blush"]').click();assert.equal($('screen').dataset.tone,'blush');
 $('openPad').click();const p=$('track');fire(p,'pointerdown');fire(p,'pointermove',130,70);fire(p,'pointerup',130,70);
 assert(Math.abs(parseFloat($('cursor').style.left)-36)<.001);
});
test('gesture cancellation, release outside, prolonged press',t=>{
 const {$,fire,later}=make(t);$('openPad').click();const p=$('track');
 fire(p,'pointerdown');fire(p,'pointercancel');fire(p,'pointerup');
 fire(p,'pointerdown');later(440);fire(p,'pointerup');fire(p,'pointerdown');fire(p,'pointerup',355,210);
 assert.equal($('list').querySelectorAll('.chosen').length,0);
});
test('slide controls, blackout and timer',t=>{
 const {$,press,later,key}=make(t);$('openDeck').click();press('prev');assert.equal($('slideNo').textContent,'06 / 06');
 press('next');assert.equal($('slideNo').textContent,'01 / 06');press('black');assert($('slides').classList.contains('blank'));
 press('black');assert(!$('slides').classList.contains('blank'));press('time');later(3150);press('time');assert.match($('hint').textContent,/00:03/);
 press('play');assert.match(key('play').textContent,/暂停/);press('play');assert.match(key('play').textContent,/播放/);
});
test('release outside or cancel does not change slide',t=>{
 const {$,fire,key}=make(t);$('openDeck').click();const b=key('next');
 fire(b,'pointerdown');fire(b,'pointerup',320,115);fire(b,'pointerdown');fire(b,'pointercancel');fire(b,'pointerup');
 assert.equal($('slideNo').textContent,'01 / 06');
});
test('end requires 750 ms; leaving page resets playback and timer',t=>{
 const {$,press,key}=make(t);$('openDeck').click();press('next');press('end',749);assert.equal($('slideNo').textContent,'02 / 06');
 press('end',750);assert.equal($('slideNo').textContent,'01 / 06');press('play');press('time');$('tools').click();$('openDeck').click();
 assert.match(key('play').textContent,/播放/);assert.match(key('time').textContent,/计时/);
});
test('settings are optional and have no stop button',t=>{
 const {$,d,run,sent}=make(t,'main');run({type:'controls',edge:'未启用',pointer:false,found:true});
 assert(!$('setup').hidden);assert(!$('stop'));assert(!$('launch').disabled);$('openAccess').click();
 assert.equal(sent.at(-1).type,'access');$('launch').click();assert.equal(sent.at(-1).type,'launch');
});
test('standalone deck survives focus changes and leaves via explicit exit',t=>{
 const b=make(t,'rear');b.run({type:'config',theme:'ink',margin:34,speed:1,mirror:true,active:true});
 b.$('openDeck').click();b.press('next');assert.equal(b.$('deckBadge').textContent,'2 / 6');
 b.run({type:'update',theme:'ink',margin:34,speed:1,mirror:true,active:false});
 b.run({type:'update',theme:'ink',margin:34,speed:1,mirror:true,active:true});
 assert.equal(b.$('deckBadge').textContent,'2 / 6');assert(!b.$('deckPage').hidden);
 assert(!b.sent.some(e=>e.type==='exit'));b.$('exit').click();assert.equal(b.sent.at(-1).type,'exit');
});
test('no network or camera privileges, optional services use system binding, edge cannot dispatch',()=>{
 const m=fs.readFileSync(__dirname+'/../app/AndroidManifest.xml','utf8');
 assert.doesNotMatch(m,/INTERNET|CAMERA|SYSTEM_ALERT_WINDOW|<provider|<receiver|showWhenLocked/i);
 assert.equal((m.match(/<uses-permission/g)||[]).length,4);assert.match(m,/LiftService" android:exported="false"/);
 assert.equal((m.match(/android.permission.BIND_ACCESSIBILITY_SERVICE/g)||[]).length,2);assert.match(m,/RearActivity" android:exported="false"/);
 for(const name of ['edge','pointer']){
  let s=fs.readFileSync(__dirname+'/../app/res/xml/'+name+'.xml','utf8');assert.match(s,/canRetrieveWindowContent="false"/);
  if(name==='edge')assert.match(s,/canPerformGestures="false"/);
 }
});
test('OEM lift state is independent from the tools panel and never sends a click count',t=>{
 const {$,sent,run}=make(t,'main');run({type:'liftState',on:true,available:true,note:'已开启'});
 assert(!$('liftCard').hidden);assert($('liftToggle').checked);assert(!$('tryWake').disabled);
 $('tryWake').click();assert.equal(sent.at(-1).type,'tryWake');
 $('liftToggle').click();assert.equal(sent.at(-1).type,'lift');assert.equal(sent.at(-1).on,false);
 run({type:'liftState',on:false,available:false,note:'不可用'});assert($('tryWake').disabled);
 assert(!$('meter')&&!$('taps'));assert(!sent.some(x=>'count' in x));
});
test('tool screen carries no diagnostics or wake controls',t=>{
 const {$,d}=make(t,'rear');assert($('liftCard').hidden);assert(!$('meter')&&!$('taps'));assert(!d.body.textContent.includes('触摸次数'));
});
test('default mirror reverses X only, and can be switched off',t=>{
 const {$,fire}=make(t);const p=$('track');$('openPad').click();
 assert($('mirror').checked);
 const move=(x,y)=>{fire(p,'pointerdown',100,70);fire(p,'pointermove',x,y);fire(p,'pointerup',x,y)};
 const x=()=>parseFloat($('cursor').style.left),y=()=>parseFloat($('cursor').style.top);
 const x0=x(),y0=y();move(130,90);assert(x()<x0&&y()>y0);
 const x1=x(),y1=y();move(70,50);assert(x()>x1&&y()<y1);
 $('mirror').click();assert(!$('mirror').checked);move(130,90);assert(x()>x0&&y()>y0);
});
test('X is reversed once before sending from rear, and scrolling ends on release',t=>{
 const b=make(t,'rear');b.run({type:'config',theme:'tide',speed:1,margin:34,mirror:true,pointer:true,active:true});b.$('openPad').click();
 const p=b.$('track');b.fire(p,'pointerdown',100,80);b.fire(p,'pointermove',130,100);b.fire(p,'pointerup',130,100);
 const last=b.sent.at(-1);assert(Math.abs(last.x-.41)<.001);assert(Math.abs(last.y-.47)<.001);
 b.fire(p,'pointerdown');b.fire(p,'pointerdown',60,70,2);b.fire(p,'pointermove',60,15,2);
 b.fire(p,'pointerup',60,15,2);b.fire(p,'pointerup');assert.equal(b.sent.at(-1).scrollEnd,true);
});
test('rear options and mirror persist without a front page',t=>{
 const b=make(t,'rear');b.$('gear').click();assert(!b.$('rearOptions').hidden);
 b.$('rearTint').click();b.$('rearSpeed').click();b.$('rearMirror').click();
 assert.equal(b.sent.at(-1).type,'prefs');assert.equal(b.sent.at(-1).mirror,false);assert.equal(b.sent.at(-1).theme,'blush');
 b.$('tools').click();assert(!b.$('homePage').hidden);
});
test('native rear has no main ownership or focus-triggered finish',()=>{
 const java=name=>fs.readFileSync(__dirname+'/../app/src/studio/reartools/'+name+'.java','utf8');
 assert.doesNotMatch(java('RearActivity'),/MainActivity|host[.]|ticket/);
 assert.doesNotMatch(java('MainActivity'),/closePanel|owner|finishAndRemoveTask/);
 assert.doesNotMatch(java('LiftService'),/MainActivity.owner/);
 assert.match(java('EntryActivity'),/RearLaunch.open[^]*finish[(][)]/);
});
function rearPadFixture(t){
 const b=make(t,'rear');
 b.run({type:'config',pointer:true,theme:'tide',margin:34,speed:1,mirror:true,active:true});
 b.$('openPad').click();b.p=b.$('track');b.sent.length=0;return b;
}
test('contact follows the finger in rear CSS coordinates while only the front is inverted',t=>{
 const b=rearPadFixture(t),p=b.p,dot=b.$('padDot');
 p.getBoundingClientRect=()=>({left:180,x:180,right:660,top:110,y:110,bottom:410,width:480,height:300});
 b.fire(p,'pointerdown',300,185);assert(!dot.hidden);assert.equal(dot.style.left,'25%');
 b.fire(p,'pointermove',420,260);assert.equal(dot.style.left,'50%');assert.equal(dot.style.top,'50%');
 assert(Math.abs(b.sent.at(-1).x-.26)<.001);assert(Math.abs(b.sent.at(-1).y-.62)<.001);
 b.fire(p,'pointerup',420,260);assert(dot.hidden);
});
test('video mode has no pointer path, one up or down gesture per release',t=>{
 const b=rearPadFixture(t),p=b.p;b.$('videoMode').click();
 assert.equal(b.sent.at(-1).tool,'video');b.sent.length=0;
 for(const [from,to] of [[180,25],[10,155]]){
  b.fire(p,'pointerdown',100,from);b.fire(p,'pointermove',105,90);
  assert(b.$('padDot').hidden&&b.$('press').hidden&&b.$('cursor').hidden);
  b.fire(p,'pointerup',104,to);
 }
 assert.deepEqual(b.sent,[{type:'swipe',direction:1},{type:'swipe',direction:-1}]);
 b.$('mouseMode').click();assert.equal(b.sent.at(-1).tool,'pad');
 b.fire(p,'pointerdown');b.fire(p,'pointerup');assert.equal(b.sent.at(-1).click,true);
});
test('video ignores taps, horizontal motion, short drags, cancelled and multi-touch input',t=>{
 const b=rearPadFixture(t),p=b.p;b.$('videoMode').click();b.sent.length=0;
 for(const [dx,dy] of [[0,0],[60,10],[0,20],[97,-61]]){
  b.fire(p,'pointerdown');b.fire(p,'pointermove',100+dx,70+dy);b.fire(p,'pointerup',100+dx,70+dy);
 }
 b.fire(p,'pointerdown');b.fire(p,'pointerdown',30,150,2);b.fire(p,'pointerup',30,20,2);b.fire(p,'pointerup',100,170);
 b.fire(p,'pointerdown');b.fire(p,'pointercancel');b.fire(p,'pointerup',100,160);
 assert(!b.sent.some(m=>['swipe','pointer'].includes(m.type)));
});
test('switching tabs mid-touch drops the entire active gesture',t=>{
 const b=rearPadFixture(t),p=b.p;
 b.fire(p,'pointerdown');b.$('videoMode').click();b.fire(p,'pointerup',100,160);
 b.fire(p,'pointerdown');b.$('mouseMode').click();b.fire(p,'pointerup',100,10);
 assert(!b.sent.some(m=>['swipe','pointer'].includes(m.type)));
});

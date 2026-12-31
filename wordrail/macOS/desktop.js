'use strict';
(()=>{
  const body=document.body;
  const scene=document.createElement('button');
  scene.id='scenery';
  scene.title='只看风景  ⌘0';
  scene.setAttribute('aria-pressed','false');
  scene.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="4"/><circle cx="16" cy="9" r="1.5"/><path d="M3 17l6-7 7 9m-2-3 3-3 4 4"/></svg><span>看风景</span>';
  $('mix').before(scene);
  $('play').title='播放或暂停背景音乐  ⌘P';
  $('mix').title='声音与触感  ⌘,';
  $('mix').setAttribute('aria-label','声音与触感');
  $('route').title='选择车站  ⌘J';
  $('review').title='复习错词  ⌘R';
  $('prev').title='上一个词  ←';
  $('next').title='下一个词  →';
  $('haptic').parentElement.firstChild.nodeValue='触控板反馈 ';
  $('support').textContent='触感需要支持力度触控的触控板，并受系统触感设置影响。';
  $('mixTitle').textContent='声音与触感';
  $('map').querySelector('p').textContent='数字表示已掌握的词数。点击车站开始练习。';
  const label=document.createElement('div');
  label.id='viewTitle';
  label.hidden=true;
  document.querySelector('main').append(label);
  const controls=document.querySelector('.view');
  const footer=document.querySelector('footer');
  const isAway=()=>body.classList.contains('scenic');
  const toggleScenery=()=>{
    const on=body.classList.toggle('scenic');
    controls.hidden=footer.hidden=on;
    label.hidden=!on;
    label.textContent=String(station()+1).padStart(2,'0')+'　'+names[station()]+'　 /　'+titles[pack()];
    scene.lastElementChild.textContent=on?'继续练习':'看风景';
    scene.title=on?'返回练习  Esc':'只看风景  ⌘0';
    scene.setAttribute('aria-pressed',String(on));
    if(on){
      if(answered&&$('hint').classList.contains('good')){
        clearTimeout(moveTimer);pending=true;
      }
      $('award').hidden=$('notice').hidden=true;
    }else if(pending)moveTimer=setTimeout(advance,450);
  };
  scene.onclick=toggleScenery;
  window.macCommand=id=>{
    if($('drawer').open){if(id==='mix')closeMix();return}
    if($('map').open){if(id==='route')$('map').close();return}
    if(isAway()&&!['scenery','play','mix'].includes(id))toggleScenery();
    if(id==='quiz'||id==='flash'){
      if(quiz!==(id==='quiz'))$('mode').click();
    }else if(['route','mix','scenery','review','play'].includes(id))$(id).click();
  };
  document.addEventListener('keydown',e=>{
    if($('drawer').open||$('map').open||e.metaKey||e.ctrlKey||e.altKey||e.isComposing)return;
    if(isAway()){
      if(e.key==='Escape'||(e.code==='Space'||e.key===' '))toggleScenery();
      e.stopImmediatePropagation();
      if((e.code==='Space'||e.key===' '))e.preventDefault();
      return;
    }
    if(e.repeat){if(e.code==='Space')e.preventDefault();return}
    if(e.key==='Escape'&&session){$('review').click();return}
    if((e.code==='Space'||e.key===' ')&&!quiz){
      e.preventDefault();
      if(!$('show').hidden)$('show').click();
      else $('ok').click();
    }else if(!quiz&&$('show').hidden&&(e.key==='1'||e.key==='2')){
      $(e.key==='1'?'again':'ok').click();
    }else if(e.key==='ArrowRight'||e.key==='ArrowLeft')e.preventDefault();
  },true);
})();

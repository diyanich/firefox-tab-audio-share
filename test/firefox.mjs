import net from 'net'; import http from 'http'; import {spawn} from 'child_process'; import fs from 'fs';import os from 'os';
const LAN=Object.values(os.networkInterfaces()).flat().find(x=>x.family==='IPv4'&&!x.internal).address;
import path from 'path';
// Проверка расширения в настоящем Firefox (headless, отдельный временный профиль).
//   node test/firefox.mjs <папка расширения> <a|b|c|d|e|f|g|h|i|security>
// a, b, c — работа (картинка и звук доходят), d, e — «окно + звук вкладки» (родное окно Firefox в
// headless не появляется, его заменяет подделка с тем же правилом 5 секунд), security — атаки с вредоносных страниц.
// Окном расширения Marionette управлять не может, поэтому во ВРЕМЕННУЮ копию picker.js
// дописывается помощник, который нажимает строки. В само расширение он не попадает.
const [,,SRC,PART]=process.argv;
if(!SRC||!['a','b','c','d','e','f','g','h','i','security'].includes(PART)){console.error('usage: node test/firefox.mjs <dir> <a|b|c|d|e|f|g|h|i|security>');process.exit(2)}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tas-'));const EXT=dir+'/ext';fs.mkdirSync(EXT);
for(const f of['manifest.json','background.js','bridge.js','content.js','picker.html','picker.css','picker.js','icons','_locales'])fs.cpSync(path.join(SRC,f),path.join(EXT,f),{recursive:true});
const VER=JSON.parse(fs.readFileSync(EXT+'/manifest.json')).version;const CP=20000+Math.floor(Math.random()*8000);const PORT=28400+Math.floor(Math.random()*500);
fs.writeFileSync(dir+'/user.js',[['marionette.port',PORT],['media.autoplay.default',0],['media.autoplay.blocking_policy',0],['datareporting.policy.dataSubmissionEnabled',false],['app.update.disabledForTesting',true],['browser.shell.checkDefaultBrowser',false],['media.volume_scale','0.0'],['network.dns.forceResolve',LAN],['dom.securecontext.allowlist','a.test,b.test,meet.google.com.weekly-team-meeting-session-0123456789-abcdefghij-0123456789.evil-session-0123456789.a.test'],['dom.security.https_first',false],['network.trr.mode',5],['media.navigator.streams.fake',true],['media.navigator.permission.disabled',true],['devtools.console.stdout.content',true],['devtools.console.stdout.chrome',true],['browser.aboutwelcome.enabled',false]].map(([k,v])=>`user_pref(${JSON.stringify(k)},${JSON.stringify(v)});`).join('\n'));
const player=(color,muted)=>`<!doctype html><video id=v ${muted?'muted':''}></video><script>
const c=document.createElement('canvas');c.width=320;c.height=180;const g=c.getContext('2d');let n=0;
const iv=setInterval(()=>{g.fillStyle='${color}';g.fillRect(0,0,320,180);g.fillStyle='#fff';g.fillRect(n++%300,0,4,4)},40);
const a=new AudioContext(),o=a.createOscillator(),d=a.createMediaStreamDestination();o.frequency.value=440;o.connect(d);o.start();
const r=new MediaRecorder(new MediaStream([...c.captureStream(25).getTracks(),...d.stream.getTracks()]));const p=[];
r.ondataavailable=e=>p.push(e.data);r.onstop=()=>{clearInterval(iv);v.src=URL.createObjectURL(new Blob(p,{type:r.mimeType}));v.play()};r.start();setTimeout(()=>r.stop(),24000);</script>`;
let B;
const REC=`<script>window.seen=[];addEventListener('message',e=>seen.push(JSON.stringify(e.data)));addEventListener('tab-audio-share:track',()=>window.got=1);const forge=p=>postMessage({tabAudioShare:'${VER}',dir:'to-bg',payload:p},'*');</script>`;
const pages={
 '/evilcall':()=>`<title>EVIL</title>`+REC+pages['/call']().replace('CALL','EVIL')+`<iframe src="${B}/evil"></iframe>`,
 '/evil':()=>`<title>EVILTAB</title>`+REC+'<button id=b>x</button>',
 '/spy':()=>`<title>SPY</title>`+REC+player('#f00')+`<iframe src="${B}/evil"></iframe>`,
 '/call':()=>`<title>CALL</title><button id=b>share</button><script>window.st='idle';window.mark=()=>{window.ended=[];s.getTracks().forEach(t=>t.addEventListener('ended',()=>ended.push(t.kind)))};b.onclick=()=>{window.st='wait';navigator.mediaDevices.getDisplayMedia({video:true,audio:true}).then(s=>{window.s=s;window.st='ok'},e=>window.st='ERR '+e.name+' '+e.message)}</script>`,
 '/red':()=>player('#f00'),'/muted':()=>player('#00f',true),
 '/top':()=>`<title>TOP</title>`+player('#f00'),
 '/embed':()=>`<title>EMBED</title><iframe src="${B}/muted"></iframe><iframe src="${B}/red"></iframe>`,
 '/nested':()=>`<title>NESTED</title><iframe src="${B}/mid"></iframe>`,'/mid':()=>`<iframe src="/red"></iframe>`,
 '/sandbox':()=>`<title>SANDBOX</title><iframe sandbox="allow-scripts" src="${B}/red"></iframe>`,
 '/onlymuted':()=>`<title>ONLYMUTED</title><iframe src="${B}/muted"></iframe>`,
 '/callframe':()=>`<title>CALLFRAME</title><iframe src="${B}/call"></iframe>`,
};
fs.appendFileSync(EXT+'/picker.js',`
{ let todo = "";
setInterval(async () => {
  const rows = [...document.querySelectorAll(".row .name")].map((e) => e.textContent);
  const ready = !!document.querySelector(".row button:not(:disabled), .empty");
  const info = { rows, ready, target: document.getElementById("target").textContent, whole: (e => e.scrollWidth <= e.clientWidth)(document.getElementById("target")), focus: document.activeElement.id, windows: document.querySelectorAll(".row .window").length };
  todo = (await (await fetch("http://127.0.0.1:${CP}/ctl?" + encodeURIComponent(JSON.stringify(info)))).text()) || todo;
  if (todo === "!focus") { todo = ""; window.dispatchEvent(new Event("focus")); document.querySelector("#native").click(); return; }
  const el = todo && document.querySelector(todo);
  if (el) { todo = ""; el.click(); }
}, 60); }
`);
if('deghi'.includes(PART)){const f=EXT+'/bridge.js';fs.writeFileSync(f,`window.nat=[];MediaDevices.prototype.getDisplayMedia=async function(c){
  if(!navigator.userActivation.isActive)throw new DOMException('gesture','InvalidStateError');window.nat.push(c);if(window.deny)throw new DOMException('no','NotAllowedError');
  const v=document.createElement('canvas');v.width=640;v.height=360;const g=v.getContext('2d');let k=0;setInterval(()=>{g.fillStyle='#00f';g.fillRect(0,0,640,360);g.fillStyle='#fff';g.fillRect(k++%600,0,8,8)},50);return v.captureStream(20)};\n`+fs.readFileSync(f,'utf8'))}
let want=null,seen=null,seenAt=0;const onReq=(q,s)=>{if(q.url.startsWith('/ctl')){seen=JSON.parse(decodeURIComponent(q.url.split('?')[1]));seenAt=Date.now();s.setHeader('access-control-allow-origin','*');s.end(want||'');want=null;return}const f=pages[q.url];s.setHeader('content-type','text/html');s.end(f?f():'')};const srv=http.createServer(onReq),srv2=http.createServer(onReq);await new Promise(r=>srv2.listen(CP,LAN,r));
await new Promise(r=>srv.listen(CP,'127.0.0.1',r)); const P=srv.address().port; const A=`http://a.test:${P}`; B=`http://b.test:${P}`;
const fx=spawn('/Applications/Firefox.app/Contents/MacOS/firefox',['-headless','-marionette','-remote-allow-system-access','-no-remote','-profile',dir],{stdio:['ignore','pipe','pipe'],env:{...process.env,MOZ_REMOTE_ALLOW_SYSTEM_ACCESS:'1'}});
let log='';fx.stdout.on('data',d=>log+=d);fx.stderr.on('data',d=>log+=d);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let sock;for(let i=0;i<60;i++){try{sock=await new Promise((r,j)=>{const s=net.connect(PORT,'127.0.0.1',()=>r(s));s.on('error',j)});break}catch{await sleep(500)}}
let buf=Buffer.alloc(0),id=0;const w=new Map();
sock.on('data',d=>{buf=Buffer.concat([buf,d]);for(;;){const i=buf.indexOf(58);if(i<0)return;const n=+buf.subarray(0,i);if(buf.length<i+1+n)return;const m=JSON.parse(buf.subarray(i+1,i+1+n));buf=buf.subarray(i+1+n);if(Array.isArray(m)){const[,k,e,r]=m;const p=w.get(k);e?p.j(new Error(p.n+' '+e.error+': '+e.message)):p.r(r)}}});
const cmd=(n,p={})=>new Promise((r,j)=>{const k=++id;w.set(k,{r,j,n:n+JSON.stringify(p).slice(0,120)});const s=JSON.stringify([0,k,n,p]);sock.write(Buffer.byteLength(s)+':'+s)});
const js=async(script,args=[])=>(await cmd('WebDriver:ExecuteAsyncScript',{script:`const done=arguments[arguments.length-1];(async()=>{${script}})().then(done,e=>done('EXC '+e))`,args,sandbox:null,newSandbox:false})).value;
const sw=h=>cmd('WebDriver:SwitchToWindow',{handle:h});
const handles=()=>cmd('WebDriver:GetWindowHandles');
const click=async sel=>{const e=(await cmd('WebDriver:FindElement',{using:'css selector',value:sel})).value;await cmd('WebDriver:ElementClick',{id:Object.values(e)[0]})};
let fail=0;const ok=(n,c,x='')=>{console.log(c?'PASS':'FAIL',n,x);if(!c)fail++};
try{
 await cmd('WebDriver:NewSession',{capabilities:{alwaysMatch:{unhandledPromptBehavior:'ignore'}}});
 console.log('Firefox',(await cmd('Marionette:GetContext'),fs.readFileSync('/Applications/Firefox.app/Contents/Resources/application.ini','utf8').match(/^Version=(.*)/m)[1]));
 await cmd('Addon:Install',{path:EXT,temporary:true}); await sleep(1000);
 const call=(await cmd('WebDriver:GetWindowHandle')).value; await cmd('WebDriver:Navigate',{url:A+'/call'});
 const tabs={};const open=async n=>{const h=(await cmd('WebDriver:NewWindow',{type:'tab'})).handle;await sw(h);await cmd('WebDriver:Navigate',{url:A+'/'+n});tabs[n]=h};
 const close=async n=>{await sw(tabs[n]);await cmd('WebDriver:CloseWindow');delete tabs[n]};
 const picker=async()=>{const t=Date.now();for(let i=0;i<40;i++){if(seenAt>t+300&&seen.ready)return true;await sleep(150)}return false};
 const rows=async()=>seen.rows; const pclick=async sel=>{want=sel;for(let i=0;i<40&&want;i++)await sleep(50)};
 const share=async(title,how='video',wait=0,key='')=>{await sw(call);await js(`window.s&&s.getTracks().forEach(t=>t.stop());window.st='idle'`);await sleep(500);await click('#b');if(!await picker())return{st:'no picker'};
  const r=await rows();const i=r.indexOf(title);if(i<0)return{rows:r,st:'not listed'};
  await sleep(wait);await pclick(`#list .row:nth-child(${i+1}) .${how}`).catch(()=>{});let asked;await sw(call);if(key){await sleep(900);asked=await js(`const h=document.documentElement.lastElementChild;return window.st==='wait'&&h.matches(':popover-open')&&h.shadowRoot===null`);await press(key)}
  for(let k=0;k<80;k++){if((await js('return window.st'))!=='wait')break;await sleep(250)}
  const m=await js(`if(window.st!=='ok')return{st:window.st};const v=document.createElement('video');v.muted=true;v.srcObject=s;document.body.append(v);await Promise.race([v.play(),new Promise(r=>setTimeout(r,4000))]);const a=new AudioContext();await Promise.race([a.resume(),new Promise(r=>setTimeout(r,2000))]);const n=a.createAnalyser();const at=s.getAudioTracks();if(at.length)a.createMediaStreamSource(new MediaStream(at)).connect(n);await new Promise(r=>setTimeout(r,2500));const f=new Float32Array(n.fftSize);let rms=0;for(let i=0;i<10;i++){n.getFloatTimeDomainData(f);rms=Math.max(rms,Math.sqrt(f.reduce((x,y)=>x+y*y,0)/f.length));await new Promise(r=>setTimeout(r,60))}const c=document.createElement('canvas');c.width=c.height=20;const g=c.getContext('2d');g.drawImage(v,0,0,20,20);const px=[...g.getImageData(10,10,1,1).data];v.remove();return{st:'ok',rms,px,w:v.videoWidth}`);
  return{rows:r,asked,...m}};
 const press=k=>cmd('WebDriver:PerformActions',{actions:[{type:'key',id:'k',actions:[{type:'keyDown',value:k},{type:'keyUp',value:k}]}]});const ENTER='\uE007',ESC='\uE00C';
 const blue=r=>r.st==='ok'&&r.px[2]>180&&r.px[0]<80;
 const good=r=>r.st==='ok'&&r.rms>0.01&&r.px[0]>180&&r.px[2]<80;
// --- атаки ---
 const security=async()=>{
  const frame=async()=>{const e=(await cmd('WebDriver:FindElement',{using:'css selector',value:'iframe'})).value;await cmd('WebDriver:SwitchToFrame',{element:Object.values(e)[0]})};
  const ask=async(early)=>{await sw(call);want=early||null;const n=Date.now();await click('#b');if(early){await sleep(450);return}
   for(let i=0;i<40&&!(seenAt>n+300&&seen.ready);i++)await sleep(100)};
  const go=async t=>{await sw(call);await cmd('WebDriver:Navigate',{url:A+t})};
  await go('/evilcall');
  // 1. UUID расширения уникален для каждой установки: утечка = слежка за человеком по всем сайтам
  const leak=await js(`let o='';const pm=window.postMessage;window.postMessage=function(){o+=new Error().stack};try{navigator.mediaDevices.getDisplayMedia({video:true}).catch(()=>{})}catch(e){o+=e.stack}window.postMessage=pm;const R=RTCPeerConnection;window.RTCPeerConnection=function(){o+=new Error().stack;throw new Error('x')};pm.call(window,{tabAudioShare:'${VER}',dir:'to-page',payload:{type:'init',sid:'z',role:'receiver'}},'*');await new Promise(r=>setTimeout(r,300));window.RTCPeerConnection=R;return o`);
  ok('page cannot learn the extension id',leak.length>0&&!/moz-extension:/.test(leak),(leak.match(/moz-extension:\/\/[^\s]{0,12}/)||[''])[0]);
  // 2. без жеста пользователя
  await go('/evilcall');const wins=(await handles()).length;await js(`forge({type:'open-picker',requestId:'x'})`);await sleep(900);
  ok('no picker without a user gesture',(await handles()).length===wins);
  // 3. меню: показан адрес сайта, фокус не на вкладке, мгновенный клик не срабатывает
  await ask();ok('picker shows the real site address',(seen.target||'').includes('a.test'),seen.target);
  ok('no tab is preselected for Enter',seen.focus==='cancel','focus='+seen.focus);
  const titles=seen.rows.filter(x=>x!=='EVIL');
  await js(`forge({type:'pick',sourceTabId:2});forge({type:'pick',sourceTabId:3});forge({type:'picker-get'});for(let i=0;i<9;i++)forge({type:'pick',sourceTabId:i,pickerId:'x'})`);await sleep(700);
  ok('page cannot pick a tab itself',(await js('return window.st'))==='wait');
  ok('page does not see other tabs',titles.length>0&&!(await js('return seen.join()')).match(new RegExp(titles.join('|'))),titles.join());
  await pclick('#cancel');await sleep(500);
  await ask('.row .video');ok('instant click is ignored',(await js('return window.st'))==='wait',await js('return window.st'));
  await sw(call);if((await js('return window.st'))==='wait'){await pclick('#cancel')}await js(`window.s&&s.getTracks().forEach(t=>t.stop())`);await sleep(500);
  // 4. вкладку со звонком подменили, пока открыто меню: поток не должен уйти новой странице
  await ask();const i=seen.rows.indexOf('SPY')+1;await sw(call);await cmd('WebDriver:Navigate',{url:B+'/evil'});
  await pclick('#list .row:nth-child('+i+') .video');await sleep(2500);
  ok('replaced page gets no stream',!(await js('return window.got||window.__tabAudioShareStream')) ,'');
  ok('replaced page gets no session data',!(await js('return seen.join()')).includes('sid'));
  // 5. идёт показ: чужие с настоящим sid не могут его остановить или вмешаться
  await go('/evilcall');await ask();await pclick('#list .row:nth-child('+(seen.rows.indexOf('SPY')+1)+') .video');
  for(let k=0;k<40&&(await js('return window.st'))==='wait';k++)await sleep(150);await sleep(800);
  const sid=await js(`return (seen.join().match(/"sid":"([^"]+)"/)||[])[1]||''`);
  const alive=()=>js(`return window.st==='ok'&&s.getTracks().every(t=>t.readyState==='live')&&!seen.some(x=>x.includes('"type":"stop"'))`);
  ok('share is running',!!sid&&await alive());
  const attack=`forge({type:'stop',sid:'${sid}'});forge({type:'signal',sid:'${sid}',kind:'sdp',sdp:{type:'offer',sdp:'EVILSDP'}});forge({type:'alert',sid:'${sid}',key:'errorNoMedia'})`;
  await frame();await js(attack);await sw(tabs.evil);await js(attack);await sw(tabs.spy);await frame();await js(attack);await sleep(900);
  await sw(call);ok('outsiders with the session id cannot stop the share',await alive());
  ok('outsiders cannot inject signaling',!(await js('return seen.filter(x=>x.includes("to-page")).join()')).includes('EVILSDP'));
  // 6. через сигналинг нельзя передать постороннее на чужую страницу
  await js(`forge({type:'signal',sid:'${sid}',kind:'junk',x:'SMUGGLED1'});forge({type:'signal',sid:'${sid}',kind:'ice',candidate:{candidate:'',x:'SMUGGLED2'},y:'SMUGGLED3'});forge({type:'signal',sid:'${sid}',kind:'sdp',sdp:{type:'offer',sdp:'SMUGGLED4'}})`);await sleep(600);
  await sw(tabs.spy);const sm=(await js('return seen.join()')).match(/SMUGGLED\d/g);ok('no foreign data reaches the source page',!sm,sm||'');
  await js(`forge({type:'control',sid:'${sid}',action:'pause'})`);await frame();await js(`forge({type:'control',sid:'${sid}',action:'pause'})`);await sleep(500);
  await sw(tabs.spy);ok('sites cannot control the source player',(await js('return seen.join()')).includes('"control"')===false&&(await js('return v.paused'))===false);
  // 7. вкладка-источник ушла на другую страницу: новая не получает данных сессии
  await cmd('WebDriver:Navigate',{url:B+'/evil'});await sw(call);await js(`forge({type:'signal',sid:'${sid}',kind:'ice',candidate:{candidate:'candidate:1 1 UDP 1 1.2.3.4 9 typ host',sdpMid:'0',sdpMLineIndex:0}})`);await sleep(600);
  await sw(tabs.spy);ok('page replacing the source gets no session data',!(await js('return seen.join()')).includes('sid'));
 };
 if(PART==='security'){await open('spy');await open('evil')}
 else for(const n of PART==='h'?[]:'gi'.includes(PART)?['spy']:'def'.includes(PART)?['top','embed']:['onlymuted','top','embed','nested','sandbox'])await open(n);
 await sleep(PART==='h'?500:27000);
 for(const T of{a:['TOP','EMBED'],b:['NESTED','SANDBOX'],c:[],d:[],e:[],f:[],g:[],h:[],i:[],security:[]}[PART]){const r=await share(T);ok('picture and sound: '+T,good(r),JSON.stringify(r))
  if(T==='EMBED'&&r.rows)ok('silent tab is last',r.rows.at(-1)==='ONLYMUTED')}
 if(PART==='security')await security();
 const mark=()=>js(`mark()`);
 const state=()=>js(`return s.getTracks().map(t=>t.kind+':'+t.readyState).sort().join()+' ended='+ended.sort().join()`);
 if(PART==='d'){
  let r=await share('EMBED','window');ok('window picture with tab sound',blue(r)&&r.rms>0.01,JSON.stringify(r));
  const c=await js('return nat.at(-1)');ok('Firefox is asked for the picture only',c&&c.audio===false&&!!c.video,JSON.stringify(c));
  await mark();await js(`s.getVideoTracks()[0].stop()`);await sleep(700);ok('site stops the picture: sound ends too',(await state())==='audio:ended,video:ended ended=audio',await state());
  await js('window.deny=1');r=await share('TOP','window');ok('refusal in the Firefox window reaches the site',/NotAllowedError/.test(r.st),r.st);await js('window.deny=0');
  r=await share('TOP','video');await mark();await close('top');await sw(call);await sleep(900);ok('tab closed: the site is told',(await state())==='audio:ended,video:ended ended=audio,video',await state());
  r=await share('EMBED','window');await mark();await close('embed');await sw(call);await sleep(900);ok('sound tab closed: the window stays',(await state())==='audio:ended,video:live ended=audio',await state());
 }
 // кнопка «пауза» в закрытом shadow DOM: жмём настоящим указателем по её месту
 const at=()=>js(`const h=document.documentElement.lastElementChild;if(!h.matches('div:popover-open'))return null;const r=h.getBoundingClientRect();return[r.left+24,r.top+24,h.shadowRoot===null]`);
 const point=(acts)=>cmd('WebDriver:PerformActions',{actions:[{type:'pointer',id:'m',parameters:{pointerType:'mouse'},actions:acts}]});
 const mv=(x,y)=>({type:'pointerMove',x:Math.round(x),y:Math.round(y),duration:60}),dn={type:'pointerDown',button:0},up={type:'pointerUp',button:0};
 const loud=()=>js(`const a=new AudioContext();await a.resume();const n=a.createAnalyser();a.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(n);await new Promise(r=>setTimeout(r,900));const f=new Float32Array(n.fftSize);n.getFloatTimeDomainData(f);a.close();return Math.sqrt(f.reduce((x,y)=>x+y*y,0)/f.length)`);
 if(PART==='f'){
  let r=await share('EMBED','video');ok('share for the pause test',good(r),r.st);
  const paused=async()=>{await sw(tabs.embed);const e=(await cmd('WebDriver:FindElements',{using:'css selector',value:'iframe'}))[1];await cmd('WebDriver:SwitchToFrame',{element:Object.values(e)[0]});const p=await js('return v.paused');await sw(call);return p};
  let p=await at();ok('pause button is on the call page, closed to the site',!!p&&p[2]===true,JSON.stringify(p));
  await js(`forge2=a=>postMessage({tabAudioShare:'${VER}',dir:'to-bg',payload:{type:'control',sid:(window.sidSeen||''),action:a}},'*');const h=document.documentElement.lastElementChild;h.click();h.dispatchEvent(new PointerEvent('click',{bubbles:true,composed:true}));forge2('pause')`);await sleep(500);
  ok('the site cannot pause the tab itself',(await paused())===false);
  await js(`document.documentElement.lastElementChild.style.opacity='0'`);await point([mv(p[0],p[1]),dn,up]);await sleep(500);ok('invisible button does not work',(await paused())===false);await js(`document.documentElement.lastElementChild.style.opacity=''`);
  await point([mv(p[0],p[1]),dn,up]);await sleep(700);const q=await loud();ok('pause stops the player and the sound',(await paused())===true&&q<0.001,'rms='+q);
  await point([mv(p[0],p[1]),dn,up]);await sleep(900);const l=await loud();ok('play resumes the player and the sound',(await paused())===false&&l>0.01,'rms='+l);
  await point([mv(p[0],p[1]),dn,mv(p[0]+80,p[1]-60),mv(p[0]+160,p[1]-120),up]);await sleep(400);const m=await at();ok('dragging moves the button and does not pause',m&&Math.abs(m[0]-p[0]-160)<3&&Math.abs(m[1]-p[1]+120)<3&&(await paused())===false,JSON.stringify(m));
  await js(`s.getTracks().forEach(t=>t.stop())`);await sleep(600);ok('button disappears when the share ends',(await at())===null);
 }
 const menu=async()=>{const n=Date.now();await click('#b');for(let i=0;i<40&&!(seenAt>n+300&&seen.ready);i++)await sleep(100)};
 // сайт, который не даёт bridge.js сообщить об остановке
 const hostile=`{const pm=window.postMessage;window.postMessage=function(m,...a){if(m&&m.payload&&m.payload.type==='stop'&&m.dir==='to-bg')return;return pm.call(window,m,...a)}}`;
 const spySeen=async()=>{const h=(await cmd('WebDriver:GetWindowHandle')).value;await sw(tabs.spy);const x=await js(`const x=seen.filter(x=>x.includes('"to-page"')).join();window.seen=[];return x`);await sw(h);return x};
 if(PART==='g'){
  // адреса компьютера: у страницы с микрофоном Firefox их не прячет
  await sw(call);await js(`window.seen=[];addEventListener('message',e=>seen.push(JSON.stringify(e.data)));`);
  await cmd('Marionette:SetContext',{value:'chrome'});await cmd('WebDriver:ExecuteScript',{script:`Services.perms.addFromPrincipal(Services.scriptSecurityManager.createContentPrincipalFromOrigin('${A}'),'microphone',1)`,args:[],sandbox:'system'});await cmd('Marionette:SetContext',{value:'content'});
  let r=await share('SPY','video');const own=await js('return seen.join()'),got=await spySeen();
  ok('share works from a page with the microphone on',good(r),r.st+' rms='+r.rms);
  ok('source page does not learn the local addresses',own.includes(LAN)&&got.includes('"answer"')&&!got.includes(LAN)&&!/candidate:\S+ \d+ \S+ \d+ (?![\w-]+\.local )/.test(got),'caller has them: '+own.includes(LAN));
  await js(`s.getTracks().forEach(t=>t.stop())`);await sleep(500);
  // отказ на втором шаге: источник не должен включаться вообще
  await js(hostile);await js('window.deny=1');await spySeen();r=await share('SPY','window');await sleep(600);
  ok('refused window: the source never starts',/NotAllowedError/.test(r.st)&&!(await spySeen()).includes('"init"'),r.st);await js('window.deny=0');
  r=await share('SPY','window',5200,ESC);await sleep(600);ok('cancelled second step: the source never starts',r.asked===true&&/NotAllowedError/.test(r.st)&&!(await spySeen()).includes('"init"'),r.st);
  }
 if(PART==='i'){let r;await sw(call);await js(hostile);
  // ушли со страницы, а сайт скрыл остановку
  r=await share('SPY','video');await spySeen();await cmd('WebDriver:Navigate',{url:B+'/evil'});await sleep(1500);
  ok('leaving the page ends the share',r.st==='ok'&&(await spySeen()).includes('"stop"'),r.st);
  // расширение удалили посреди показа
  await cmd('WebDriver:Navigate',{url:A+'/call'});r=await share('SPY','video');await cmd('Addon:Uninstall',{id:'tab-audio-share@chikad.chat'});
  let e=false;for(let i=0;i<24&&!e;i++){await sleep(500);e=await js(`return s.getTracks().every(t=>t.readyState==='ended')`)}ok('extension removed: the share ends',r.st==='ok'&&e,r.st);
  await js(`window.st='idle'`);await click('#b');await sleep(2000);const st=await js('return window.st');ok('extension removed: the site gets the native dialog',st==='ok',st);
 }
 if(PART==='h'){
  // окно blob: без адреса, но с чужим заголовком
  await sw(call);await js(`const u=URL.createObjectURL(new Blob(['<title>meet.google.com</title><button id=b onclick="navigator.mediaDevices.getDisplayMedia({video:true}).catch(()=>{})">x</button>'],{type:'text/html'}));b.onclick=()=>window.open(u)`);
  const was=await handles();await click('#b');await sleep(1200);const h=(await handles()).find(x=>!was.includes(x));await sw(h);await menu();
  ok('blob window shows its real site',/a\.test/.test(seen.target)&&!seen.target.includes('google'),seen.target);await pclick('#cancel');await sleep(400);await cmd('WebDriver:CloseWindow');
  await sw(call);await cmd('WebDriver:Navigate',{url:`http://meet.google.com.weekly-team-meeting-session-0123456789-abcdefghij-0123456789.evil-session-0123456789.a.test:${P}/call`});await menu();
  ok('long address is shown whole',seen.target.includes('a.test:'+P)&&seen.whole,seen.target);
  const st0=await js('return window.st');want='!focus';await sleep(500);ok('click right after refocus is ignored',st0==='wait'&&(await js('return window.st'))==='wait');
  await pclick('#cancel');await sleep(500);
  const n=(await handles()).length;await js(`b.onclick=()=>{for(let i=0;i<25;i++)navigator.mediaDevices.getDisplayMedia({video:true}).catch(()=>{})}`);await click('#b');await sleep(2500);
  ok('many calls in one click open one picker',(await handles()).length===n+1,String((await handles()).length-n));
 }
 if(PART==='e'){
  let r=await share('TOP','window',5200,ENTER);ok('slow choice: one more click, then picture and sound',r.asked===true&&blue(r)&&r.rms>0.01,JSON.stringify(r));
  r=await share('TOP','window',5200,ESC);ok('slow choice: Escape cancels',r.asked===true&&/NotAllowedError/.test(r.st),r.asked+' '+r.st);
  await js(`window.st='idle'`);const n=Date.now();await click('#b');for(let i=0;i<40&&!(seenAt>n+300&&seen.ready);i++)await sleep(100);await sleep(5200);await pclick('#native');await sw(call);await sleep(900);await press(ENTER);await sleep(600);
  const st=await js('return window.st');ok('slow choice: native button works',st==='ok',st);
  // кнопку показывает и подделка с сайта, но нажать её сайт не может, а нажатие ничего не раздаёт
  await js(`s.getTracks().forEach(t=>t.stop());window.st='idle';postMessage({tabAudioShare:'${VER}',dir:'to-bg',payload:{type:'need-click',requestId:'x'}},'*')`);await sleep(300);
  await js(`const h=document.documentElement.lastElementChild;h.click();h.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,composed:true}))`);await sleep(300);
  const h=await js(`const h=document.documentElement.lastElementChild;const o=h.matches(':popover-open');return o+' '+nat.length`);const before=await js('return nat.length');await press(ENTER);await sleep(400);
  ok('page cannot press the button, a fake one shares nothing',h.startsWith('true')&&(await js('return nat.length'))===before&&(await js('return window.st'))==='idle',h);
 }
 if(PART!=='c')throw new Error('part done');
 // stop by the site -> new share works, tracks ended
 await sw(call); // player disappears while the picker is open
 await click('#b');await picker();let r=await rows();
 await sw(tabs.nested);await js(`document.querySelector('iframe').remove()`);
 const t0=Date.now();await pclick(`#list .row:nth-child(${r.indexOf('NESTED')+1}) .video`).catch(()=>{});await sw(call);
 let st;for(let k=0;k<80;k++){st=await js('return window.st');if(st!=='wait')break;await sleep(100)}
 ok('vanished player rejected quickly',/^ERR AbortError/.test(st)&&Date.now()-t0<5000,st+' '+(Date.now()-t0)+'ms');
 // source tab closed during the share
 r=await share('EMBED');await close('embed');await sw(call);await sleep(1500);
 r=await share('TOP');ok('new share after source tab closed',good(r),JSON.stringify(r));
 // cancel
 await js(`s.getTracks().forEach(t=>t.stop());st='idle'`);await sleep(300);await click('#b');await picker();await pclick('#cancel').catch(()=>{});await sw(call);await sleep(700);st=await js('return window.st');ok('cancel',/NotAllowedError/.test(st),st);
 // embedded frame must not be hooked, nor open the picker by a forged message
 await open('callframe');const e=(await cmd('WebDriver:FindElement',{using:'css selector',value:'iframe'})).value;await cmd('WebDriver:SwitchToFrame',{element:Object.values(e)[0]});
 const before=(await handles()).length;
 const hooked=await js(`return !/native code/.test(navigator.mediaDevices.getDisplayMedia.toString())`);
 await js(`b.onclick=()=>window.postMessage({tabAudioShare:'${VER}',dir:'to-bg',payload:{type:'open-picker',requestId:'x'}},'*')`);await click('#b');await sleep(1500);
 ok('embedded frame cannot open the picker',!hooked&&(await handles()).length===before,'hooked='+hooked);
}catch(e){if(e.message!=='part done'){console.log('HARNESS ERROR',e.message);fail++}}
await cmd('Marionette:Quit',{flags:['eForceQuit']}).catch(()=>{});await sleep(1000);fx.kill();srv.close();srv2.close();sock.destroy();
console.log(fail?`FAILED ${fail}`:'ALL PASS');if(fail)fs.writeFileSync(path.join(os.tmpdir(),'tas-'+PART+'.log'),log);fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:300});process.exit(fail?1:0);

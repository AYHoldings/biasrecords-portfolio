'use strict';
const $=id=>document.getElementById(id);
const TOYS=[
 {id:'ambient',name:'Ambient',color:'#78e2cb',icon:'◉'},
 {id:'gravity',name:'Gravity',color:'#ffd08c',icon:'↓'},
 {id:'echo',name:'Echo',color:'#d9abff',icon:'≋'},
 {id:'orbit',name:'Orbit',color:'#9abaff',icon:'◎'},
 {id:'rain',name:'Rain',color:'#8ad5ff',icon:'⋱'}
];
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
let tempo=90,selected='ambient',ac=null,masterGain=null,limiter=null,masterMeter=null,reverb=null,delay=null,feedback=null,recordBlob=null,objectUrl=null,recordStarted=0,audioState='idle';
let recordState='idle',recordJob=null,captureModule=null;
let tracks={},frames={},remotes=new Map(),ui={},master={level:72,mute:false};
const params=new URLSearchParams(location.search),random=()=>window.crypto?.randomUUID?crypto.randomUUID():Math.random().toString(36).slice(2)+Date.now();
let session=params.get('session')||random();params.set('session',session);history.replaceState(null,'',location.pathname+'?'+params.toString()+(location.hash||'#ambient'));
// Mobile browsers may freeze the background studio tab; use the persistent in-page instruments instead.
const handheld=!!navigator.userAgentData?.mobile||/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
let bus=!handheld&&typeof BroadcastChannel!=='undefined'?new BroadcastChannel('biasrecords-studio:'+session):null;
$('remoteCount').hidden=!bus;
let noticeTimer;
function say(text){$('notice').textContent=text;const status=$('workspaceStatus');if(status)status.textContent=text;clearTimeout(noticeTimer)}
function settings(t){return {level:78,pan:0,low:0,mid:0,high:0,reverb:12,delay:5,mute:false,solo:false}}
for(const toy of TOYS)tracks[toy.id]={...settings(toy),toy};
function engine(id){try{return frames[id]?.contentWindow?.ToyEngine||null}catch{return null}}
function command(id,c,remote='mixer'){let e=engine(id);if(e)return e.command(c,remote)}
function context(){
 if(ac)return ac;
 const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error('Web Audio unavailable');
 ac=new AC();masterGain=ac.createGain();limiter=ac.createDynamicsCompressor();limiter.threshold.value=-15;limiter.knee.value=16;limiter.ratio.value=5;limiter.attack.value=.005;limiter.release.value=.22;masterMeter=ac.createAnalyser();masterMeter.fftSize=512;
 masterGain.connect(limiter).connect(masterMeter);masterMeter.connect(ac.destination);
 reverb=ac.createConvolver();let frames=Math.floor(ac.sampleRate*3),buffer=ac.createBuffer(2,frames,ac.sampleRate);
 for(let c=0;c<2;c++){let data=buffer.getChannelData(c);for(let i=0;i<frames;i++)data[i]=(Math.random()*2-1)*Math.pow(1-i/frames,3.3)*.6;}
 reverb.buffer=buffer;let verbReturn=ac.createGain();verbReturn.gain.value=.62;reverb.connect(verbReturn).connect(masterGain);
 delay=ac.createDelay(2);feedback=ac.createGain();feedback.gain.value=.31;let delayReturn=ac.createGain();delayReturn.gain.value=.4;delay.connect(feedback).connect(delay);delay.connect(delayReturn).connect(masterGain);
 for(let toy of TOYS){
  let t=tracks[toy.id];let input=ac.createGain(),low=ac.createBiquadFilter(),mid=ac.createBiquadFilter(),high=ac.createBiquadFilter(),pan=ac.createStereoPanner?ac.createStereoPanner():ac.createGain(),gain=ac.createGain(),meter=ac.createAnalyser(),rSend=ac.createGain(),dSend=ac.createGain();
  low.type='lowshelf';low.frequency.value=180;mid.type='peaking';mid.frequency.value=1000;mid.Q.value=.8;high.type='highshelf';high.frequency.value=4500;meter.fftSize=512;
  input.connect(low).connect(mid).connect(high).connect(pan).connect(gain).connect(meter);meter.connect(masterGain);gain.connect(rSend).connect(reverb);gain.connect(dSend).connect(delay);
  t.nodes={input,low,mid,high,pan,gain,meter,rSend,dSend};
 }
 ac.onstatechange=()=>{updateAudioUI();broadcast()};
 applyAll();return ac;
}
function updateAudioUI(){const playing=ac?.state==='running';$('audioStart').textContent=playing?'◉ AUDIO LIVE':'◉ START AUDIO';$('audioStart').classList.toggle('live',playing);$('audioStart').classList.toggle('primary',!playing);$('statusDot').classList.toggle('on',playing);$('statusText').textContent=playing?'AUDIO LIVE':'AUDIO OFFLINE';}
async function startAudio(report=true){
 try{context();if(ac.state!=='running')await ac.resume();if(ac.state!=='running')throw Error('suspended');audioState='running';updateAudioUI();broadcast();if(report)say('音声出力を開始。チャンネルを選んで演奏できます。');return true}catch(e){updateAudioUI();say('音声を開始できませんでした。START AUDIOを再度押してください。');return false;}
}
function input(id){context();return tracks[id].nodes.input}
function applyAll(){
 let solo=Object.values(tracks).some(t=>t.solo);
 if(ac){masterGain.gain.setTargetAtTime(master.mute?0:Math.pow(master.level/100,1.35),ac.currentTime,.03);delay.delayTime.setTargetAtTime(clamp(60/tempo*.75,.1,1.8),ac.currentTime,.06)}
 for(let t of Object.values(tracks)){const n=t.nodes;if(n&&ac){let now=ac.currentTime;n.gain.gain.setTargetAtTime(t.mute||(solo&&!t.solo)?0:Math.pow(t.level/100,1.35),now,.03);if(n.pan.pan)n.pan.pan.setTargetAtTime(t.pan/100,now,.04);n.low.gain.setTargetAtTime(t.low,now,.04);n.mid.gain.setTargetAtTime(t.mid,now,.04);n.high.gain.setTargetAtTime(t.high,now,.04);n.rSend.gain.setTargetAtTime(t.reverb/100*.9,now,.04);n.dSend.gain.setTargetAtTime(t.delay/100*.8,now,.04)}let u=ui[t.toy.id];if(u){u.mute.classList.toggle('muted',t.mute);u.solo.classList.toggle('soloed',t.solo);u.mute.setAttribute('aria-pressed',String(t.mute));u.solo.setAttribute('aria-pressed',String(t.solo));u.el.classList.toggle('suppressed',t.mute||solo&&!t.solo)}}
 if(ui.master){ui.master.mute.classList.toggle('muted',master.mute);ui.master.mute.setAttribute('aria-pressed',String(master.mute))}
}
function setTempo(value,source=null){
 let n=Number(value);if(!Number.isFinite(n))return;tempo=Math.round(clamp(n,40,160));$('bpm').value=tempo;applyAll();
 for(let toy of ['ambient','orbit'])if(toy!==source)engine(toy)?.setTempo(tempo);
 broadcast();
}
window.AudioToysStudio={context,input,startAudio,isRunning:()=>ac?.state==='running',setTempo};
function create(tag,cls,text){let el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el}
function btn(text,fn,cls='btn'){let b=create('button',cls,text);b.type='button';b.onclick=fn;return b}
function range(min,max,value,label){let i=create('input');i.type='range';i.min=min;i.max=max;i.value=value;i.setAttribute('aria-label',label);return i}
function remoteURL(id){return 'instrument.html?remote='+encodeURIComponent(session)+'&toy='+encodeURIComponent(id)+'&v=20261221-sametab1#'+id}
function strip(toy,idx){
 const main=toy.id==='master',t=main?master:tracks[toy.id],el=create('section','strip'+(main?' master-strip':''));el.style.setProperty('--ch',toy.color);el.setAttribute('aria-label',toy.name+' channel');
 let u={el,slider:{},values:{}};ui[toy.id]=u;let head=create('div','strip-head');head.append(create('span','strip-icon',toy.icon));let name=create(main?'span':'button','strip-name',toy.name);if(!main)name.onclick=()=>selectToy(toy.id);head.append(name,create('span','strip-num',main?'L/R':String(idx+1).padStart(2,'0')));el.append(head);
 if(!main){
  u.state=create('span','track-state','LOADING');el.append(u.state);
  let transport=create('div','channel-transport');u.play=btn('▶ PLAY',()=>playChannel(toy.id),'');u.play.setAttribute('aria-label',toy.name+' Play');u.stop=btn('■ STOP',()=>stopChannel(toy.id),'');u.stop.setAttribute('aria-label',toy.name+' Stop');transport.append(u.play,u.stop);el.append(transport);
 }
 let area=create('div','level-area'),meters=create('div','meters');u.meters=[];for(let j=0;j<2;j++){let track=create('div','meter-track'),meter=create('div','meter');u.meters.push(meter);track.append(meter);meters.append(track)}
 let fader=range(0,100,t.level,toy.name+' volume');fader.className='fader';u.slider.level=fader;let scale=create('div','scale');scale.title='RMS dBFS（メーター）';scale.setAttribute('aria-label','RMS dBFS meter scale');for(let v of ['0','−20','−40','−60'])scale.append(create('span','',v));area.append(meters,scale,fader);el.append(area);
 let read=create('div','level-read'),out=create('output','',String(t.level));u.values.level=out;read.append(create('span','','LEVEL %'),out);el.append(read);
 fader.oninput=()=>{t.level=Number(fader.value);out.textContent=t.level;applyAll()};
 let sw=create('div','switches');u.mute=btn('MUTE',()=>{t.mute=!t.mute;applyAll()},'');sw.append(u.mute);if(!main){u.solo=btn('SOLO',()=>{t.solo=!t.solo;applyAll()},'');sw.append(u.solo)}el.append(sw);
 if(main){let sum=create('div','master-summary');sum.innerHTML='STEREO OUT<br>Master compressor<br>Recording bus';el.append(sum)}
 else {
  let control=create('div','strip-controls');
  for(const [key,label,min,max] of [['pan','PAN',-100,100],['low','LOW',-12,12],['mid','MID',-12,12],['high','HIGH',-12,12],['reverb','REV',0,100],['delay','DLY',0,100]]){
   let row=create('div','strip-control'),lab=create('label','',label),i=range(min,max,t[key],toy.name+' '+label),o=create('output','',format(key,t[key]));u.slider[key]=i;u.values[key]=o;i.id='ch-'+toy.id+'-'+key;lab.htmlFor=i.id;if(key==='pan'&&!(window.AudioContext||window.webkitAudioContext)?.prototype?.createStereoPanner){i.disabled=true;i.title='このブラウザではステレオパン非対応';}
   i.oninput=()=>{t[key]=Number(i.value);o.textContent=format(key,t[key]);applyAll()};row.append(lab,i,o);control.append(row)
  }
  el.append(control);let open=btn('楽器を開く',()=>{selectToy(toy.id);window.scrollTo(0,0)},'btn remote-open');open.setAttribute('aria-label',toy.name+' 楽器を開く');el.append(open);
 }return el;
}
function format(key,v){if(key==='pan')return v===0?'C':v<0?'L'+(-v):'R'+v;if(['low','mid','high'].includes(key))return v>0?'+'+v:String(v);return String(v)}
function renderStripValues(){for(let toy of [...TOYS,{id:'master'}]){let t=toy.id==='master'?master:tracks[toy.id],u=ui[toy.id];for(const [k,v] of Object.entries(u.slider)){v.value=t[k];u.values[k].textContent=format(k,t[k])}}applyAll()}
for(let [i,toy] of TOYS.entries())$('channels').append(strip(toy,i));
$('channels').append(strip({id:'master',name:'Master',color:'#9ae9ac',icon:'▥'},5));
for(let toy of TOYS){
 let f=create('iframe');f.src='instrument.html?embedded=1&toy='+toy.id+'&v=20261221-sametab1#'+toy.id;f.title=toy.name+' instrument';f.allow='microphone';f.loading='eager';f.onload=()=>{engine(toy.id)?.setTempo(tempo);updatePlaybackUI();broadcast()};frames[toy.id]=f;$('frames').append(f);
 addNav(toy);
}
addNav({id:'mixer',name:'Mixer',color:'#9ae9ac',icon:'▥'});
function addNav(toy){let b=btn('',()=>selectToy(toy.id),'');b.dataset.toy=toy.id;b.style.setProperty('--ch',toy.color);b.append(create('span','nav-icon',toy.icon),create('span','nav-text',toy.name));let dot=create('i','playing-dot');dot.setAttribute('aria-hidden','true');b.append(dot);$('editorNav').append(b)}
function selectToy(id,route=true){
 if(id!=='mixer'&&!frames[id])id='ambient';selected=id;let isMix=id==='mixer';
 $('mixerView').hidden=!isMix;$('instrumentView').classList.toggle('active',!isMix);$('instrumentView').inert=isMix;$('instrumentView').setAttribute('aria-hidden',String(isMix));
 for(let toy of TOYS){let on=id===toy.id;frames[toy.id].classList.toggle('on',on);frames[toy.id].setAttribute('aria-hidden',String(!on));frames[toy.id].tabIndex=on?0:-1;ui[toy.id].el.classList.toggle('selected',on)}
 for(let b of $('editorNav').children){let on=b.dataset.toy===id;b.classList.toggle('active',on);b.setAttribute('aria-current',on?'page':'false')}
 if(!isMix){let toy=TOYS.find(t=>t.id===id);$('instrumentView').style.setProperty('--current',toy.color);$('editorName').textContent=toy.name;let pop=$('popout');if(bus){pop.textContent='別タブ操作';pop.title='ミキサーのタブが開いた状態で利用';pop.href=remoteURL(id);pop.target='_blank';pop.onclick=null}else{pop.textContent='MIXER';pop.title='同じ画面のミキサーへ戻る';pop.href='#mixer';pop.removeAttribute('target');pop.onclick=e=>{e.preventDefault();selectToy('mixer');window.scrollTo(0,0)}}}
 if(route&&location.hash!=='#'+id)history.pushState(null,'','#'+id);
 updatePlaybackUI();
}
function updatePlaybackUI(){
 let count=0,ready=0;
 for(let toy of TOYS){const st=engine(toy.id)?.getState(),live=!!st?.running,u=ui[toy.id],b=$('editorNav').querySelector('[data-toy="'+toy.id+'"]');if(live)count++;if(st)ready++;
  if(b){b.classList.toggle('playing',live);b.setAttribute('aria-label',toy.name+(live?' (playing)':' (stopped)'))}
  if(u.state){u.state.textContent=st?.playback||'LOADING';u.state.classList.toggle('live',live);u.play.disabled=!st;u.stop.disabled=!st;u.play.classList.toggle('playing',live)}
 }
 $('play').disabled=ready!==TOYS.length;$('sync').disabled=ready!==TOYS.length;$('playingCount').textContent=count+' / 5 PLAYING';$('editorNav').querySelector('[data-toy=mixer]')?.classList.toggle('playing',count>0);
 if(selected!=='mixer'){const st=engine(selected)?.getState();$('instrumentState').textContent=st?.playback||'LOADING';$('instrumentState').classList.toggle('live',!!st?.running);$('toyPlay').disabled=!st;$('toyStop').disabled=!st;$('toyPlay').classList.toggle('is-playing',!!st?.running)}
}
let initial=location.hash.slice(1);selectToy(initial==='mixer'||frames[initial]?initial:'ambient',false);
window.addEventListener('hashchange',()=>selectToy(location.hash.slice(1),false));window.addEventListener('popstate',()=>selectToy(location.hash.slice(1),false));$('home').onclick=()=>selectToy('ambient');
async function playChannel(id){if(!engine(id))return;if(!await startAudio(false))return;await command(id,{type:'play'});updatePlaybackUI();broadcast()}
function stopChannel(id){command(id,{type:'stop'});updatePlaybackUI();broadcast()}
$('audioStart').onclick=()=>startAudio(true);
$('bpm').onchange=()=>setTempo($('bpm').value);
$('toyPlay').onclick=()=>playChannel(selected);
$('toyStop').onclick=()=>stopChannel(selected);
$('play').onclick=async()=>{if(!await startAudio(false))return;await Promise.all(TOYS.map(toy=>command(toy.id,{type:'play'})));say('PLAY ALL：Echoはマイクを起動せずDEMOを再生。個別にSTOP／MUTEできます。');updatePlaybackUI();broadcast()};
function stopAll(){for(const toy of TOYS)command(toy.id,{type:'stop'});say('すべての楽器を停止しました。録音ループは保持されます。');updatePlaybackUI();broadcast()}
$('stop').onclick=$('quickStop').onclick=stopAll;
$('sync').onclick=()=>{command('ambient',{type:'sync'});command('orbit',{type:'sync'});say('Ambientのループ／自動演奏とOrbitの位相をリセット。');broadcast()};
setInterval(updatePlaybackUI,250);
function snapshot(){let toys={};for(let t of TOYS){let e=engine(t.id);if(e)toys[t.id]=e.getState(true)}return{kind:'state',audio:ac?.state==='running',tempo,toys}}
function broadcast(){if(bus)try{bus.postMessage(snapshot())}catch{}}
if(bus){
 bus.onmessage=async e=>{
  let a=e.data;if(a?.kind!=='command'||!tracks[a.toy]||typeof a.remote!=='string'||!a.command)return;let c=a.command;remotes.set(a.remote,{time:Date.now(),toy:a.toy});
  if(c.type==='gone'){command(a.toy,{type:'gone'},a.remote);remotes.delete(a.remote);broadcast();return}
  if(c.type==='hello'){broadcast();return}
  if(c.type==='selectMic'){selectToy('echo');say('マイクはミキサー本体のEcho画面でSTART MICを押してください。');broadcast();return}
  if(c.type==='setting'&&c.key==='bpm'&&(a.toy==='ambient'||a.toy==='orbit')){setTempo(c.value);return}
  if(c.type!=='setting'&&c.type!=='planet'&&c.type!=='tilt'&&c.type!=='clear'&&c.type!=='up'&&c.type!=='move'&&c.type!=='stop'&&ac?.state!=='running'){say('リモートで演奏するにはミキサーのSTART AUDIOを押してください。');broadcast();return}
  await command(a.toy,c,a.remote);if(c.type!=='move'&&c.type!=='tilt'){updatePlaybackUI();broadcast();}
 };
 window.addEventListener('pageshow',broadcast);document.addEventListener('visibilitychange',()=>{if(!document.hidden)broadcast();});
 setInterval(()=>{let now=Date.now();for(let [key,r] of remotes){if(now-r.time>12000){command(r.toy,{type:'gone'},key);remotes.delete(key)}}$('remoteCount').textContent=remotes.size+' REMOTE'+(remotes.size===1?'':'S');broadcast()},500);
}
function pack(){let strips={};for(let t of TOYS){let o=tracks[t.id];strips[t.id]={level:o.level,pan:o.pan,low:o.low,mid:o.mid,high:o.high,reverb:o.reverb,delay:o.delay,mute:o.mute,solo:o.solo}}return{v:1,tempo,master:{level:master.level,mute:master.mute},strips,toys:Object.fromEntries(TOYS.map(t=>{let q=engine(t.id)?.getState();return [t.id,q?{settings:q.settings,planets:q.planets}:null]}))}}
function presetKey(){return 'biasrecords-audio-toys-studio:preset:'+$('slot').value}
$('save').onclick=()=>{try{localStorage.setItem(presetKey(),JSON.stringify(pack()));say('プリセット '+$('slot').value+' に音色・ミックス設定を保存。ループ／録音ファイルは含みません。')}catch{say('このブラウザではプリセットを保存できません。')}};
$('load').onclick=()=>{try{let s=localStorage.getItem(presetKey());if(!s){say('プリセット '+$('slot').value+' は未保存です。');return}let p=JSON.parse(s);if(p.v!==1)throw Error();for(let t of TOYS){let o=tracks[t.id],x=p.strips[t.id];if(!x)continue;for(let key of ['level','pan','low','mid','high','reverb','delay']){let bounds=key==='pan'?[-100,100]:['low','mid','high'].includes(key)?[-12,12]:[0,100];if(Number.isFinite(x[key]))o[key]=clamp(x[key],...bounds)}o.mute=!!x.mute;o.solo=!!x.solo;engine(t.id)?.applyPreset(p.toys[t.id])}master.level=clamp(Number(p.master.level)||0,0,100);master.mute=!!p.master.mute;setTempo(p.tempo);renderStripValues();say('プリセット '+$('slot').value+' の設定を読み込みました。');broadcast()}catch{say('プリセットを読み込めませんでした。')}};
function meterLevel(analyser){if(!analyser)return 0;let buf=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(buf);let sum=0;for(let n of buf)sum+=n*n;let rms=Math.sqrt(sum/buf.length),db=20*Math.log10(Math.max(.000001,rms));return clamp((db+60)/60*100,0,100)}
// Stereo meter each track from independent split channels; output meter fallback mono if unsupported.
function drawMeters(){if(ac?.state==='running'){
 for(let toy of TOYS){let t=tracks[toy.id],n=t.nodes;if(!n.stereo&&ac.createChannelSplitter){let splitter=ac.createChannelSplitter(2),l=ac.createAnalyser(),r=ac.createAnalyser();l.fftSize=r.fftSize=512;n.gain.connect(splitter);splitter.connect(l,0);splitter.connect(r,1);n.stereo=[l,r]}let u=ui[toy.id];if(n.stereo)u.meters.forEach((m,i)=>m.style.height=meterLevel(n.stereo[i])+'%');else{let a=meterLevel(n.meter);u.meters.forEach(m=>m.style.height=a+'%')}}
 if(!master.stereo&&ac.createChannelSplitter){let splitter=ac.createChannelSplitter(2),l=ac.createAnalyser(),r=ac.createAnalyser();l.fftSize=r.fftSize=512;masterMeter.connect(splitter);splitter.connect(l,0);splitter.connect(r,1);master.stereo=[l,r]}
 let u=ui.master;if(master.stereo)u.meters.forEach((m,i)=>m.style.height=meterLevel(master.stereo[i])+'%');else{let a=meterLevel(masterMeter);u.meters.forEach(m=>m.style.height=a+'%')}
 }else for(let u of Object.values(ui))u.meters.forEach(m=>m.style.height='0%');
 if(recordState==='recording'){let sec=Math.floor((Date.now()-recordStarted)/1000);$('record').textContent='■ STOP '+Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')}
 requestAnimationFrame(drawMeters)
}
requestAnimationFrame(drawMeters);
// Capture PCM from the actual stereo master (after the compressor), then encode MP3
// in a worker. The existing playback graph is not changed.
const recordingSupported=!!(window.AudioWorkletNode&&window.Worker&&(window.AudioContext||window.webkitAudioContext));
function disconnectCapture(job){
 if(job.node){try{masterMeter.disconnect(job.node)}catch{}try{job.node.disconnect()}catch{}try{job.node.port.close()}catch{}job.node=null;}
}
function cleanupRecord(job){
 clearTimeout(job.timer);disconnectCapture(job);
 if(job.worker){job.worker.terminate();job.worker=null;}
}
function resetRecordUI(){
 recordState='idle';$('record').disabled=!recordingSupported;$('record').textContent=recordingSupported?'● RECORD MIX':'RECORD MIX 非対応';
 $('record').classList.remove('on');$('download').disabled=!recordBlob?.size;
}
function failRecord(job,message){
 if(recordJob!==job)return;cleanupRecord(job);recordJob=null;resetRecordUI();say(message);
}
function finishRecord(job,blob){
 if(recordJob!==job)return;
 if(!(blob instanceof Blob)||!blob.size||blob.type!=='audio/mpeg'){failRecord(job,'MP3録音データを作成できませんでした。');return;}
 cleanupRecord(job);recordJob=null;
 if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null;}
 recordBlob=blob;resetRecordUI();say('MP3録音完了。SAVE MP3から保存できます。');
}
if(!recordingSupported){resetRecordUI();$('record').title='このブラウザではステレオMP3録音を利用できません';}
async function startRecording(){
 if(!recordingSupported||recordState!=='idle')return;
 const job={node:null,worker:null,timer:null};recordJob=job;recordState='starting';
 $('record').disabled=true;$('download').disabled=true;$('record').textContent='MP3 準備中…';
 try{
  if(!await startAudio(false))throw Error('Audio not started');
  if(!ac.audioWorklet)throw Error('AudioWorklet unavailable');
  if(!captureModule)captureModule=ac.audioWorklet.addModule('mp3-capture.js?v=1').catch(e=>{captureModule=null;throw e;});
  await captureModule;
  if(recordJob!==job)return;
  job.worker=new Worker('mp3-encoder-worker.js?v=1');
  job.timer=setTimeout(()=>failRecord(job,'MP3の準備に失敗しました。再度RECORD MIXを押してください。'),12000);
  job.worker.onerror=()=>failRecord(job,'MP3エンコーダーでエラーが発生しました。');
  job.worker.onmessage=({data})=>{
   if(recordJob!==job)return;
   if(data.type==='error'){failRecord(job,'MP3録音に失敗しました。もう一度お試しください。');return;}
   if(data.type==='complete'){finishRecord(job,data.blob);return;}
   if(data.type!=='ready'||recordState!=='starting')return;
   clearTimeout(job.timer);
   try {
    job.node=new AudioWorkletNode(ac,'studio-mp3-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',channelInterpretation:'speakers'});
    job.node.onprocessorerror=()=>failRecord(job,'音声の取り込みに失敗しました。');
    job.node.port.onmessage=({data})=>{
     if(recordJob!==job)return;
     if(data.type==='pcm')job.worker.postMessage(data,[data.left.buffer,data.right.buffer]);
     else if(data.type==='end'){disconnectCapture(job);job.worker.postMessage({type:'finish'});}
    };
    masterMeter.connect(job.node);job.node.connect(ac.destination);
    recordState='recording';recordStarted=Date.now();$('record').disabled=false;$('record').textContent='■ STOP 0:00';$('record').classList.add('on');
    say('ステレオ・マスターをMP3 '+data.bitrate+' kbpsで録音中。');
   }catch(e){failRecord(job,'MP3録音を開始できませんでした。');}
  };
  job.worker.postMessage({type:'init',sampleRate:ac.sampleRate});
 }catch(e){failRecord(job,'このブラウザではMP3録音を開始できませんでした。');}
}
function stopRecording(){
 const job=recordJob;if(!job||recordState!=='recording')return;
 recordState='stopping';$('record').disabled=true;$('record').textContent='MP3 変換中…';say('MP3ファイルを仕上げています。');
 job.timer=setTimeout(()=>failRecord(job,'MP3録音の仕上げに失敗しました。'),30000);
 try{job.node.port.postMessage({type:'stop'});}catch(e){failRecord(job,'MP3録音を停止できませんでした。');}
}
$('record').onclick=()=>{if(recordState==='recording')stopRecording();else if(recordState==='idle')startRecording();};
$('download').onclick=()=>{
 if(!recordBlob?.size||recordState!=='idle')return;
 if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=URL.createObjectURL(recordBlob);
 let a=create('a');a.href=objectUrl;a.download='biasRecords_AudioToys_'+new Date().toISOString().replace(/[:.]/g,'-')+'.mp3';document.body.append(a);a.click();a.remove();
 say('MP3ファイルのダウンロードを開始しました。');
};
window.addEventListener('pagehide',()=>{
 Object.keys(frames).forEach(id=>command(id,{type:'stop'}));
 if(recordJob){cleanupRecord(recordJob);recordJob=null;resetRecordUI();}
 if(ac)ac.suspend();
});

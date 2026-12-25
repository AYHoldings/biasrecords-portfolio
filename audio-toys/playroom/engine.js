'use strict';
const $=id=>document.getElementById(id), canvas=$('canvas'), g=canvas.getContext('2d');
const configs={
 ambient:{name:'Ambient',icon:'◉',type:'TOUCH SYNTHESIZER',sub:'Touch & drift',desc:'指で音を重ね、スワイプで音色を変える。',color:'#78e2cb',soft:'#173b36',bg:'#254b4c',hint:'TOUCH THE FIELD',hint2:'最大4音・5本目からキック / Touch or drag',foot:'X = PITCH　 Y = TIMBRE'},
 gravity:{name:'Gravity',icon:'↓',type:'PHYSICS INSTRUMENT',sub:'Drop & bounce',desc:'音の粒を落とす。跳ね返るたびに旋律が生まれる。',color:'#ffd08c',soft:'#46351e',bg:'#58423e',hint:'DROP A PARTICLE',hint2:'タップして落とす / Tap anywhere',foot:'POSITION = PITCH　 IMPACT = VELOCITY'},
 echo:{name:'Echo',icon:'≋',type:'VOICE TRANSFORMER',sub:'Speak & decay',desc:'マイクまたは音声ファイルを残響で加工。録音はミキサーのRECORD MIX。',color:'#d9abff',soft:'#39294c',bg:'#4d3e60',hint:'LISTEN TO THE SPACE',hint2:'MIC FX / LOAD AUDIO / DEMO',foot:'MIC / FILE INPUT　 ·　 WET SIGNAL ONLY'},
 orbit:{name:'Orbit',icon:'◎',type:'ORBITAL SEQUENCER',sub:'Space & rhythm',desc:'惑星を走らせる。異なる周期がポリリズムを作る。',color:'#9abaff',soft:'#253b61',bg:'#344568',hint:'START THE ORBITS',hint2:'軌道をタップして惑星の位置を変更',foot:'ONE REVOLUTION = ONE NOTE'},
 rain:{name:'Rain',icon:'⋱',type:'GENERATIVE SOUND FIELD',sub:'Fall & bloom',desc:'雨粒の音と、重なり合う波紋から生まれる音の粒。雨量を変えて景色を聴く。',color:'#8ad5ff',soft:'#193d52',bg:'#324d66',hint:'MAKE IT RAIN',hint2:'タップで雫を追加 / Tap or start rain',foot:'X = PITCH / PAN　 ·　 RIPPLE INTERFERENCE'}
};
const params=new URLSearchParams(location.search);
const embedded=params.get('embedded')==='1' && window.parent!==window && !!window.parent.AudioToysStudio;
const studio=embedded?window.parent.AudioToysStudio:null;
const remoteId=!embedded?params.get('remote'):null;
const remoteKey=remoteId?'at-'+Math.random().toString(36).slice(2):null;
let remoteBus=null,remoteLive=false,remoteAudio=false,remoteLast=0,remoteMicActive=false,remoteSnapshot='',remoteRunning=false,remotePlayback='STOPPED',remoteRecordProgress=0,remoteVoiceCount=0,remoteEditUntil=0,remoteRenderPending=false,remoteVisual=null;
if(embedded)document.body.classList.add('embedded');
if(remoteId){document.body.classList.add('remote');document.querySelector('header .brand')?.removeAttribute('href');}
let mode='ambient',W=1,H=1,dpr=1,active=false,muted=false,started=false;
let ac,master,compressor,wet,convolver,delay,feedback,delayMix;
const held=new Map(),touchPositions=new Map(),particles=[],balls=[],drops=[],ripples=[];
const pitchClass=[0,2,4,7,9],freq=n=>440*2**((n-69)/12);
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const scaleNote=(x,root=48,octs=3)=>{const k=clamp(Math.floor(x*(pitchClass.length*octs)),0,pitchClass.length*octs-1);return root+pitchClass[k%5]+12*Math.floor(k/5)};
let settings={ambient:{tone:'AIR',filter:65,bars:8,bpm:80},gravity:{gravity:54,bounce:68,rate:42,tone:'GLASS'},echo:{space:72,delay:55,feedback:45},orbit:{bpm:90,tone:'PLUCK'},rain:{density:45,root:'C',tone:'DROPS',interference:65}};
let mic=null,micSource=null,micAnalyser=null,micData=null,micPending=false,micGeneration=0,echoDemo=false,lastDemo=0,echoEnergy=0,demoIndex=0;
let echoFileBuffer=null,echoFileName='',echoFileSource=null,echoFileGain=null,echoFileAnalyser=null,echoFileData=null,echoFileLoop=true,echoFileLoading=false,echoFileGeneration=0,echoInput='demo';
const rainGrains=new Set(),rainGrainBuffers=new Map(),rainPairs=new Map(),rainSparks=[];
let rainRippleSerial=0,rainNextGrain=0;
const rainGrainWindow=Float32Array.from({length:64},(_,i)=>Math.sin(Math.PI*i/63)**2);
let orbitRunning=false,rainRunning=false,rainTimer=0,ambientAuto=false,gravityAuto=false,ambientStep=0,ambientNext=0,gravityTimer=0,autoVoices=[],playGeneration=0,tiltEnabled=false,tiltPending=false,tiltTimer=0,tilt=0; let previous=performance.now(), now=previous;
let recordState='idle',recordEvents=[],recordStart=0,recordTime=0,recordBpm=80,remoteRecorded=false,loopStart=0,loopCursor=0,loopVoices=new Map(),recordButton=null;
const planetNotes=[48,55,62,69,72]; const planetBeats=[2,3,4,5,7]; const planets=planetBeats.map((beats,i)=>({beats,phase: i*0.16,flash:0,enabled:true,idx:i}));
function say(msg=''){ $('message').textContent=msg; }
function initAudio(){
 if(ac)return true;
 const AudioContext=window.AudioContext||window.webkitAudioContext;
 if(!AudioContext){say('このブラウザは Web Audio API に対応していません。');return false;}
 ac=embedded?studio.context():new AudioContext();master=ac.createGain();master.gain.value=embedded?.8:Number($('volume').value)/100*.65;
 if(embedded){master.connect(studio.input(mode))}else{compressor=ac.createDynamicsCompressor();compressor.threshold.value=-16;compressor.knee.value=18;compressor.ratio.value=4;master.connect(compressor).connect(ac.destination);}
 convolver=ac.createConvolver();let len=Math.floor(ac.sampleRate*3.5),impulse=ac.createBuffer(2,len,ac.sampleRate);for(let ch=0;ch<2;ch++){let a=impulse.getChannelData(ch);for(let i=0;i<len;i++)a[i]=(Math.random()*2-1)*Math.pow(1-i/len,3.4)*.82;}convolver.buffer=impulse;wet=ac.createGain();wet.gain.value=.32;convolver.connect(wet).connect(master);
 delay=ac.createDelay(1.8);delay.delayTime.value=.48;feedback=ac.createGain();feedback.gain.value=.33;delayMix=ac.createGain();delayMix.gain.value=.27;delay.connect(feedback).connect(delay);delay.connect(delayMix).connect(master);delay.connect(convolver);
 return true;
}
async function unlock(){if(remoteId){active=remoteLive&&remoteAudio;updateStatus();if(!active)say('ミキサータブを開き、START AUDIOを押してください。');return active}try{if(!initAudio())return false;if(embedded){await studio.startAudio(false)}else if(ac.state!=='running') await ac.resume();if(ac.state!=='running')throw Error('Audio is suspended');active=true;updateStatus();return true;}catch(e){say('音声を開始できませんでした。SOUND ONをタップして再試行してください。');return false;}}
function updateStatus(){if(embedded)active=studio.isRunning();if(remoteId)active=remoteAudio&&remoteLive;let play=active&&!muted;$('soundText').textContent=play?'MUTE':muted?'UNMUTE':'SOUND ON';$('sound').setAttribute('aria-label',play?'ミュート':'音声を開始');$('sound').classList.toggle('on',play);$('status').textContent=remoteId?(!remoteLive?'CONNECTING':!remoteAudio?'AUDIO OFF':remotePlayback):(play?'AUDIO LIVE':'READY');$('statusDot').classList.toggle('on',remoteId?play&&remoteRunning:play);}
function setMaster(){if(ac)master.gain.setTargetAtTime(muted?0:Number($('volume').value)/100*.65,ac.currentTime,.03);}
$('sound').onclick=async()=>{if(remoteId){sendRemote({type:'hello'});return}if(!active){await unlock();muted=false;}else muted=!muted;setMaster();updateStatus();};
$('volume').oninput=setMaster;
function audioReady(){return ac&&ac.state==='running';}
function note(midi,amp=.22,length=.9,tone='GLASS',pan=0,delayAmount=.2){
 if(!audioReady())return;
 let t=ac.currentTime,o=ac.createOscillator(),o2=ac.createOscillator(),a=ac.createGain(),f=ac.createBiquadFilter(),p=ac.createStereoPanner?ac.createStereoPanner():ac.createGain(),s=ac.createGain();
 o.type=tone==='WARM'?'triangle':tone==='PLUCK'?'triangle':'sine';o.frequency.value=freq(midi);o2.type='sine';o2.frequency.value=freq(midi)*(tone==='BELL'?2.76:2.01);s.gain.value=tone==='DROPS'?.12:tone==='BELL'?.22:.13;
 f.type='lowpass';f.frequency.value=tone==='WARM'?1800:6800;
 a.gain.setValueAtTime(.0001,t);a.gain.exponentialRampToValueAtTime(Math.max(.001,amp),t+.018);a.gain.exponentialRampToValueAtTime(.0001,t+length);
 if(p.pan)p.pan.value=clamp(pan,-1,1);o.connect(f);o2.connect(s).connect(f);f.connect(a).connect(p);p.connect(master);p.connect(convolver);if(delayAmount>.1)p.connect(delay);o.start(t);o2.start(t);o.stop(t+length+.03);o2.stop(t+length+.03);
 o.onended=()=>{o.disconnect();o2.disconnect();s.disconnect();f.disconnect();a.disconnect();p.disconnect()};
}
function kick(){
 if(!audioReady())return;let t=ac.currentTime,o=ac.createOscillator(),a=ac.createGain();o.frequency.setValueAtTime(130,t);o.frequency.exponentialRampToValueAtTime(43,t+.13);a.gain.setValueAtTime(.001,t);a.gain.exponentialRampToValueAtTime(.34,t+.007);a.gain.exponentialRampToValueAtTime(.001,t+.35);o.connect(a).connect(master);o.start(t);o.stop(t+.38);o.onended=()=>{o.disconnect();a.disconnect()}
}
function ambientVoice(x,y){
 if(!audioReady())return null;
 let t=ac.currentTime, tone=settings.ambient.tone,o=ac.createOscillator(),o2=ac.createOscillator(),mix=ac.createGain(),a=ac.createGain(),f=ac.createBiquadFilter(),p=ac.createStereoPanner?ac.createStereoPanner():ac.createGain(),v={o,o2,mix,a,f,p,x,y};
 let n=scaleNote(x,45,3);o.type=tone==='AIR'?'sine':tone==='WARM'?'triangle':'sawtooth';o2.type=tone==='GLASS'?'sine':'triangle';o.frequency.value=freq(n);o2.frequency.value=freq(n)*(tone==='GLASS'?2:1.005);mix.gain.value=tone==='GLASS'?.20:.12;
 f.type='lowpass';f.Q.value=tone==='GLASS'?2:.6;f.frequency.value=filterFor(y);a.gain.value=.0001;a.gain.exponentialRampToValueAtTime(.115,t+.32);if(p.pan)p.pan.value=(x-.5)*1.5;
 o.connect(f);o2.connect(mix).connect(f);f.connect(a).connect(p);p.connect(master);p.connect(convolver);p.connect(delay);o.start();o2.start();return v;
}
function filterFor(y){return clamp(180+(1-y)*4200+(settings.ambient.filter-50)*35+tilt*20,100,9000)}
function moveVoice(v,x,y){if(!v||!audioReady())return;let t=ac.currentTime,n=scaleNote(x,45,3);v.x=x;v.y=y;v.o.frequency.setTargetAtTime(freq(n),t,.1);v.o2.frequency.setTargetAtTime(freq(n)*(settings.ambient.tone==='GLASS'?2:1.005),t,.1);v.f.frequency.setTargetAtTime(filterFor(y),t,.07);if(v.p.pan)v.p.pan.setTargetAtTime((x-.5)*1.5,t,.1);}
function release(v){if(!v||!ac)return;try{let t=ac.currentTime;v.a.gain.cancelScheduledValues(t);v.a.gain.setTargetAtTime(.0001,t,.22);v.o.stop(t+1.1);v.o2.stop(t+1.1);v.o.onended=()=>{v.o.disconnect();v.o2.disconnect();v.mix.disconnect();v.f.disconnect();v.a.disconnect();v.p.disconnect()}}catch{}}
function stopHeld(){held.forEach(release);held.clear();touchPositions.clear();loopVoices.forEach(release);loopVoices.clear();}
function clearToy(reset=true){playGeneration++;micGeneration++;stopAuto();gravityAuto=false;stopHeld();stopRainGrains();stopEchoFile(true);stopMic();echoDemo=false;echoInput='demo';orbitRunning=false;rainRunning=false;balls.length=drops.length=ripples.length=particles.length=0;recordState='idle';recordEvents=[];loopCursor=0;tilt=0;started=false;planets.forEach((p,i)=>{p.phase=i*.16;p.flash=0;if(reset)p.enabled=true});$('hint').style.opacity=.8;say('');if(reset){renderControls();updateStage();}}
function setMode(key){if((embedded||remoteId)&&configs[params.get('toy')])key=params.get('toy');if(!configs[key])key='ambient';if(key!==mode)clearToy(false);mode=key;let a=configs[key];document.documentElement.style.setProperty('--accent',a.color);document.documentElement.style.setProperty('--soft',a.soft);document.body.dataset.toy=key;$('name').textContent=a.name;$('series').textContent=a.type;$('description').textContent=a.desc;$('hint').innerHTML=a.hint+'<small>'+(remoteId&&key==='echo'?'MIC / FILEはSTUDIOで操作':a.hint2)+'</small>';$('stageFoot').textContent=a.foot;$('hint').style.opacity=started?0:.8;document.querySelectorAll('.tab').forEach(t=>{let current=t.dataset.mode===key;t.classList.toggle('active',current);t.setAttribute('aria-current',current?'page':'false')});renderControls();updateStage();if(location.hash!=='#'+key)history.replaceState(null,'','#'+key);}
Object.entries(configs).forEach(([key,c])=>{let b=document.createElement('button');b.className='tab';b.dataset.mode=key;b.innerHTML='<span class="symbol">'+c.icon+'</span><span><strong>'+c.name+'</strong><small>'+c.sub+'</small></span>';b.onclick=()=>setMode(key);$('nav').append(b)});
function control(label,wide=false){let d=document.createElement('div');d.className='control'+(wide?' wide':'');if(label){let l=document.createElement('span');l.className='label';l.textContent=label;d.append(l)}$('controls').append(d);return d}
function slider(label,key,min,max,suffix='',fn){let d=control(label),i=document.createElement('input'),v=document.createElement('span');i.type='range';i.min=min;i.max=max;i.value=settings[mode][key];i.setAttribute('aria-label',label);v.className='value';v.textContent=i.value+suffix;i.oninput=()=>{if(remoteId)remoteEditUntil=Date.now()+450;settings[mode][key]=Number(i.value);v.textContent=i.value+suffix;if(remoteId)sendRemote({type:'setting',key,value:Number(i.value)});else if(embedded&&key==='bpm')studio.setTempo(Number(i.value),mode);if(!remoteId)fn?.(Number(i.value));};d.append(i,v);}
function choices(label,key,options,wide=false,fn){let d=control(label,wide),s=document.createElement('div');s.className='seg';for(let option of options){let b=document.createElement('button');b.textContent=option;b.classList.toggle('selected',settings[mode][key]===option);b.onclick=()=>{settings[mode][key]=option;[...s.children].forEach(x=>x.classList.toggle('selected',x===b));if(remoteId)sendRemote({type:'setting',key,value:option});fn&&(!remoteId)&&fn(option);};s.append(b)}d.append(s);}
function action(label,fn,cls='',parent=null){let d=parent||control(''),b=document.createElement('button');b.className='action '+cls;b.textContent=label;b.onclick=fn;d.append(b);return b}
function renderControls(){
 $('controls').innerHTML='';recordButton=null;
 if(!embedded){
  let transport=control('',true);
  let playing=remoteId&&isPlaying();
  let playButton=action('▶ PLAY',()=>{if(remoteId){sendRemote({type:'play'});return}playToy()},(!remoteId||playing)?'primary':'',transport);
  let stopButton=action('■ STOP',()=>{if(remoteId){sendRemote({type:'stop'});return}stopToy()},remoteId&&!playing?'selected':'',transport);
  if(remoteId){playButton.setAttribute('aria-pressed',String(playing));stopButton.setAttribute('aria-pressed',String(!playing));}
 }
 if(mode==='ambient'){
  choices('TONE','tone',['AIR','WARM','GLASS'],true,refreshAmbientTone);
  slider('FILTER','filter',0,100,'%',()=>refreshAmbientFilter());
  choices('LOOP MAX','bars',[8,16],false);slider('BPM','bpm',40,160,'',()=>restartLoop());
  let d=control('');recordButton=action(recordState==='recording'?'■ FINISH REC':(recordEvents.length||remoteRecorded)?'● NEW LOOP':'● REC LOOP',recordToggle,recordState==='recording'?'danger':'',d);
  recordButton.title='演奏イベントの記録・ループ再生。音声ファイル録音はMixerのRECORD MIX。';
  if(typeof DeviceOrientationEvent!=='undefined'){let tiltButton=action(tiltPending?'TILT WAIT…':tiltEnabled?'TILT ON':'TILT',toggleTilt,tiltEnabled?'selected':'',d);tiltButton.disabled=tiltPending;tiltButton.setAttribute('aria-pressed',String(tiltEnabled));}
  let options=control('SOURCE',true);
  action('AUTO',()=>{if(remoteId)sendRemote({type:'auto'});else startAmbientAuto()},ambientAuto?'selected':'',options);
  let loop=action('LOOP',()=>{if(remoteId)sendRemote({type:'loop'});else resumeLoop()},recordState==='playing'?'selected':'',options);
  loop.disabled=!(recordEvents.length||remoteRecorded)&&recordState!=='recording';
  if(recordEvents.length||remoteRecorded)action('CLEAR LOOP',()=>{if(remoteId)sendRemote({type:'clearLoop'});else clearLoop()},'',options);
 }else if(mode==='gravity'){
  slider('GRAVITY','gravity',15,100,'%');slider('BOUNCE','bounce',20,90,'%');slider('AUTO RATE','rate',10,100,'%');choices('TONE','tone',['GLASS','WARM','BELL'],true);action('DROP 5',()=>{if(remoteId&&!sendRemote({type:'drop5'}))return;dropFive()});
 }else if(mode==='echo'){
  slider('SPACE','space',0,100,'%',applyEcho);slider('DELAY','delay',5,100,'%',applyEcho);slider('FEEDBACK','feedback',0,85,'%',applyEcho);
  let d=control('',true);
  if(remoteId){let label=document.createElement('span');label.className='label';label.textContent=remoteMicActive?'MIC FX ON · STUDIO':'MIC FX · STUDIO ONLY';label.title='マイクはミキサー本体のEchoで開始・停止します。';d.append(label);}
  else if(navigator.mediaDevices?.getUserMedia){let button=action(mic?'STOP MIC FX':micPending?'MIC WAIT…':'START MIC FX',toggleMic,mic?'selected':'primary',d);button.disabled=micPending;}
  else {let label=document.createElement('span');label.className='label';label.textContent='MIC NOT AVAILABLE';d.append(label);}
  action(echoDemo?'STOP DEMO':'DEMO',toggleDemo,echoDemo?'selected':'',d);
  if(remoteId){let label=document.createElement('span');label.className='label';label.textContent='FILE · STUDIO ONLY';d.append(label);}
  else{
   let f=control('FILE',true);f.style.flexWrap='wrap';f.style.flexBasis='100%';
   let picker=document.createElement('input');picker.type='file';picker.accept='audio/*,.wav,.mp3,.m4a,.aac,.ogg,.flac';picker.hidden=true;picker.setAttribute('aria-label','音声ファイル');picker.onchange=()=>{let file=picker.files?.[0];if(file)loadEchoFile(file);};
   f.append(picker);
   action(echoFileLoading?'LOADING…':'LOAD AUDIO',()=>picker.click(),echoFileBuffer?'selected':'primary',f).disabled=echoFileLoading;
   let play=action(echoFileSource?'■ STOP FILE':'▶ PLAY FILE',()=>echoFileSource?stopEchoFileUI():startEchoFile(),echoFileSource?'selected':'',f);play.disabled=!echoFileBuffer||echoFileLoading;
   let loop=action(echoFileLoop?'LOOP ON':'LOOP OFF',()=>{echoFileLoop=!echoFileLoop;if(echoFileSource)echoFileSource.loop=echoFileLoop;renderControls();},echoFileLoop?'selected':'',f);loop.setAttribute('aria-pressed',String(echoFileLoop));
   if(echoFileBuffer){action('CLEAR FILE',()=>{stopEchoFile(true);echoInput='demo';renderControls();updateStage();say('音声ファイルをクリアしました。');},'',f);}
   let label=document.createElement('span');label.className='label';label.style.cssText='flex-basis:100%;white-space:normal;overflow-wrap:anywhere';label.textContent=echoFileLoading?'読み込み中…':echoFileName||'WAV / MP3 · 端末内で処理';f.append(label);
  }
 }else if(mode==='orbit'){
  slider('TEMPO','bpm',40,160,' BPM');choices('TONE','tone',['PLUCK','BELL','WARM'],true);
  let d=control('PLANETS',true),s=document.createElement('div');s.className='seg';planets.forEach((p,i)=>{let b=document.createElement('button');b.textContent=['2','3','4','5','7'][i];b.setAttribute('aria-label',p.beats+' beats');b.classList.toggle('selected',p.enabled);b.onclick=()=>{p.enabled=!p.enabled;if(remoteId)sendRemote({type:'planet',index:i,value:p.enabled});b.classList.toggle('selected',p.enabled)};s.append(b)});d.append(s);
 }else if(mode==='rain'){
  slider('AUTO DENSITY','density',5,100,'%');choices('KEY','root',['C','D','F','G','A']);choices('TONE','tone',['DROPS','GLASS','BELL'],true);
  slider('INTERFERENCE','interference',0,100,'%');
  let rainButton=action(rainRunning?'PAUSE RAIN':'START RAIN',()=>{if(remoteId)sendRemote({type:'rain',value:!rainRunning});else setRain(!rainRunning)},rainRunning?'selected':'primary');
  rainButton.setAttribute('aria-pressed',String(rainRunning));rainButton.title='雨粒の自動生成を停止。残った波紋は干渉し続けます。';
 }
 if(remoteId){for(const el of $('controls').querySelectorAll('button,input')){if(!remoteLive)el.disabled=true;else if(!remoteAudio&&el.tagName==='BUTTON'&&/^(▶ PLAY|● REC LOOP|● NEW LOOP|■ FINISH REC|AUTO$|LOOP$|DEMO$|DROP 5$)/.test(el.textContent))el.disabled=true;}$('clear').disabled=!remoteLive;}
}
function applyEcho(){if(!ac)return;let s=settings.echo,t=ac.currentTime;wet.gain.setTargetAtTime(.1+s.space/100*.65,t,.12);delay.delayTime.setTargetAtTime(.12+s.delay/100*.9,t,.12);feedback.gain.setTargetAtTime(s.feedback/100*.64,t,.12);}
function resetFX(){if(ac){let t=ac.currentTime;wet.gain.setTargetAtTime(.32,t,.15);delay.delayTime.setTargetAtTime(.48,t,.12);feedback.gain.setTargetAtTime(.33,t,.12)}}
function stopEchoFile(clear=false){
 echoFileGeneration++;echoFileLoading=false;
 let source=echoFileSource,gain=echoFileGain,analyser=echoFileAnalyser;
 echoFileSource=echoFileGain=echoFileAnalyser=echoFileData=null;
 if(source){source.onended=null;try{source.stop()}catch{}try{source.disconnect()}catch{}}
 try{gain?.disconnect();analyser?.disconnect()}catch{}
 if(clear){echoFileBuffer=null;echoFileName='';}
}
function stopEchoFileUI(){stopEchoFile();renderControls();updateStage();say('ファイル再生を停止しました。残響は自然に減衰します。');}
async function loadEchoFile(file){
 if(remoteId||mode!=='echo')return;
 if(file.size>40*1024*1024){say('40 MB以下の音声ファイルを選んでください。');return;}
 stopEchoFile();micGeneration++;stopMic();echoDemo=false;echoInput='file';
 const generation=++echoFileGeneration;echoFileLoading=true;renderControls();say('音声ファイルを読み込んでいます…');
 try{
  if(!initAudio())throw Error('audio unavailable');
  const bytes=await file.arrayBuffer();if(generation!==echoFileGeneration||mode!=='echo')return;
  const decoded=await ac.decodeAudioData(bytes);if(generation!==echoFileGeneration||mode!=='echo')return;
  if(!decoded.length||decoded.duration>600)throw Error('duration');
  echoFileBuffer=decoded;echoFileName=file.name;say('読み込み完了。PLAY FILEで加工音を再生できます。');
 }catch(e){if(generation===echoFileGeneration)say('読み込みに失敗しました。10分以内の対応音声ファイルを選んでください。');}
 finally{if(generation===echoFileGeneration){echoFileLoading=false;renderControls();updateStage();}}
}
async function startEchoFile(){
 if(remoteId||mode!=='echo'||!echoFileBuffer||echoFileLoading||echoFileSource)return;
 let generation=++echoFileGeneration;micGeneration++;stopMic();echoDemo=false;echoInput='file';
 if(!await unlock()||generation!==echoFileGeneration||mode!=='echo')return;
 let source=ac.createBufferSource(),gain=ac.createGain(),analyser=ac.createAnalyser();
 source.buffer=echoFileBuffer;source.loop=echoFileLoop;gain.gain.value=.65;analyser.fftSize=1024;
 source.connect(gain);gain.connect(analyser);gain.connect(convolver);gain.connect(delay);
 echoFileSource=source;echoFileGain=gain;echoFileAnalyser=analyser;echoFileData=new Float32Array(analyser.fftSize);
 source.onended=()=>{if(echoFileSource===source){stopEchoFile();renderControls();updateStage();say('ファイル再生が終了しました。');}};
 applyEcho();try{source.start();markStarted();say('FILE FX · 加工音のみを再生中。');}catch{stopEchoFile();say('ファイルの再生を開始できませんでした。');}
 renderControls();updateStage();
}
async function toggleMic(){
 if(remoteId){say('マイクの開始・停止はミキサー本体のEcho画面から操作してください。');return}
 if(mic){stopMic();renderControls();updateStage();say('マイクを停止しました。');return;}
 if(micPending)return;
 if(!navigator.mediaDevices?.getUserMedia){say('マイクを使用できないブラウザです。DEMOで音を試せます。');return;}
 stopEchoFile();echoDemo=false;echoInput='mic';let generation=++micGeneration;micPending=true;renderControls();try{if(!await unlock())throw Error('audio unavailable');let stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:false,autoGainControl:false}});
 if(mode!=='echo'||generation!==micGeneration){stream.getTracks().forEach(t=>t.stop());return}mic=stream;for(const track of stream.getAudioTracks())track.addEventListener('ended',()=>{if(mic===stream){stopMic();renderControls();updateStage();say('マイク入力が終了しました。')}},{once:true});micSource=ac.createMediaStreamSource(mic);micAnalyser=ac.createAnalyser();micAnalyser.fftSize=1024;micData=new Float32Array(micAnalyser.fftSize);let f=ac.createBiquadFilter();f.type='highpass';f.frequency.value=160;micSource.connect(micAnalyser);micSource.connect(f);f.connect(convolver);f.connect(delay);applyEcho();markStarted();say('マイク入力は端末内でのみ処理されます。ヘッドホン推奨。');
 }catch(e){say('マイクを開始できませんでした。権限を確認するかDEMOをお試しください。');}finally{micPending=false;renderControls();updateStage()}
}
function stopMic(){if(micSource){try{micSource.disconnect()}catch{}micSource=null}if(mic){mic.getTracks().forEach(t=>t.stop());mic=null}micAnalyser=null;micData=null;echoEnergy=0;if(mode==='echo'&&echoDemo)applyEcho();else resetFX()}
async function toggleDemo(){if(remoteId)sendRemote({type:'echoDemo',value:!echoDemo});else setEchoDemo(!echoDemo)}
function markStarted(){started=true;$('hint').style.opacity=0;}
function loopDuration(){return settings.ambient.bars*4*60/(recordState==='recording'?recordBpm:settings.ambient.bpm)}
function recordEvent(type,id,x,y){if(recordState==='recording')recordEvents.push({t:(performance.now()-recordStart)/1000,type,id,x,y});}
function refreshAmbientTone(){for(let v of [...held.values(),...loopVoices.values(),...autoVoices])if(v&&audioReady()){let tone=settings.ambient.tone,t=ac.currentTime;v.o.type=tone==='AIR'?'sine':tone==='WARM'?'triangle':'sawtooth';v.o2.type=tone==='GLASS'?'sine':'triangle';v.mix.gain.setTargetAtTime(tone==='GLASS'?.20:.12,t,.04);v.f.Q.setTargetAtTime(tone==='GLASS'?2:.6,t,.04);moveVoice(v,v.x,v.y)}}
function refreshAmbientFilter(){for(let v of [...held.values(),...loopVoices.values(),...autoVoices])if(v)moveVoice(v,v.x,v.y)}
function stopLoopVoices(){loopVoices.forEach(release);loopVoices.clear();loopCursor=0}
function stopAuto(){ambientAuto=false;autoVoices.forEach(release);autoVoices=[]}
function clearLoop(){stopLoopVoices();recordState='idle';recordEvents=[];recordTime=0;renderControls();say('ループを削除しました。')}
async function recordToggle(){
 if(remoteId){sendRemote({type:'record'});return}
 if(mode!=='ambient')return;
 if(recordState==='recording'){finishRecord(true);return}
 let generation=++playGeneration;if(!await unlock()||generation!==playGeneration)return;stopAuto();stopLoopVoices();recordEvents=[];recordTime=0;recordBpm=settings.ambient.bpm;recordStart=performance.now();recordState='recording';for(const id of held.keys()){const q=touchPositions.get(id);if(q)recordEvents.push({t:0,type:'down',id,x:q.x,y:q.y})}markStarted();say('録音中。演奏したら FINISH REC でループ再生。最大 '+settings.ambient.bars+' 小節。');renderControls();
}
function finishRecord(play=true){
 const elapsed=Math.min(loopDuration(),Math.max(.01,(performance.now()-recordStart)/1000));
 if(!recordEvents.length){clearLoop();say('演奏が録音されませんでした。');return}
 const bar=4*60/recordBpm;recordTime=Math.max(bar,Math.min(loopDuration(),Math.ceil(elapsed/bar)*bar));recordState=play?'playing':'paused';loopStart=performance.now();loopCursor=0;markStarted();renderControls();
 say(Math.round(recordTime/bar)+' 小節ループ '+(play?'再生中。':'保存済み。PLAYで再開。'));
}
function pauseLoop(){if(recordState==='recording'){finishRecord(false);return}stopLoopVoices();recordState=recordEvents.length&&recordTime?'paused':'idle'}
function restartLoop(){if(recordState==='playing'){stopLoopVoices();loopStart=performance.now()}}
async function resumeLoop(generation=++playGeneration){
 if(mode!=='ambient')return;
 if(recordState==='recording'){finishRecord(true);return}
 if(!recordEvents.length||!recordTime){say('RECで演奏を録音してください。');return}
 if(!await unlock()||generation!==playGeneration)return;stopAuto();stopLoopVoices();recordState='playing';loopStart=performance.now();markStarted();renderControls();say('ループ再生中。STOPしても録音は保持されます。');
}
async function startAmbientAuto(generation=++playGeneration){
 if(mode!=='ambient'||!await unlock()||generation!==playGeneration)return;
 if(recordState==='recording')finishRecord(false);else pauseLoop();
 stopAuto();ambientAuto=true;ambientStep=0;ambientNext=0;markStarted();renderControls();say('自動演奏中。タッチして音を重ねられます。');
}
function autoAmbient(t){
 if(!ambientAuto)return;
 if(t<ambientNext)return;
 ambientNext=t+(4*60/settings.ambient.bpm)*1000;
 autoVoices.forEach(release);autoVoices=[];
 let chords=[[0,4,7],[2,5,9],[1,6,10],[0,3,8]],chord=chords[ambientStep++%chords.length];
 for(let [i,k] of chord.entries()){let x=(k+.5)/15,y=.55+.12*Math.sin(ambientStep+i);let v=ambientVoice(x,y);if(v)autoVoices.push(v)}
}
function playLoop(t){
 if(remoteId)return;
 if(recordState==='recording'&&(t-recordStart)/1000>=loopDuration())finishRecord(true);
 if(recordState!=='playing'||!recordTime)return;
 let rate=settings.ambient.bpm/recordBpm,elapsed=(t-loopStart)/1000*rate;
 if(elapsed>=recordTime){stopLoopVoices();loopStart+=recordTime*1000/rate*Math.floor(elapsed/recordTime);elapsed=(t-loopStart)/1000*rate}
 while(loopCursor<recordEvents.length&&recordEvents[loopCursor].t<=elapsed){let e=recordEvents[loopCursor++];if(e.type==='down'){release(loopVoices.get(e.id));let v=ambientVoice(e.x,e.y);if(v)loopVoices.set(e.id,v)}else if(e.type==='kick')kick();else if(e.type==='move')moveVoice(loopVoices.get(e.id),e.x,e.y);else if(e.type==='up'){release(loopVoices.get(e.id));loopVoices.delete(e.id)}}
}
async function playToy(){
 let generation=++playGeneration;
 if(!await unlock()||generation!==playGeneration)return;
 if(mode==='ambient'){if(recordState==='playing'||ambientAuto)return;if(recordEvents.length||recordState==='recording')await resumeLoop(generation);else await startAmbientAuto(generation)}
 else if(mode==='gravity'){if(!gravityAuto){gravityAuto=true;gravityTimer=0;markStarted();say('自動落下中。タップで粒を追加できます。')}}
 else if(mode==='echo'){if(echoFileSource||mic||echoDemo||echoFileLoading)return;if(echoInput==='file'&&echoFileBuffer)await startEchoFile();else await setEchoDemo(true,false,generation)}
 else if(mode==='orbit'){if(!orbitRunning)await setOrbit(true,false,generation)}
 else if(mode==='rain'){if(!rainRunning)await setRain(true,false,generation)}
 renderControls();updateStage();
}
function stopToy(){
 playGeneration++;micGeneration++;gravityAuto=false;stopAuto();stopHeld();pauseLoop();echoDemo=false;orbitRunning=false;rainRunning=false;stopRainGrains();stopEchoFile();stopMic();balls.length=0;drops.length=0;ripples.length=0;
 renderControls();updateStage();say('停止しました。残響は自然に減衰します。');
}
function isPlaying(){if(remoteId)return remoteLive&&remoteRunning;return mode==='ambient'?(ambientAuto||recordState==='playing'||recordState==='recording'||held.size>0):mode==='gravity'?(gravityAuto||balls.length>0):mode==='echo'?(echoDemo||!!mic||!!echoFileSource||remoteMicActive):mode==='orbit'?orbitRunning:mode==='rain'?(rainRunning||drops.length>0||ripples.length>0):false}
function playbackLabel(){if(remoteId)return remoteLive?remotePlayback:'CONNECTING';if(mode==='ambient'){if(recordState==='recording')return 'RECORDING';if(recordState==='playing')return 'LOOP';if(ambientAuto)return 'AUTO PLAY';if(recordState==='paused')return 'LOOP READY';if(held.size)return 'LIVE'}if(mode==='echo'&&echoFileSource)return 'FILE FX';if(mode==='echo'&&(mic||remoteMicActive))return 'MIC LIVE';if(mode==='rain'&&!rainRunning&&(drops.length||ripples.length))return 'RIPPLES';return isPlaying()?'AUTO PLAY':'STOPPED'}
function stopTilt(message=''){clearTimeout(tiltTimer);window.removeEventListener('deviceorientation',onTilt);tiltEnabled=false;tiltPending=false;tilt=0;if(remoteId)sendRemote({type:'tilt',value:0});else refreshAmbientFilter();renderControls();if(message)say(message)}
async function toggleTilt(){
 if(tiltEnabled||tiltPending){stopTilt();return}
 tiltPending=true;renderControls();
 try{if(typeof DeviceOrientationEvent==='undefined')throw Error();if(typeof DeviceOrientationEvent.requestPermission==='function'&&await DeviceOrientationEvent.requestPermission()!=='granted')throw Error();window.addEventListener('deviceorientation',onTilt);tiltTimer=setTimeout(()=>{if(!tiltEnabled)stopTilt('傾きセンサーから値を取得できませんでした。')},3000);}
 catch{stopTilt('傾きセンサーを利用できません。')}
}
function onTilt(e){if(!Number.isFinite(e.gamma)||mode!=='ambient')return;if(!tiltEnabled){clearTimeout(tiltTimer);tiltPending=false;tiltEnabled=true;renderControls();say('端末の傾きがフィルターに反映されます。');}tilt=clamp(e.gamma,-60,60);if(remoteId)sendRemote({type:'tilt',value:tilt});else refreshAmbientFilter()}
function spawnBall(x,y){if(balls.length>=70)balls.shift();balls.push({x:x*W,y:clamp(y*H,35,H-65),vx:(Math.random()-.5)*85,vy:0,r:5+Math.random()*10,age:0,bounces:0,hue:Math.random()});}
function rainRoot(){return {C:48,D:50,F:53,G:55,A:57}[settings.rain.root]||48}
function rainNote(x,y){
 if(remoteId)return;
 let mix=settings.rain.interference/100;note(scaleNote(x,rainRoot(),3),(.14+Math.random()*.065)*(1-.38*mix),1.7+Math.random()*.8,settings.rain.tone,(x-.5)*1.6,1);
 if(ripples.length>=48)ripples.shift();ripples.push({x:x*W,y:y*H,age:0,life:2.8,id:++rainRippleSerial});
}
function rainWaveSpeed(){return Math.max(38,Math.min(W,H)*.24)}
function rainRadius(r){return 5+r.age*rainWaveSpeed()}
// Two expanding circular wavefronts: find the actual points shared by both rings.
function rainIntersections(a,b){
 const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy),r=rainRadius(a),s=rainRadius(b);
 if(d<.001||d>r+s||d<Math.abs(r-s))return null;
 const along=(r*r-s*s+d*d)/(2*d),h=Math.sqrt(Math.max(0,r*r-along*along));
 const ux=dx/d,uy=dy/d,x=a.x+along*ux,y=a.y+along*uy;
 const angle=Math.acos(clamp((r*r+s*s-d*d)/(2*r*s),-1,1))/Math.PI;
 const strength=Math.sqrt(Math.max(0,1-a.age/a.life)*Math.max(0,1-b.age/b.life))*(.25+.75*Math.sin(angle*Math.PI));
 const points=[{x:x-h*uy,y:y+h*ux},{x:x+h*uy,y:y-h*ux}].filter((p,i)=>p.x>=0&&p.x<=W&&p.y>=0&&p.y<=H&&(i===0||h>.5));
 return {points,angle,strength};
}
// Original, locally synthesized source buffers; each short window becomes a grain.
function rainGrainBuffer(tone){
 if(rainGrainBuffers.has(tone))return rainGrainBuffers.get(tone);
 const b=ac.createBuffer(1,Math.floor(ac.sampleRate*2.1),ac.sampleRate),data=b.getChannelData(0);
 for(let i=0;i<data.length;i++){
  let t=i/ac.sampleRate,p=2*Math.PI*freq(60)*t;
  data[i]=tone==='BELL'?.56*Math.sin(p)+.23*Math.sin(p*2.76)+.10*Math.sin(p*4.13):
   tone==='GLASS'?.68*Math.sin(p)+.20*Math.sin(p*2.01)+.06*Math.sin(p*3.97):
   .72*Math.sin(p)+.12*Math.sin(p*2.04)+.055*(Math.random()*2-1);
 }
 rainGrainBuffers.set(tone,b);return b;
}
function rainGrain(x,y,strength,angle){
 if(remoteId||!audioReady()||rainGrains.size>=16||settings.rain.interference<=0)return false;
 const t=ac.currentTime,mix=settings.rain.interference/100,px=clamp(x/W,0,.999),py=clamp(y/H,0,1);
 const duration=.075+.11*strength,rate=2**((scaleNote(px,rainRoot()+12,3)-60)/12);
 const source=ac.createBufferSource(),amp=ac.createGain(),filter=ac.createBiquadFilter(),pan=ac.createStereoPanner?ac.createStereoPanner():ac.createGain();
 source.buffer=rainGrainBuffer(settings.rain.tone);source.playbackRate.value=rate;
 filter.type='lowpass';filter.frequency.value=clamp(650+5200*Math.sin(angle*Math.PI)+1600*(1-py),500,8200);filter.Q.value=.65;
 if(pan.pan)pan.pan.value=(px-.5)*1.8;
 const level=(.022+.135*strength)*mix,env=Float32Array.from(rainGrainWindow,v=>v*level);
 amp.gain.setValueCurveAtTime(env,t,duration);
 source.connect(filter).connect(amp).connect(pan);pan.connect(master);pan.connect(convolver);pan.connect(delay);
 const voice={source,amp,filter,pan};rainGrains.add(voice);
 source.onended=()=>{rainGrains.delete(voice);for(const n of [source,filter,amp,pan])try{n.disconnect()}catch{}};
 const offset=py*Math.max(0,source.buffer.duration-duration*rate-.003);
 try{source.start(t,offset);source.stop(t+duration);return true}catch{source.onended();return false}
}
function stopRainGrains(){
 rainPairs.clear();rainSparks.length=0;rainNextGrain=0;
 for(const v of rainGrains){try{v.source.onended=null;v.source.stop();}catch{}for(const n of [v.source,v.filter,v.amp,v.pan])try{n.disconnect()}catch{}}
 rainGrains.clear();
}
function processRainInterference(t){
 if(remoteId||settings.rain.interference<=0||ripples.length<2)return;
 const activePairs=new Set();let best=null;
 for(let i=0;i<ripples.length;i++)for(let j=i+1;j<ripples.length;j++){
  const a=ripples[i],b=ripples[j],key=a.id+':'+b.id;activePairs.add(key);
  if(t<(rainPairs.get(key)||0))continue;
  const hit=rainIntersections(a,b);if(!hit?.points.length||hit.strength<.07)continue;
  const point=hit.points[Math.floor(Math.random()*hit.points.length)];
  if(!best||hit.strength>best.strength)best={...hit,key,point};
 }
 for(const key of rainPairs.keys())if(!activePairs.has(key))rainPairs.delete(key);
 if(t<rainNextGrain||!best)return;
 if(rainGrain(best.point.x,best.point.y,best.strength,best.angle)){
  rainNextGrain=t+80;rainPairs.set(best.key,t+220+180*(1-best.strength));
  if(rainSparks.length>=32)rainSparks.shift();
  rainSparks.push({...best.point,age:0,life:.55,strength:best.strength});
 }
}
function spawnDrop(x,y){if(drops.length>100)drops.shift();drops.push({x:x*W,y:-20-Math.random()*70,target:clamp(y,0.13,.87)*H,speed:180+Math.random()*160,age:0})}
function loc(e){let r=canvas.getBoundingClientRect();return{x:clamp((e.clientX-r.left)/r.width,0,0.999),y:clamp((e.clientY-r.top)/r.height,0,1)}}
function performDown(id,x,y){
 let m=mode,generation=playGeneration;markStarted();
 if(m==='ambient'){
  touchPositions.set(id,{x,y});
  if(held.size>=4){unlock().then(ok=>{if(ok&&mode===m&&generation===playGeneration){kick();recordEvent('kick',id,x,y)}});return;}
  held.set(id,null);recordEvent('down',id,x,y);unlock().then(ok=>{if(ok&&mode===m&&held.has(id)){let p=touchPositions.get(id);if(p)held.set(id,ambientVoice(p.x,p.y));}else if(!ok){held.delete(id);touchPositions.delete(id);}});
 }else if(m==='gravity'){unlock().then(ok=>{if(ok&&mode===m&&generation===playGeneration)spawnBall(x,y)})}
 else if(m==='rain'){unlock().then(ok=>{if(ok&&mode===m&&generation===playGeneration)spawnDrop(x,y)})}
 else if(m==='orbit'){unlock();let cx=W/2,cy=H/2,R=Math.min(W,H)*.435,dx=x*W-cx,dy=y*H-cy,dist=Math.hypot(dx,dy);let idx=clamp(Math.round((dist/R-.25)/.18),0,4),p=planets[idx];p.phase=((Math.atan2(dy,dx)/(2*Math.PI))+1.25)%1;p.flash=1;p.enabled=true;unlock().then(ok=>{if(ok&&mode===m&&generation===playGeneration)note(planetNotes[idx],.19,1.2,settings.orbit.tone)});renderControls();}
 else if(m==='echo'){ripples.push({x:x*W,y:y*H,age:0,life:3});unlock().then(ok=>{if(ok&&mode===m&&generation===playGeneration){applyEcho();note(scaleNote(x,48,2),.12,2.3,'BELL',(x-.5)*1.5,1)}})}
}
function performMove(id,x,y){if(mode!=='ambient'||!touchPositions.has(id))return;touchPositions.set(id,{x,y});if(held.has(id)){moveVoice(held.get(id),x,y);recordEvent('move',id,x,y)}}
function performUp(id){if(touchPositions.has(id)){if(held.has(id)){release(held.get(id));held.delete(id);recordEvent('up',id,0,0)}touchPositions.delete(id)}}
canvas.addEventListener('pointerdown',e=>{e.preventDefault();let{x,y}=loc(e);try{canvas.setPointerCapture(e.pointerId)}catch{}if(remoteId){if(!remoteAudio){say('ミキサーのSTART AUDIOを押してください。');return;}if(!sendRemote({type:'down',id:e.pointerId,x,y}))return;}performDown(e.pointerId,x,y)});
canvas.addEventListener('pointermove',e=>{if(mode!=='ambient'||!touchPositions.has(e.pointerId))return;let{x,y}=loc(e);if(remoteId)sendRemote({type:'move',id:e.pointerId,x,y});performMove(e.pointerId,x,y)});
function endTouch(e){if(remoteId)sendRemote({type:'up',id:e.pointerId});performUp(e.pointerId)}
canvas.addEventListener('pointerup',endTouch);canvas.addEventListener('pointercancel',endTouch);canvas.addEventListener('lostpointercapture',endTouch);
window.addEventListener('pagehide',()=>{if(remoteId)sendRemote({type:'gone'});stopAuto();stopHeld();stopRainGrains();stopEchoFile();stopMic();if(ac&&!embedded)ac.suspend()});
$('clear').onclick=()=>{if(remoteId){sendRemote({type:'clear'});return}clearToy()};
async function dropFive(){let generation=playGeneration;if(!await unlock()||mode!=='gravity'||generation!==playGeneration)return;markStarted();for(let j=0;j<5;j++)spawnBall(.15+Math.random()*.7,.12+Math.random()*.15)}
async function setOrbit(value,silent=false,generation=++playGeneration){if(!silent&&value&&!await unlock())return;if(mode!=='orbit'||generation!==playGeneration)return;orbitRunning=!!value;if(orbitRunning)markStarted();renderControls();updateStage()}
async function setRain(value,silent=false,generation=++playGeneration){if(!silent&&value&&!await unlock())return;if(mode!=='rain'||generation!==playGeneration)return;rainRunning=!!value;if(rainRunning){markStarted();rainTimer=0;say('雨粒と波紋の干渉を再生中。');}else say('新しい雨粒を停止。残った波紋は自然に消えます。');renderControls();updateStage()}
async function setEchoDemo(value,silent=false,generation=++playGeneration){if(!silent&&value&&!await unlock())return;if(mode!=='echo'||generation!==playGeneration)return;if(value){stopEchoFile();micGeneration++;stopMic();echoInput='demo';}echoDemo=!!value;if(echoDemo){markStarted();applyEcho();lastDemo=0;}else if(!mic&&!echoFileSource)resetFX();renderControls();updateStage()}
function sendRemote(command){if(!remoteBus)return false;if(!remoteLive&&!['hello','gone'].includes(command.type)){say('ミキサーとの接続待ちです。');return false}try{remoteBus.postMessage({kind:'command',remote:remoteKey,toy:mode,command});return true}catch{say('ミキサーへの通信に失敗しました。');return false}}
function ambientPoints(){return [...Array.from(touchPositions.entries()).filter(([id])=>held.has(id)).map(([,v])=>v),...Array.from(loopVoices.values()).filter(Boolean).map(v=>({x:v.x,y:v.y})),...autoVoices.map(v=>({x:v.x,y:v.y}))]}
function kickPoints(){return Array.from(touchPositions.entries()).filter(([id])=>!held.has(id)).map(([,v])=>v)}
function visualState(){if(mode==='ambient')return {points:ambientPoints(),kicks:kickPoints()};if(mode==='gravity')return {balls:balls.map(b=>({...b,x:b.x/W,y:b.y/H,vx:b.vx/W,vy:b.vy/H}))};if(mode==='rain')return {drops:drops.map(d=>({...d,x:d.x/W,y:d.y/H,target:d.target/H,speed:d.speed/H})),ripples:ripples.map(r=>({...r,x:r.x/W,y:r.y/H})),sparks:rainSparks.map(r=>({...r,x:r.x/W,y:r.y/H}))};if(mode==='orbit')return {phases:planets.map(p=>({phase:p.phase,flash:p.flash}))};return null}
function getState(includeVisual=false){return {visual:includeVisual?visualState():undefined,toy:mode,settings:{...settings[mode]},recordState,recordProgress:recordState==='recording'?clamp(Math.round((performance.now()-recordStart)/1000/loopDuration()*100),0,100):0,recorded:!!(recordEvents.length&&recordTime),ambientAuto,gravityAuto,orbitRunning,rainRunning,echoDemo,mic:!!mic,micPending,planets:planets.map(p=>p.enabled),started,voices:held.size,running:isPlaying(),playback:playbackLabel()}}
function applySetting(key,value){if(!(key in settings[mode]))return;
 let old=settings[mode][key];if(typeof old!==typeof value)return;
 if(typeof value==='number'){let bounds={filter:[0,100],bars:[8,16],bpm:[40,160],gravity:[15,100],bounce:[20,90],rate:[10,100],space:[0,100],delay:[5,100],feedback:[0,85],density:[5,100],interference:[0,100]}[key];if(!bounds||!Number.isFinite(value))return;value=clamp(value,bounds[0],bounds[1]);if(key==='bars')value=value>=12?16:8;}else{let valid={ambient:{tone:['AIR','WARM','GLASS']},gravity:{tone:['GLASS','WARM','BELL']},orbit:{tone:['PLUCK','BELL','WARM']},rain:{tone:['DROPS','GLASS','BELL'],root:['C','D','F','G','A']}}[mode]?.[key];if(!valid?.includes(value))return}
 settings[mode][key]=value;if(mode==='ambient'){if(key==='filter')refreshAmbientFilter();if(key==='tone')refreshAmbientTone();if(key==='bpm'&&old!==value)restartLoop();}
 if(mode==='echo')applyEcho();renderControls();updateStage()
}
function applyPreset(preset){if(!preset||typeof preset!=='object')return;Object.entries(preset.settings||{}).forEach(([k,v])=>applySetting(k,v));if(mode==='orbit'&&Array.isArray(preset.planets)){planets.forEach((p,i)=>{p.enabled=preset.planets[i]!==false});renderControls()}}
function command(c,remote='studio'){
 if(!c||typeof c!=='object')return;
 let id=remote+':'+c.id;
 let x=Number(c.x),y=Number(c.y);
 switch(c.type){
 case 'down':if(Number.isFinite(x)&&Number.isFinite(y))performDown(id,clamp(x,0,.999),clamp(y,0,1));break;
 case 'move':if(Number.isFinite(x)&&Number.isFinite(y))performMove(id,clamp(x,0,.999),clamp(y,0,1));break;
 case 'up':performUp(id);break;
 case 'gone':for(let p of Array.from(touchPositions.keys()))if(String(p).startsWith(remote+':'))performUp(p);break;
 case 'setting':applySetting(c.key,c.value);break;
 case 'drop5':if(mode==='gravity')return dropFive();break;
 case 'orbit':return setOrbit(c.value);
 case 'rain':return setRain(c.value);
 case 'echoDemo':return setEchoDemo(c.value);
 case 'record':if(mode==='ambient')return recordToggle();break;
 case 'planet':if(mode==='orbit'&&planets[c.index]){planets[c.index].enabled=!!c.value;renderControls();}break;
 case 'tilt':if(mode==='ambient'&&Number.isFinite(c.value)){tilt=clamp(c.value,-60,60);refreshAmbientFilter()}break;
 case 'clear':clearToy();break;
 case 'play':return playToy();
 case 'stop':return stopToy();
 case 'auto':return startAmbientAuto();
 case 'loop':return resumeLoop();
 case 'clearLoop':clearLoop();break;
 case 'preset':applyPreset(c.value);break;
 case 'sync':if(mode==='orbit'){planets.forEach(p=>p.phase=0);markStarted()}else if(mode==='ambient'){if(recordState==='playing'){stopLoopVoices();loopStart=performance.now();}else if(ambientAuto){stopAuto();ambientAuto=true;ambientStep=0;ambientNext=0;}}break;
 }
}
window.ToyEngine={command,getState,applyPreset,setTempo:n=>{if('bpm' in settings[mode]&&settings[mode].bpm!==n)applySetting('bpm',n)}};
function remoteUnavailable(banner){banner.textContent='別タブのミキサーに未接続 · ';let link=document.createElement('a');link.href=(location.pathname.endsWith('/toy.html')?'playroom/room.html':'room.html')+'#'+(configs[params.get('toy')]?params.get('toy'):mode);link.textContent='スタジオを開く';link.style.textDecoration='underline';link.title='新しいスタジオを同じタブで開きます';banner.append(link);}
if(remoteId&&typeof BroadcastChannel==='undefined'){$('remoteBanner').hidden=false;remoteUnavailable($('remoteBanner'));}
if(remoteId&&typeof BroadcastChannel!=='undefined'){
 remoteBus=new BroadcastChannel('biasrecords-studio:'+remoteId);
 const banner=$('remoteBanner');banner.hidden=false;remoteUnavailable(banner);
 remoteBus.onmessage=e=>{
  const a=e.data;if(a?.kind!=='state'||!a.toys?.[mode])return;
  let reconnecting=!remoteLive;
  remoteLive=true;remoteAudio=!!a.audio;remoteLast=Date.now();banner.textContent=remoteAudio?'STUDIO REMOTE · 接続済み / 音声はミキサーから出力':'STUDIO REMOTE · ミキサーのSTART AUDIOを押してください。';
  let q=a.toys[mode];remoteRecordProgress=q.recordProgress||0;remoteVoiceCount=q.voices||0;remoteVisual=q.visual||null;
  if(mode==='gravity'&&remoteVisual?.balls){balls.splice(0,balls.length,...remoteVisual.balls.map(b=>({...b,x:b.x*W,y:b.y*H,vx:b.vx*W,vy:b.vy*H})));}
  if(mode==='rain'&&remoteVisual?.drops){drops.splice(0,drops.length,...remoteVisual.drops.map(d=>({...d,x:d.x*W,y:d.y*H,target:d.target*H,speed:d.speed*H})));ripples.splice(0,ripples.length,...(remoteVisual.ripples||[]).map(r=>({...r,x:r.x*W,y:r.y*H})));rainSparks.splice(0,rainSparks.length,...(remoteVisual.sparks||[]).map(r=>({...r,x:r.x*W,y:r.y*H})));}
  if(mode==='orbit'&&remoteVisual?.phases)planets.forEach((p,i)=>{if(remoteVisual.phases[i])Object.assign(p,remoteVisual.phases[i]);});let snapshot=JSON.stringify([a.audio,q.settings,q.recordState,q.recorded,q.ambientAuto,q.gravityAuto,q.orbitRunning,q.rainRunning,q.echoDemo,q.mic,q.planets,q.running,q.playback,q.started]);
  if(reconnecting||snapshot!==remoteSnapshot){
   remoteSnapshot=snapshot;remoteRunning=!!q.running;remotePlayback=q.playback||(remoteRunning?'AUTO PLAY':'STOPPED');
   settings[mode]={...q.settings};recordState=q.recordState;remoteRecorded=!!q.recorded;ambientAuto=!!q.ambientAuto;gravityAuto=!!q.gravityAuto;orbitRunning=!!q.orbitRunning;rainRunning=!!q.rainRunning;echoDemo=!!q.echoDemo;remoteMicActive=!!q.mic;
   // The studio owns playback; discard stale local animation on a confirmed stop.
   if(mode==='orbit')planets.forEach((p,i)=>p.enabled=q.planets[i]);if(q.started)markStarted();remoteRenderPending=true;
  }
  if(remoteRenderPending&&Date.now()>=remoteEditUntil){remoteRenderPending=false;renderControls();}
  if(!q.running){balls.length=0;drops.length=0;ripples.length=0;touchPositions.clear();held.clear();}
  updateStatus();updateStage();
 };
 const refreshRemote=()=>{remoteSnapshot='';sendRemote({type:'hello'});};
 refreshRemote();
 window.addEventListener('focus',refreshRemote);
 window.addEventListener('pageshow',refreshRemote);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshRemote();});
 setInterval(()=>{
  if(remoteLive&&Date.now()-remoteLast>10000){
   remoteLive=false;remoteAudio=false;remoteSnapshot='';remoteRunning=false;remotePlayback='CONNECTING';remoteVisual=null;remoteEditUntil=0;remoteRenderPending=false;
   ambientAuto=gravityAuto=orbitRunning=rainRunning=echoDemo=remoteMicActive=false;balls.length=0;drops.length=0;ripples.length=0;
   remoteUnavailable(banner);renderControls();updateStatus();updateStage();
  }
  sendRemote({type:'hello'});
 },2000);
}
$('help').onclick=()=>{$('instructions').innerHTML='<p><b>Ambient</b> — 画面を最大4本の指でタッチして演奏。横で音程、縦でフィルター。4音を押さえたまま5本目以降でキック。PLAYで自動演奏。REC LOOPで演奏イベントを記録、FINISH RECでループ再生。STOPしてもループは保持します（最大8/16小節）。</p><p><b>Gravity</b> — タップで粒を落とし、衝突で発音。重力と反発を調整。PLAY時はAUTO RATEで自動落下の頻度を調整できます。</p><p><b>Echo</b> — START MIC FXで加工音のみを出力（ヘッドホン推奨）。マイク音声は端末内で処理され、サーバーには送信しません。マイク単独の録音機能ではありません。録音はMixerのRECORD MIXで行います。リモートからマイクの開始・停止はできません。DEMOはマイク不要。LOAD AUDIOでWAV・MP3などを端末内に読み込み、PLAY FILEで加工音のみを再生。LOOPを切り替えられます。</p><p><b>Orbit</b> — 2・3・4・5・7拍の異なる周期を持つ惑星。PLAYで動き、軌道のタップで位相を変更。</p><p><b>Rain</b> — PLAYで雨を生成し、AUTO DENSITYで雨量を調整。音階・音色を選択し、タップでも雫を作れます。INTERFERENCEで波紋の交差から生まれるグレインの量を調整（0%で元のRain）。PAUSE RAINは新しい雨粒だけ止め、残る波紋を聴けます。通常のSTOPは干渉も停止します。</p>';$('dialog').showModal()};
$('close').onclick=()=>$('dialog').close();
function resize(){let rect=canvas.getBoundingClientRect();if(rect.width<2||rect.height<2)return;let oldW=W,oldH=H;W=rect.width;H=rect.height;dpr=Math.min(2,window.devicePixelRatio||1);canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);g.setTransform(dpr,0,0,dpr,0,0);if(oldW>1&&oldH>1){balls.forEach(b=>{b.x*=W/oldW;b.y*=H/oldH});drops.forEach(b=>{b.x*=W/oldW;b.y*=H/oldH;b.target*=H/oldH});ripples.forEach(r=>{r.x*=W/oldW;r.y*=H/oldH});rainSparks.forEach(r=>{r.x*=W/oldW;r.y*=H/oldH})}}
new ResizeObserver(resize).observe(canvas);
function rgba(hex,a){let n=parseInt(hex.slice(1),16);return 'rgba('+((n>>16)&255)+','+((n>>8)&255)+','+(n&255)+','+a+')'}
function circle(x,y,r,fill,stroke,width=1){g.beginPath();g.arc(x,y,Math.max(0,r),0,Math.PI*2);if(fill){g.fillStyle=fill;g.fill()}if(stroke){g.strokeStyle=stroke;g.lineWidth=width;g.stroke()}}
function line(x,y,X,Y,color,width=1){g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.strokeStyle=color;g.lineWidth=width;g.stroke()}
function glow(x,y,r,color,strength=.5){let gr=g.createRadialGradient(x,y,0,x,y,Math.max(1,r));gr.addColorStop(0,rgba(color,strength));gr.addColorStop(.25,rgba(color,strength*.35));gr.addColorStop(1,rgba(color,0));circle(x,y,r,gr)}
function grid(color,dx=50,dy=50){g.strokeStyle=rgba(color,.048);g.lineWidth=1;g.beginPath();for(let x=(W%dx)/2;x<W;x+=dx){g.moveTo(x,0);g.lineTo(x,H)}for(let y=(H%dy)/2;y<H;y+=dy){g.moveTo(0,y);g.lineTo(W,y)}g.stroke()}
function base(){let c=configs[mode],gr=g.createLinearGradient(0,0,W,H);gr.addColorStop(0,c.bg);gr.addColorStop(1,'#24263b');g.fillStyle=gr;g.fillRect(0,0,W,H);glow(W*.5,H*.5,Math.max(W,H)*.56,c.color,.12);grid(c.color,Math.max(36,W/20),Math.max(36,H/10));for(let i=0;i<19;i++){let x=((i*137.51+39)%100)/100*W,y=((i*71.91+19)%100)/100*H,r=i%5===0?2.1:1.05;circle(x,y,r,rgba(c.color,.14+(i%4)*.07))}}
// The little faces are purely visual; the original synthesis and timing are unchanged.
function toyFace(x,y,r,color,kind='dot',pulse=0){
 if(!Number.isFinite(x+y+r)||r<3)return;
 g.save();g.translate(x,y);
 const ink='#39364f',ey=Math.max(1,r*.10);
 let grad=g.createRadialGradient(-r*.38,-r*.45,r*.06,0,0,r*1.2);
 grad.addColorStop(0,'#fff9f2');grad.addColorStop(.30,color);grad.addColorStop(1,color);
 g.beginPath();
 if(kind==='drop'){g.moveTo(0,-r*1.27);g.bezierCurveTo(r*.22,-r*.6,r,-r*.08,r,r*.26);g.bezierCurveTo(r,r*1.16,-r,r*1.16,-r,r*.26);g.bezierCurveTo(-r,-r*.08,-r*.22,-r*.6,0,-r*1.27)}
 else if(kind==='ghost'){g.moveTo(-r,r*.64);g.bezierCurveTo(-r,-r*1.15,-r*.5,-r*1.08,0,-r*1.08);g.bezierCurveTo(r*.5,-r*1.08,r,-r*1.15,r,r*.64);g.quadraticCurveTo(r*.75,r*1.12,r*.5,r*.69);g.quadraticCurveTo(r*.25,r*1.12,0,r*.69);g.quadraticCurveTo(-r*.25,r*1.12,-r*.5,r*.69);g.quadraticCurveTo(-r*.75,r*1.12,-r,r*.64)}
 else {g.ellipse(0,0,r,r*(kind==='blob'?.82:1),0,0,Math.PI*2)}
 g.closePath();g.fillStyle=grad;g.fill();g.lineWidth=Math.max(.7,r*.045);g.strokeStyle='rgba(255,255,255,.45)';g.stroke();
 if(r>=7){
  let eyeY=kind==='drop'?r*.24:r*.03;
  circle(-r*.29,eyeY,ey,ink);circle(r*.29,eyeY,ey,ink);
  circle(-r*.49,eyeY+r*.2,r*.095,'rgba(244,134,160,.36)');circle(r*.49,eyeY+r*.2,r*.095,'rgba(244,134,160,.36)');
  g.beginPath();g.moveTo(-r*.13,eyeY+r*.18);g.quadraticCurveTo(0,eyeY+r*(.34+pulse*.14),r*.13,eyeY+r*.18);g.lineWidth=Math.max(.9,r*.065);g.strokeStyle=ink;g.lineCap='round';g.stroke();
 }
 g.restore();
}
function cloud(x,y,r,c){
 g.save();g.translate(x,y);g.fillStyle=c;g.beginPath();g.arc(-r*.72,0,r*.52,0,Math.PI*2);g.arc(-r*.1,-r*.4,r*.7,0,Math.PI*2);g.arc(r*.65,0,r*.54,0,Math.PI*2);g.fill();g.restore();
}
function drawAmbient(t){
 let c=configs.ambient.color, cx=W/2,cy=H/2,r=Math.min(W,H)*.32;
 for(let i=0;i<5;i++)circle(cx,cy,r*(i+1)/5,null,rgba(c,.085+i*.014));
 line(0,cy,W,cy,rgba(c,.12));line(cx,0,cx,H,rgba(c,.12));
 let steps=15;for(let i=0;i<steps;i++){let x=(i+.5)*W/steps;line(x,H-36,x,H-29,rgba(c,.28));}
 let all=remoteId&&remoteVisual?.points?remoteVisual.points:ambientPoints();let kicks=remoteId&&remoteVisual?.kicks?remoteVisual.kicks:kickPoints();
 all.forEach((p,i)=>{let x=p.x*W,y=p.y*H,b=30+6*Math.sin(t*.002+i);glow(x,y,Math.min(W,H)*.32,c,.7);for(let j=0;j<3;j++)circle(x,y,b+j*20+7*Math.sin(t*.004+i+j),null,rgba(c,.35/(j+1)),1.1);toyFace(x,y,11+2*Math.sin(t*.005+i),c,'blob',.7);line(x,y,x,H,rgba(c,.2));g.font='12px ui-monospace, monospace';g.fillStyle='#d1fcf5';g.fillText(Math.round(freq(scaleNote(p.x,45,3)))+' Hz',x+12,y-14)});
 for(let p of kicks){let x=p.x*W,y=p.y*H;glow(x,y,50,c,.35);circle(x,y,22,null,rgba(c,.7),2);g.font='12px ui-monospace, monospace';g.fillStyle='#fff3d6';g.fillText('KICK',x+12,y-14);}
 if(!all.length&&!kicks.length){let rr=r*.7+Math.sin(t*.0012)*9;glow(cx,cy,rr*1.4,c,.25);circle(cx,cy,rr,null,rgba(c,.24));circle(cx,cy,rr*.55,null,rgba(c,.13));toyFace(cx,cy-Math.min(56,H*.18)+Math.sin(t*.002)*3,Math.min(19,H*.075),c,'blob')}
}
function drawGravity(dt){
 if(gravityAuto&&(!remoteId||!remoteVisual)){gravityTimer-=dt;if(gravityTimer<=0){spawnBall(.06+Math.random()*.88,.08+Math.random()*.28);gravityTimer=Math.max(.14,(2.25-settings.gravity.rate*.021)*(.65+Math.random()*.7))}}
 let c=configs.gravity.color,floor=H-43,bounce=settings.gravity.bounce/100,gravity=110+settings.gravity.gravity*6.5;
 g.fillStyle=rgba(c,.08);g.fillRect(0,floor,W,H-floor);line(0,floor,W,floor,rgba(c,.5),1.4);
 for(let i=0;i<15;i++){let x=i*W/15;line(x,floor,x,H,rgba(c,.1));}
 for(let i=balls.length-1;i>=0;i--){let b=balls[i];b.age+=dt;b.vy+=gravity*dt;b.x+=b.vx*dt;b.y+=b.vy*dt;
 if(b.x<b.r||b.x>W-b.r){b.x=clamp(b.x,b.r,W-b.r);b.vx*=-.8}
 if(b.y+b.r>=floor){b.y=floor-b.r;if(b.vy>18){let amp=clamp(b.vy/1200,.035,.24);note(scaleNote(b.x/W),amp,.7+amp*2,settings.gravity.tone,(b.x/W-.5)*1.7);ripples.push({x:b.x,y:floor,age:0,life:1.1});b.vy=-Math.abs(b.vy)*bounce;b.vx*=.96;b.bounces++}else{b.vy=0;b.vx*=.9;b.bounces++}}
 if(b.age>14||b.bounces>26){balls.splice(i,1);continue}
 glow(b.x,b.y,b.r*4,c,.4);toyFace(b.x,b.y,b.r,c,'dot',Math.min(1,Math.abs(b.vy)/600));}
 drawRipples(c,dt,65);
}
function drawRipples(c,dt,speed=40){for(let i=ripples.length-1;i>=0;i--){let r=ripples[i];r.age+=dt;if(r.age>r.life){ripples.splice(i,1);continue}let p=r.age/r.life;circle(r.x,r.y,5+r.age*speed,null,rgba(c,(1-p)*.55),1.3);circle(r.x,r.y,2+r.age*speed*.65,null,rgba(c,(1-p)*.3));}}
function drawEcho(t,dt){
 let c=configs.echo.color;
 if(echoDemo&&t-lastDemo>1700){lastDemo=t;let n=[48,60,55,67,62,69,72,57][demoIndex++%8];note(n,.11,2.3,'BELL',Math.sin(t*.001)*.7,1);echoEnergy=.9;ripples.push({x:W*.5,y:H*.5,age:0,life:4})}
 let signal=echoFileData||micData,analyser=echoFileAnalyser||micAnalyser;if(analyser&&signal){analyser.getFloatTimeDomainData(signal);let sum=0;for(let v of signal)sum+=v*v;echoEnergy=Math.max(echoEnergy*.96,Math.sqrt(sum/signal.length)*5)}else echoEnergy*=Math.pow(.33,dt);
 let cy=H/2,energy=clamp(echoEnergy,0,1);
 glow(W/2,cy,Math.min(W,H)*.56,c,.19+energy*.2);
 for(let i=0;i<5;i++){g.beginPath();for(let x=0;x<W;x+=3){let p=x/W,env=Math.sin(p*Math.PI),q=signal?signal[Math.min(signal.length-1,Math.floor(p*(signal.length-1)))]*H*.34:Math.sin(p*(8+i*2)*Math.PI+t*.002+i)*H*(.013+energy*.18);let y=cy+q*env+Math.sin(p*15+t*.001+i)*env*8*(i+1);if(x===0)g.moveTo(x,y);else g.lineTo(x,y)}g.strokeStyle=rgba(c,.12+(4-i)*.1);g.lineWidth=i===0?2:1;g.stroke()}
 for(let j=0;j<4;j++)circle(W/2,cy,(Math.min(W,H)*.075)*(j+1)+Math.sin(t*.0008+j)*5+energy*(j+1)*8,null,rgba(c,.07+energy*.08));
 toyFace(W*.5,H*.30+Math.sin(t*.002)*3,Math.min(23,H*.095)*(1+energy*.16),c,'ghost',energy);drawRipples(c,dt,35)
}
function drawOrbit(dt){
 let c=configs.orbit.color,cx=W/2,cy=H/2,R=Math.min(W,H)*.435;
 line(cx,cy,cx,cy-R*1.05,rgba(c,.55),1.4);
 for(let i=0;i<planets.length;i++){
 let p=planets[i],rad=R*(.25+.18*i),prev=p.phase;
 if(orbitRunning&&p.enabled){p.phase=(p.phase+dt*(settings.orbit.bpm/60)/p.beats)%1;if(p.phase<prev){p.flash=1;note(planetNotes[i],.18-i*.012,1.2,settings.orbit.tone,Math.sin(i)*.65)}}
 p.flash*=Math.pow(.025,dt);let angle=p.phase*Math.PI*2-Math.PI/2,x=cx+Math.cos(angle)*rad,y=cy+Math.sin(angle)*rad;
 circle(cx,cy,rad,null,rgba(c,p.enabled?.32+p.flash*.4:.07),p.flash>.1?2:1);
 if(p.enabled){glow(x,y,20+p.flash*34,c,.35+p.flash*.55);toyFace(x,y,7+i*.65+p.flash*2,['#f6c5d2','#fcda9c','#aeedd6','#d5c2ff','#b5dcfa'][i],'dot',p.flash);}else circle(x,y,4,null,rgba(c,.24));
 if(p.flash>.05)circle(cx,cy,rad+p.flash*10,null,rgba(c,p.flash*.4));
 g.fillStyle=rgba(c,.6);g.font='10px ui-monospace, monospace';g.fillText(p.beats+'B',cx+7,cy-rad+12);
 }
 glow(cx,cy,35,c,.55);toyFace(cx,cy,12,'#ffe4a2','dot');circle(cx,cy,18,null,rgba(c,.4))
}
function drawRain(dt,t){
 let c=configs.rain.color;if(rainRunning&&(!remoteId||!remoteVisual)){rainTimer-=dt;if(rainTimer<=0){spawnDrop(Math.random()*.92+.04,.20+Math.random()*.66);rainTimer=Math.max(.055,(1.8-settings.rain.density*.017)*(.6+Math.random()*.8))}}
 cloud(W*.22,H*.17,18,'rgba(193,224,255,.28)');cloud(W*.77,H*.18,21,'rgba(193,224,255,.25)');for(let i=0;i<10;i++){let y=H*(.22+i*.072);line(0,y,W,y,rgba(c,.024))}
 for(let i=drops.length-1;i>=0;i--){let d=drops[i];d.y+=d.speed*dt;if(d.y>=d.target){rainNote(d.x/W,d.target/H);drops.splice(i,1);continue}line(d.x,d.y-17,d.x,d.y,rgba(c,.42),1.1);glow(d.x,d.y,13,c,.24);toyFace(d.x,d.y,5.5,c,'drop')}
 drawRipples(c,dt,rainWaveSpeed());
 processRainInterference(t);
 for(let i=rainSparks.length-1;i>=0;i--){const s=rainSparks[i];s.age+=dt;if(s.age>=s.life){rainSparks.splice(i,1);continue}
  const fade=(1-s.age/s.life)*(.35+.65*s.strength);glow(s.x,s.y,12+s.age*22,'#e6ffff',fade*.7);circle(s.x,s.y,2.2+s.age*6,rgba('#e6ffff',fade*.8),rgba(c,fade*.4));}

}
function updateStage(){
 let label={ambient:'VOICE FIELD',gravity:'PARTICLE CHAMBER',echo:'WET FX BUS',orbit:'POLYRHYTHMIC SYSTEM',rain:'PRECIPITATION FIELD'};
 $('stageLabel').textContent=label[mode];let info='';
 if(mode==='ambient'){info=(remoteId?remoteVoiceCount:held.size)+'/4 TOUCH VOICES';if(ambientAuto)info+=' · AUTO';if(recordState==='recording')info+='  · REC '+(remoteId?remoteRecordProgress:Math.min(100,Math.round((performance.now()-recordStart)/1000/loopDuration()*100)))+'%';if(recordState==='playing')info+='  · LOOP';if(recordState==='paused')info+='  · LOOP READY'}
 if(mode==='gravity')info=(remoteId&&remoteVisual?.balls?remoteVisual.balls.length:balls.length)+' PARTICLES'+(gravityAuto?' · AUTO':'');
 if(mode==='echo')info=echoFileSource||remotePlayback==='FILE FX'?'FILE FX':(mic||remoteMicActive)?'MIC ACTIVE':echoDemo?'DEMO MODE':echoFileBuffer?'FILE READY':'INPUT OFF';
 if(mode==='orbit')info=settings.orbit.bpm+' BPM  · '+planets.filter(p=>p.enabled).length+' ACTIVE';
 if(mode==='rain')info=(rainRunning?'RAIN ON':(drops.length||ripples.length)?'RIPPLE TAIL':'RAIN OFF')+' · '+(settings.rain.interference>0?'GRAINS '+settings.rain.interference+'%':'GRAINS OFF');
 $('stageInfo').textContent=info;
}
let lastInfo=0,lastFrame=performance.now();
function tick(t){let dt=Math.min(.15,Math.max(0,(t-previous)/1000));previous=t;now=t;base();if(mode==='ambient'){if(!remoteId)autoAmbient(t);playLoop(t);drawAmbient(t)}else if(mode==='gravity')drawGravity(dt);else if(mode==='echo')drawEcho(t,dt);else if(mode==='orbit')drawOrbit(dt);else drawRain(dt,t);
 if(t-lastInfo>140){lastInfo=t;updateStage();if(embedded)updateStatus()}}
function frame(t){lastFrame=performance.now();tick(t);requestAnimationFrame(frame)}
window.addEventListener('hashchange',()=>setMode(location.hash.slice(1)));
setMode(configs[location.hash.slice(1)]?location.hash.slice(1):'ambient');resize();requestAnimationFrame(frame);
if(embedded)setInterval(()=>{const t=performance.now();if(t-lastFrame>170)tick(t)},75);

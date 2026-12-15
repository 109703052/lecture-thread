const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require('node:path').join(__dirname,'..','reader.js'),'utf8');
test('free playback follows occurrence boundaries, paragraphs, revisits and backward seeks',()=>{
 const state={segment:1,paragraph:0,notesFollow:true};let switches=[],selections=[];
 const context=vm.createContext({playbackRange:{free:true},savingEdits:new Set(),document:{activeElement:null},state,
 DATA:{segments:[{start:0,end:30},{start:0,end:10,sections:[{time:0,end:5},{time:5,end:10}]},{start:10,end:20,sections:[{time:11,end:20}]},{start:20,end:30,sections:[{time:20,end:30}]}]},
 showPlaybackSegment(i){switches.push(i);state.segment=i;state.paragraph=-1;},setParagraph(i){selections.push(i);state.paragraph=i;},$:()=>null});
 vm.runInContext(source.slice(source.indexOf('function syncPlaybackPosition('),source.indexOf('function showSegment(')),context);
 context.syncPlaybackPosition(5);assert.deepEqual(selections,[1]);
 context.syncPlaybackPosition(10);assert.deepEqual(switches,[2]);assert.equal(state.paragraph,0);
 context.syncPlaybackPosition(20);assert.deepEqual(switches,[2,3]);
 context.syncPlaybackPosition(2);assert.deepEqual(switches,[2,3,1]);
 context.playbackRange.free=false;context.syncPlaybackPosition(25);assert.equal(state.segment,1);
});
test('browsing the notes during video playback stops pulling them back to the playing section',()=>{
 const state={segment:1,paragraph:0,notesFollow:true};let selections=[];
 const context=vm.createContext({playbackRange:{free:true},savingEdits:new Set(),document:{activeElement:null},state,
 DATA:{segments:[{start:0,end:10},{start:0,end:10,sections:[{time:0,end:5},{time:5,end:10}]}]},
 showPlaybackSegment(){},setParagraph(i){selections.push(i);state.paragraph=i;},$:()=>null});
 vm.runInContext(source.slice(source.indexOf('function syncPlaybackPosition('),source.indexOf('function showSegment(')),context);
 state.notesFollow=false;context.syncPlaybackPosition(6);assert.deepEqual(selections,[]);
 state.notesFollow=true;context.syncPlaybackPosition(6);assert.deepEqual(selections,[1]);
});
test('the 閱讀稿 follow still turns to the next chapter while the notes are held',()=>{
 const state={segment:1,paragraph:0,follow:true,notesFollow:false};let switches=[],selections=[];
 const context=vm.createContext({playbackRange:{free:true},savingEdits:new Set(),document:{activeElement:null},state,
 DATA:{segments:[{start:0,end:20},{start:0,end:10,sections:[{time:0,end:5},{time:5,end:10}]},{start:10,end:20,sections:[{time:10,end:20}]}]},
 showPlaybackSegment(i){switches.push(i);state.segment=i;state.paragraph=-1;},setParagraph(i){selections.push(i);state.paragraph=i;},$:()=>null});
 vm.runInContext(source.slice(source.indexOf('function syncPlaybackPosition('),source.indexOf('function showSegment(')),context);
 // Inside the chapter the held notes stay where the reader scrolled them.
 context.syncPlaybackPosition(6);assert.deepEqual(switches,[]);assert.deepEqual(selections,[]);
 // Crossing into the next chapter turns the page so the 閱讀稿 can follow, and the notes follow again.
 context.syncPlaybackPosition(12);assert.deepEqual(switches,[2]);assert.deepEqual(selections,[0]);assert.equal(state.notesFollow,true);
 // With both follows paused the reader keeps its chapter.
 state.follow=false;state.notesFollow=false;context.syncPlaybackPosition(3);assert.deepEqual(switches,[2]);
});
test('choosing a section while the video shows seeks it and resumes following',()=>{
 const state={segment:1,paragraph:0,follow:false,notesFollow:false},calls=[],video={hidden:false};
 const context=vm.createContext({state,savingEdits:new Set(),playbackRange:{audio:false,seekTo:(t,keepPaused)=>calls.push(['seek',t,keepPaused])},
  DATA:{segments:[{},{sections:[{time:0,end:5},{time:7,end:10}]}]},$:s=>s==='#video-view'?video:null,
  updateFollowControl(){},setParagraph:i=>calls.push(['paragraph',i])});
 vm.runInContext(source.slice(source.indexOf('function seekSection('),source.indexOf('function scrollPlaybackSentence(')),context);
 assert.equal(context.seekSection(1),true);assert.deepEqual(calls,[['seek',7,true],['paragraph',1]]);
 assert.equal(state.follow,true);assert.equal(state.notesFollow,true);
 calls.length=0;video.hidden=true;assert.equal(context.seekSection(0),false);assert.deepEqual(calls,[]);
 video.hidden=false;context.playbackRange.audio=true;assert.equal(context.seekSection(0),false);
});
test('content refresh keeps every ancestor of the playing audio connected',()=>{
 function node(name){return {name,children:[],parentElement:null,hidden:false,attrs:{},className:'',removeAttribute(k){delete this.attrs[k]},append(n){this.children.push(n);n.parentElement=this},contains(n){return n===this||this.children.some(c=>c.contains(n))},remove(){const p=this.parentElement;p.children=p.children.filter(c=>c!==this);this.parentElement=null},insertAdjacentHTML(_,html){this.html=html}}}
 const pane=node('pane'),row=node('old-row'),slot=node('slot'),player=node('player'),oldText=node('old-text'),otherRow=node('other-row');
 pane.append(row);pane.append(otherRow);row.append(oldText);row.append(slot);slot.append(player);row.attrs['data-source']='9';slot.attrs['data-audio-source']='9';
 const context=vm.createContext({$:()=>player});vm.runInContext(source.slice(source.indexOf('function replaceContentKeepingAudio('),source.indexOf('function showPlaybackSegment(')),context);
 context.replaceContentKeepingAudio(pane,'new chapter');
 assert.equal(player.parentElement,slot);assert.equal(slot.parentElement,row);assert.equal(row.parentElement,pane);assert.equal(oldText.parentElement,null);assert.equal(otherRow.parentElement,null);assert.equal(row.attrs['data-source'],undefined);assert.equal(pane.html,'new chapter');
 context.replaceContentKeepingAudio(pane,'another chapter');assert.equal(player.parentElement,slot);assert.equal(slot.parentElement,row);assert.equal(pane.html,'another chapter');
});
test('paging during video playback seeks the running player instead of rebuilding the reader',()=>{
 const calls=[],video={hidden:false};
 const context=vm.createContext({savingEdits:new Set(),playbackRange:{audio:false,seekTo:(t,keepPaused)=>calls.push(['seek',t,keepPaused])},
  DATA:{segments:[{start:0,end:30},{start:0,end:10},{start:10,end:20}]},
  $:s=>s==='#video-view'?video:null,
  showPlaybackSegment:i=>calls.push(['playback',i]),setParagraph:i=>calls.push(['paragraph',i]),showSegment:i=>calls.push(['rebuild',i])});
 vm.runInContext(source.slice(source.indexOf('function pageSegment('),source.indexOf('function showSegment(')),context);
 context.pageSegment(2);assert.deepEqual(calls,[['playback',2],['seek',10,true],['paragraph',0]]);
 calls.length=0;context.pageSegment(0);assert.deepEqual(calls,[['rebuild',0]]);
 calls.length=0;video.hidden=true;context.pageSegment(1);assert.deepEqual(calls,[['rebuild',1]]);
 calls.length=0;video.hidden=false;context.playbackRange.audio=true;context.pageSegment(1);assert.deepEqual(calls,[['rebuild',1]]);
 calls.length=0;context.playbackRange=null;context.pageSegment(1);assert.deepEqual(calls,[['rebuild',1]]);
});
test('reload reopens the visible video at its saved time, speed and pause state',()=>{
 const store=new Map(),calls=[],video={readyState:4,currentTime:345.6,playbackRate:1.75,paused:true},view={hidden:false};
 const context=vm.createContext({DATA:{media_kind:'video'},VIDEO_KEY:'k',playbackRange:{audio:false,start:10},youtubePlayer:null,
  sessionStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
  $:s=>s==='#video-view'?view:s==='#lesson-video'?video:null,playRange:(...args)=>calls.push(args)});
 vm.runInContext(source.slice(source.indexOf('function videoState('),source.indexOf('function hideVideo(')),context);
 context.saveVideoState();context.restoreVideoState();
 assert.equal(calls.length,1);const [start,end,,slot,resume]=calls[0];
 assert.equal(start,345.6);assert.ok(end>start);assert.equal(slot,null);assert.deepEqual({...resume},{rate:1.75,paused:true});
 view.hidden=true;context.saveVideoState();assert.equal(store.has('k'),false);
 calls.length=0;context.restoreVideoState();assert.equal(calls.length,0);
 store.set('k','{broken');context.restoreVideoState();assert.equal(calls.length,0);
});

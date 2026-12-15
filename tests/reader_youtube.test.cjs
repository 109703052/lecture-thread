const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('reader.js','utf8');
function harness(){
 const elements=new Map(),intervals=new Map();let options,clock=0;
 const $=s=>{if(!elements.has(s))elements.set(s,{hidden:false,textContent:'',classList:{add(){}},append(){}});return elements.get(s);};
 const player={time:10,status:1,getCurrentTime(){return this.time},getPlayerState(){return this.status},getPlaybackRate(){return 1},loadVideoById(v){this.loaded=v},pauseVideo(){this.status=2},destroy(){this.destroyed=true}};
 const c=vm.createContext({DATA:{youtube_source_id:'AP9JV9cCZTk'},$,location:{origin:'https://example.test'},document:{createElement(){return {}}},performance:{now:()=>clock},PLAYBACK_TAIL:.3,
  setInterval(fn){intervals.set(1,fn);return 1},clearInterval(id){intervals.delete(id)},updateSpeaking(){},syncPlaybackPosition(){},updateMediaVisibility(){},youtubeAt:t=>'https://youtube.test/'+t,stamp:t=>String(t),
  window:{YT:{Player:function(m,o){options=o;return player}}}});
 vm.runInContext('let playbackRequest=0,playbackRange=null,youtubePlayer=null,youtubePoll=null; function stopVideo(){playbackRequest++;clearInterval(youtubePoll);if(youtubePlayer)youtubePlayer.destroy();}',c);
 vm.runInContext(source.slice(source.indexOf('let youtubeAPI=null;')),c);
 return {c,player,$,get options(){return options},tick(t){player.time=t;clock+=100;intervals.get(1)?.()}};
}
test('YouTube segment pauses at its boundary and resumes freely',async()=>{
 const h=harness();await h.c.playYouTubeRange(10,12,'此句');h.options.events.onReady({target:h.player});
 assert.equal(h.player.loaded.startSeconds,10);assert.equal(h.$('#video-view').hidden,false);
 for(let t=10;t<12.5;t+=.1)h.tick(t);
 assert.equal(h.player.status,2);
 h.options.events.onStateChange({data:1});h.player.status=1;h.tick(13);
 assert.equal(h.player.status,1);
});
test('YouTube drags that buffer before playing still release the range',async()=>{
 for(const target of [80,2]){
  const h=harness();await h.c.playYouTubeRange(10,20,'此段');h.options.events.onReady({target:h.player});
  // The first load buffers at the start time before it plays; that is not a jump.
  h.player.status=3;h.tick(9.9);h.tick(10);h.player.status=1;for(let t=10;t<11;t+=.1)h.tick(t);
  assert.equal(vm.runInContext('playbackRange.free',h.c),false);
  // Dragging to an unloaded spot buffers there before playing on.
  h.player.status=3;h.tick(target);h.player.status=1;h.tick(target+.1);
  assert.equal(vm.runInContext('playbackRange.free',h.c),true,`drag to ${target}`);assert.equal(h.player.status,1);
 }
});
test('YouTube pending load cannot revive a stopped selection',async()=>{
 const h=harness();const pending=h.c.playYouTubeRange(10,12,'此句');h.c.stopVideo();await pending;
 assert.equal(h.options,undefined);
});
test('YouTube embed errors retain a usable original-video link',async()=>{
 const h=harness();await h.c.playYouTubeRange(10,12,'此句');h.options.events.onError();
 assert.match(h.$('#video-message').textContent,/無法嵌入/);assert.match(h.$('#video-youtube').href,/10/);
});

test('YouTube sentence seeking reuses the player, including a pending initial load',async()=>{
 const h=harness();h.player.seekTo=function(t){this.time=t;};h.player.playVideo=function(){this.status=1;};
 const pending=h.c.playYouTubeRange(10,12,'此句');vm.runInContext('playbackRange.seekTo(42)',h.c);await pending;
 h.options.events.onReady({target:h.player});assert.equal(h.player.loaded.startSeconds,42);
 vm.runInContext('playbackRange.seekTo(70)',h.c);assert.equal(h.player.time,70);assert.equal(h.player.status,1);
 h.tick(80);assert.equal(h.player.status,1);assert.equal(h.player.destroyed,undefined);
});
test('YouTube paging keeps a paused player paused but resumes a playing one',async()=>{
 const h=harness();let plays=0;h.player.seekTo=function(t){this.time=t;};h.player.playVideo=function(){plays++;this.status=1;};
 await h.c.playYouTubeRange(10,12,'此句');h.options.events.onReady({target:h.player});
 h.player.status=2;vm.runInContext('playbackRange.seekTo(70,true)',h.c);assert.equal(h.player.time,70);assert.equal(plays,0);
 h.player.status=1;vm.runInContext('playbackRange.seekTo(90,true)',h.c);assert.equal(h.player.time,90);assert.equal(plays,1);
});
test('YouTube resume cues a paused video and restores its speed',async()=>{
 const h=harness();let rate=1;h.player.cueVideoById=function(v){this.cued=v};h.player.setPlaybackRate=r=>{rate=r};
 await h.c.playYouTubeRange(345,346,'影片',{rate:1.75,paused:true});h.options.events.onReady({target:h.player});
 assert.equal(h.player.cued.startSeconds,345);assert.equal(h.player.loaded,undefined);
 h.options.events.onStateChange({data:5,target:h.player});assert.equal(rate,1.75);
 assert.equal(vm.runInContext('playbackRange.free',h.c),true);
});

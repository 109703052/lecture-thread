// Logic regression with synthetic geometry: where following playback puts the playing sentence, and the
// 影片在左 section list. Not browser coverage.
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require('node:path').join(__dirname,'..','reader.js'),'utf8');

// The pane shows y 0..1012 with a 50px header: the visible text runs from 62 to 1000 (938px), so the reading
// line sits at 62 + 938 * .3 = 343.4 and a sentence moves back up once it starts below 62 + 938 * .7 = 718.6.
function follow(){
 const scrolls=[],group={},pane={clientHeight:1012,scrollTop:1000,getBoundingClientRect:()=>({top:0,bottom:1012}),scrollTo({top}){scrolls.push(top);}};
 let target=null;
 const c=vm.createContext({speakingSource:5,speakingReadingSentence:null,lastAutoFollowTarget:null,lastAutoFollowGroup:null,matchMedia:()=>({matches:true}),
  $:s=>s==='#sources'?pane:s==='.transcript-header'?{offsetHeight:50}:s.startsWith('.utterance[')?target:null});
 vm.runInContext(source.slice(source.indexOf('function scrollPlaybackSentence('),source.indexOf('function updateSpeaking(')),c);
 const at=(top,bottom=top+40,force=false)=>{
  target={getBoundingClientRect:()=>({top,bottom}),closest:s=>s==='.transcript-group'?group:null};
  scrolls.length=0;c.scrollPlaybackSentence(force);return scrolls.length?Math.round((scrolls[0]-pane.scrollTop)*10)/10:null;
 };
 return at;
}
test('following playback keeps the playing sentence on a reading line a third of the way down',()=>{
 const at=follow(),moved=top=>Math.round((top-343.4)*10)/10;
 // 回到播放位置 and a new paragraph put the sentence on the line, leaving what came before in view above it.
 assert.equal(at(100,140,true),moved(100));
 // Between the line and 70% it stays put while it is read.
 assert.equal(at(400),null);assert.equal(at(700),null);
 // Past 70%, off screen, or cut off at the bottom well below the line, it moves back up to the line.
 assert.equal(at(730),moved(730));assert.equal(at(1100,1140),moved(1100));assert.equal(at(-200,-160),moved(-200));
 assert.equal(at(500,1200),moved(500));
 // A long sentence that already starts near the line is not pulled back to its beginning.
 assert.equal(at(360,1300),null);
});
test('影片在左 lists the chapter sections and a click without a running video starts it there',()=>{
 const calls=[],state={segment:1,paragraph:-1,follow:false,notesFollow:false};
 const c=vm.createContext({state,DATA:{media_duration:600,segments:[{},{end:200,sections:[{time:10,end:40,heading:'甲<乙',source_ids:[1]},{time:40,end:90,heading:'丙',source_ids:[]}]}]},
  stamp:t=>'t'+t,esc:s=>String(s).replace(/</g,'&lt;'),seekSection:i=>(calls.push(['seek',i]),false),updateFollowControl(){},
  playRange:(...a)=>calls.push(['play',...a.slice(0,3),a[4]]),setParagraph:i=>calls.push(['paragraph',i])});
 vm.runInContext(source.slice(source.indexOf('function sectionListHTML('),source.indexOf('function scrollPlaybackSentence(')),c);
 const html=c.sectionListHTML(c.DATA.segments[1]);
 assert.match(html,/data-section-jump="0" ><time>t10<\/time><span>甲&lt;乙<\/span>/);assert.match(html,/data-section-jump="1" disabled>/);
 const plain=()=>JSON.parse(JSON.stringify(calls));
 c.jumpToSection(0);
 assert.deepEqual(plain(),[['seek',0],['play',10,600,'影片',{rate:1,paused:false}],['paragraph',0]]);
 assert.equal(state.follow,true);assert.equal(state.notesFollow,true);
 calls.length=0;c.jumpToSection(1);assert.deepEqual(plain(),[['seek',1]]);
 c.DATA.media_kind='audio';assert.equal(c.sectionListHTML(c.DATA.segments[1]),'');
});

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const source = fs.readFileSync(require('node:path').join(__dirname, '..', 'reader.js'), 'utf8');
function sizing(width=1440) {
 const attrs={};
 const root={clientHeight:600,style:{setProperty(k,v){this[k]=v}}};
 const context=vm.createContext({window:{innerWidth:width},$:key=>key==='#reading'?root:{setAttribute(k,v){attrs[k]=v}}});
 vm.runInContext('let splitFraction=.45;'+source.slice(source.indexOf('function setSplit('),source.indexOf('function updateMediaVisibility(')),context);
 return {context,root,attrs};
}
test('split clamps both extremes and announces the desktop divider direction',()=>{
 const {context:c,root,attrs}=sizing();
 c.setSplit(.95);assert.equal(root.style['--media-share'],.7);assert.equal(attrs['aria-valuenow'],70);assert.equal(attrs['aria-orientation'],'vertical');
 c.setSplit(.01);assert.equal(root.style['--media-share'],.2);
});
test('mobile divider uses the horizontal orientation; hidden reading is not resized',()=>{
 const {context:c,root,attrs}=sizing(390);
 c.setSplit(.45);assert.equal(attrs['aria-orientation'],'horizontal');
 root.clientHeight=0;c.setSplit(.6);assert.equal(root.style['--media-share'],.45);
});
test('overview follows slide occurrences including revisits and annotation changes',()=>{
 const view={dataset:{},innerHTML:''},caption={};
 const context=vm.createContext({DATA:{segments:[{image:null},{image:'a.jpg',title:'First',start:0,end:10},{image:'b.jpg',title:'Next',start:10,end:20},{image:'a-revisit.jpg',title:'Revisit',start:20,end:30}]},state:{segment:0},esc:s=>s,$:key=>key==='#slide-view'?view:caption});
 vm.runInContext(source.slice(source.indexOf('function syncReadingSlide('),source.indexOf("document.addEventListener('click',e=>{",source.indexOf('function syncReadingSlide('))),context);
 context.syncReadingSlide({time:10});assert.equal(view.dataset.image,'b.jpg');
 context.syncReadingSlide({time:20});assert.equal(view.dataset.image,'a-revisit.jpg');assert.equal(caption.textContent,'Revisit');
 context.state.segment=1;context.syncReadingSlide({time:22});assert.equal(view.dataset.image,'a.jpg');
});
function drawer(width=1440) {
 const elements={};const listeners={};let focused=0;const bodyClasses=new Set();
 for(const id of ['#chapter-nav','#chapter-dock','#toggle-nav','#chapter-tab','#search','#sources','#transcript-divider','#toggle-transcript','#close-transcript'])elements[id]={hidden:true,attrs:{},classList:{toggle(){}},setAttribute(k,v){this.attrs[k]=v},contains(el){return el===this},focus(){focused++},addEventListener(type,fn){listeners[type]=fn}};
 const layout={clientHeight:800,style:{setProperty(k,v){this[k]=v}},classList:{toggle(){}}};
 const body={classList:{toggle(name,on){if(on)bodyClasses.add(name);else bodyClasses.delete(name)}}};
 const document={activeElement:null,body,querySelector(){return layout}};
 let saves=0;
 const context=vm.createContext({DATA:{},$:key=>elements[key],document,window:{innerWidth:width},scrollTranscript(){},persistLayoutPreferences(){saves++}});
 vm.runInContext('let navPinned=false,navCollapsed=null,transcriptFraction=null,transcriptOpen=false;'+source.slice(source.indexOf('function setNav('),source.indexOf('function syncReadingSlide(')),context);
 return {context,elements,layout,listeners,focusCount:()=>focused,bodyClasses,saves:()=>saves};
}
test('drawer height stays bounded and retains its ratio when reopened',()=>{
 const {context:c,elements,layout}=drawer();
 c.setTranscript(true);const initial=layout.style['--transcript-height'];
 c.setTranscriptHeight(.95);assert.ok(parseFloat(layout.style['--transcript-height'])<=786*.7);
 assert.equal(elements['#transcript-divider'].hidden,false);
 const expanded=layout.style['--transcript-height'];c.setTranscript(false);assert.equal(elements['#transcript-divider'].hidden,true);
 c.setTranscript(true);assert.equal(layout.style['--transcript-height'],expanded);assert.notEqual(initial,expanded);
 layout.clientHeight=280;c.setTranscriptHeight(.7);assert.ok(parseFloat(layout.style['--transcript-height'])<=86);
});
test('wide screens keep the chapter list docked and the button only narrows it',()=>{
 const {context:c,elements,listeners,focusCount,bodyClasses,saves}=drawer(1440);
 assert.equal(listeners.pointerenter,undefined);
 c.setNav(false);assert.equal(elements['#chapter-nav'].hidden,false);assert.equal(elements['#chapter-nav'].inert,false);
 assert.ok(bodyClasses.has('nav-collapsed'));assert.equal(elements['#toggle-nav'].attrs['aria-expanded'],'false');
 c.setNav(true);assert.ok(!bodyClasses.has('nav-collapsed'));assert.equal(elements['#toggle-nav'].attrs['aria-expanded'],'true');
 assert.equal(focusCount(),0);assert.equal(saves(),2);assert.equal(vm.runInContext('navCollapsed',c),false);
});
test('phones open the chapter list as a drawer that changes state immediately and never opens on hover',()=>{
 const {context:c,elements,listeners,focusCount,bodyClasses}=drawer(390);
 assert.equal(listeners.pointerenter,undefined);
 c.setNav(true);assert.equal(elements['#chapter-nav'].hidden,false);assert.equal(elements['#chapter-nav'].inert,false);assert.equal(focusCount(),1);assert.ok(bodyClasses.has('nav-open'));
 c.setNav(false);assert.equal(elements['#chapter-nav'].hidden,true);assert.equal(elements['#chapter-nav'].inert,true);assert.ok(!bodyClasses.has('nav-open'));
 c.setNav(true);assert.equal(elements['#chapter-tab'].attrs['aria-expanded'],'true');
});

function preferences(storage) {
 const elements={
  '#reading':{clientHeight:600,style:{setProperty(){}}},
  '#media-divider':{setAttribute(){}},'#transcript-divider':{setAttribute(){}},
  '#layout-storage-status':{hidden:true,textContent:''}
 };
 const layout={clientHeight:800,style:{setProperty(){}}};
 const c=vm.createContext({DATA:{youtube_id:'course-a'},localStorage:storage,$:key=>elements[key],window:{innerWidth:1440},document:{querySelector(){return layout}}});
 vm.runInContext('let splitFraction=.45,transcriptFraction=null,transcriptWidthFraction=null,transcriptOpen=false;'+source.slice(source.indexOf('const LAYOUT_KEY='),source.indexOf('let manualEdits='))+source.slice(source.indexOf('function setSplit('),source.indexOf('function updateMediaVisibility('))+source.slice(source.indexOf('function setTranscriptHeight('),source.indexOf('function syncReadingSlide(')),c);
 return {c,layout,elements,values:()=>JSON.parse(vm.runInContext('JSON.stringify([splitFraction,transcriptFraction])',c)),widthFraction:()=>vm.runInContext('transcriptWidthFraction',c)};
}
test('explicit layout changes survive a fresh page; resize does not overwrite preferred height',()=>{
 const data=new Map();const storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)};
 const first=preferences(storage);first.c.setSplit(.57,true);first.c.setTranscriptHeight(.6,true);
 const saved=data.get('lecturethread:layout:v1:course-a');
 first.layout.clientHeight=280;first.c.setTranscriptHeight(.6);assert.equal(data.get('lecturethread:layout:v1:course-a'),saved);
 const reopened=preferences(storage);reopened.c.restoreLayoutPreferences();assert.deepEqual(reopened.values(),[.57,.6]);
});
test('invalid or unavailable layout storage keeps valid defaults and does not block resizing',()=>{
 for(const value of ['{broken','null','{"schema":2,"slideFraction":0.6}','{"schema":1,"slideFraction":"0.6","transcriptFraction":999}']){
  const page=preferences({getItem:()=>value});page.c.restoreLayoutPreferences();assert.deepEqual(page.values(),[.45,null]);
 }
 const page=preferences({getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}});
 page.c.restoreLayoutPreferences();page.c.setSplit(.55,true);page.c.setTranscriptHeight(.5,true);
 assert.deepEqual(page.values(),[.55,.5]);assert.equal(page.elements['#layout-storage-status'].hidden,false);
});
test('transcript open state survives a fresh page and old preferences remain compatible',()=>{
 const data=new Map(),storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)};
 const first=preferences(storage);vm.runInContext('transcriptOpen=true;persistLayoutPreferences()',first.c);
 const reopened=preferences(storage);reopened.c.restoreLayoutPreferences();assert.equal(vm.runInContext('transcriptOpen',reopened.c),true);
 vm.runInContext('transcriptOpen=false;persistLayoutPreferences()',reopened.c);
 const closed=preferences(storage);closed.c.restoreLayoutPreferences();assert.equal(vm.runInContext('transcriptOpen',closed.c),false);
});

test('the page stores its own default height, so a later wide screen can still choose one; the 三欄 width survives',()=>{
 for(const [stored,expected] of [[.34,null],[.44,null],[.37,.37]]){
  const page=preferences({getItem:()=>JSON.stringify({schema:1,transcriptFraction:stored})});page.c.restoreLayoutPreferences();assert.equal(page.values()[1],expected);
 }
 const data=new Map(),storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)};
 const first=preferences(storage);vm.runInContext('transcriptWidthFraction=.42;persistLayoutPreferences()',first.c);
 const reopened=preferences(storage);reopened.c.restoreLayoutPreferences();assert.equal(reopened.widthFraction(),.42);
 const junk=preferences({getItem:()=>'{"schema":1,"transcriptWidthFraction":0.9}'});junk.c.restoreLayoutPreferences();assert.equal(junk.widthFraction(),null);
 // .36 is 三欄's default that older pages stored by themselves; it must not hide 影片在左's own default.
 const stale=preferences({getItem:()=>'{"schema":1,"transcriptWidthFraction":0.36}'});stale.c.restoreLayoutPreferences();assert.equal(stale.widthFraction(),null);
});
test('the layout choice is shared by every course and falls back to 上下',()=>{
 for(const [stored,expected] of [['b','b'],['c','c'],['d','d'],['e','e'],['x','a'],[null,'a']]){
  const page=preferences({getItem:k=>k==='lecturethread:wide-layout'?stored:null});assert.equal(page.c.savedLayoutChoice(),expected);
 }
 assert.equal(preferences({getItem(){throw Error('blocked')}}).c.savedLayoutChoice(),'a');
});

function layouts(width,choice,height=900,transcriptOpen=true){
 const attrs={},bar={title:'',setAttribute(k,v){attrs[k]=v}},sources={hidden:!transcriptOpen};
 const layout={clientHeight:height-60,clientWidth:width,dataset:choice?{layout:choice}:{},style:{setProperty(k,v){this[k]=v}}};
 const c=vm.createContext({DATA:{reading_paragraphs:[{}]},$:key=>key==='#transcript-divider'?bar:key==='#sources'?sources:null,document:{querySelector(){return layout}},window:{innerWidth:width,innerHeight:height},persistLayoutPreferences(){}});
 vm.runInContext('let transcriptFraction=null,transcriptWidthFraction=null;'+source.slice(source.indexOf('// Wide screens can move the 閱讀稿'),source.indexOf('function setTranscript(')),c);
 return {c,layout,attrs,bar};
}
test('wide layouts apply only where they fit, and the divider follows the 閱讀稿 edge',()=>{
 const three=layouts(2560,'b');assert.equal(three.c.activeLayout(),'b');three.c.sizeTranscript();
 assert.equal(three.layout.style['--transcript-width'],'922px');assert.equal(three.layout.style['--transcript-height'],undefined);
 assert.equal(three.attrs['aria-orientation'],'vertical');assert.equal(three.attrs['aria-label'],'調整閱讀稿寬度');assert.match(three.bar.title,/^左右拖曳/);
 const narrow=layouts(1700,'b');assert.equal(narrow.c.activeLayout(),'a');narrow.c.sizeTranscript();
 assert.ok(narrow.layout.style['--transcript-height']);assert.equal(narrow.attrs['aria-orientation'],'horizontal');assert.equal(narrow.attrs['aria-label'],'調整閱讀稿高度');
 const side=layouts(1280,'c');assert.equal(side.c.activeLayout(),'c');side.c.sizeTranscript();
 assert.equal(side.layout.style['--transcript-width'],undefined);assert.equal(side.layout.style['--transcript-height'],undefined);
 assert.equal(layouts(1100,'c').c.activeLayout(),'a');assert.equal(layouts(2560).c.activeLayout(),'a');
});
test('very wide 上下 screens give the 閱讀稿 half the height until the reader picks one',()=>{
 const wide=layouts(2560,'a',1440);wide.c.sizeTranscript();assert.equal(wide.layout.style['--transcript-height'],'683px');
 const picked=layouts(2560,'a',1440);vm.runInContext('transcriptFraction=.3',picked.c);picked.c.sizeTranscript();assert.equal(parseFloat(picked.layout.style['--transcript-height']),1366*.3);
 const laptop=layouts(1440,'a',900);laptop.c.sizeTranscript();assert.equal(parseFloat(laptop.layout.style['--transcript-height']),826*.34);
});
test('影片＋閱讀稿 sizes the 閱讀稿 like 上下 and drops the notes only while the 閱讀稿 is open',()=>{
 const page=layouts(2560,'d',1440);assert.equal(page.c.activeLayout(),'d');page.c.sizeTranscript();
 assert.ok(Math.abs(parseFloat(page.layout.style['--transcript-height'])-1366*.42)<.01);assert.equal(page.attrs['aria-orientation'],'horizontal');
 assert.equal(page.c.videoOnly(),true);assert.equal(layouts(2560,'d',1440,false).c.videoOnly(),false);
 const shared=layouts(2560,'d',1440);vm.runInContext('transcriptFraction=.3',shared.c);shared.c.sizeTranscript();assert.equal(parseFloat(shared.layout.style['--transcript-height']),1366*.3);
 const small=layouts(1100,'d');assert.equal(small.c.activeLayout(),'a');assert.equal(small.c.videoOnly(),false);
});
test('影片在左 puts the 閱讀稿 in a 40% column, drops the notes, and shares a width the reader drags with 三欄',()=>{
 const page=layouts(2560,'e',1440);assert.equal(page.c.activeLayout(),'e');page.c.sizeTranscript();
 assert.equal(page.layout.style['--transcript-width'],'1024px');assert.equal(page.layout.style['--transcript-height'],undefined);
 assert.equal(page.attrs['aria-orientation'],'vertical');assert.equal(page.attrs['aria-label'],'調整閱讀稿寬度');
 assert.equal(page.c.videoOnly(),true);assert.equal(layouts(2560,'e',1440,false).c.videoOnly(),false);
 // Each layout keeps its own default until the reader drags; then both use that width.
 const three=layouts(2560,'b',1440);three.c.sizeTranscript();assert.equal(three.layout.style['--transcript-width'],'922px');
 page.c.setTranscriptWidth(.3,true);page.c.sizeTranscript();assert.equal(page.layout.style['--transcript-width'],'768px');
 vm.runInContext('transcriptWidthFraction=.3',three.c);three.c.sizeTranscript();assert.equal(three.layout.style['--transcript-width'],'768px');
 const small=layouts(1500,'e');assert.equal(small.c.activeLayout(),'a');assert.equal(small.c.videoOnly(),false);
});
test('the 三欄 column stays between a quarter and half of the page',()=>{
 const page=layouts(2560,'b');
 page.c.setTranscriptWidth(.9);assert.equal(page.layout.style['--transcript-width'],'1280px');assert.equal(page.attrs['aria-valuenow'],50);
 page.c.setTranscriptWidth(.05);assert.equal(page.layout.style['--transcript-width'],'640px');assert.equal(vm.runInContext('transcriptWidthFraction',page.c),null);
 page.c.setTranscriptWidth(.05,true);assert.equal(vm.runInContext('transcriptWidthFraction',page.c),.25);
});

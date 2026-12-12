const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require('node:path').join(__dirname,'..','reader.js'),'utf8');
const start=source.indexOf('// notes-markdown:start'),end=source.indexOf('// notes-markdown:end');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const context=vm.createContext({esc});
vm.runInContext(source.slice(start,end),context);
const md=text=>context.notesHTML(text);

test('plain notes keep their paragraphs and line breaks',()=>{
 assert.equal(md('第一段\n同一段第二行\n\n第二段'),'<p>第一段<br>同一段第二行</p><p>第二段</p>');
});

test('lists, nesting, numbering and continuation lines',()=>{
 assert.equal(md('步驟：\n1. 寫 log\n2. 寫 memtable\n  - 用 skip list\n  繼續說明'),
  '<p>步驟：</p><ol><li>寫 log</li><li>寫 memtable<ul><li>用 skip list<br>繼續說明</li></ul></li></ol>');
 assert.equal(md('3. 第三步\n4. 第四步'),'<ol start="3"><li>第三步</li><li>第四步</li></ol>');
});

test('bold, code, subheadings, callouts and tables',()=>{
 assert.equal(md('#### 小標\n**memtable** 用 `put(key, value)`'),'<h3>小標</h3><p><strong>memtable</strong> 用 <code>put(key, value)</code></p>');
 assert.equal(md('> **整理補充**：斷電就消失'),'<blockquote><p><strong>整理補充</strong>：斷電就消失</p></blockquote>');
 assert.equal(md('| 層 | L0 |\n|---|---|\n| 容量 | 8 MB |'),
  '<div class="note-table"><table><thead><tr><th>層</th><th>L0</th></tr></thead><tbody><tr><td>容量</td><td>8 MB</td></tr></tbody></table></div>');
});

test('notes cannot inject markup and stray symbols stay literal',()=>{
 assert.equal(md('<img src=x onerror=alert(1)> a*b ** c'),'<p>&lt;img src=x onerror=alert(1)&gt; a*b ** c</p>');
 assert.equal(md('**<b>x</b>**'),'<p><strong>&lt;b&gt;x&lt;/b&gt;</strong></p>');
 assert.equal(md('| 不是表格 |\n下一行'),'<p>| 不是表格 |<br>下一行</p>');
});

test('the original-words popup can be switched off and the choice is remembered',()=>{
 const a=source.indexOf('// source-peek-toggle:start'),b=source.indexOf('// source-peek-toggle:end');
 const store={},hidden=[];let created=null;
 const follow={after(el){created=el;}};
 const makeButton=()=>({attrs:{},listeners:{},setAttribute(k,v){this.attrs[k]=v;},addEventListener(k,f){this.listeners[k]=f;}});
 const ctx=vm.createContext({
  localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v;}},
  document:{createElement:()=>makeButton()},
  $:s=>s==='#follow'?follow:s==='#peek-toggle'?created:null,
  hideSourcePeek:()=>hidden.push(1)});
 vm.runInContext(source.slice(a,b),ctx);
 assert.equal(created.textContent,'原話提示：開');assert.equal(created.attrs['aria-pressed'],'true');
 created.listeners.click();
 assert.equal(created.textContent,'原話提示：關');assert.equal(store['lecturethread:source-peek'],'off');assert.equal(hidden.length,1);
 assert.equal(vm.runInContext('sourcePeekOn',ctx),false);
 const again=vm.createContext({localStorage:{getItem:k=>store[k]??null,setItem(){}},document:{createElement:()=>makeButton()},
  $:s=>s==='#follow'?follow:s==='#peek-toggle'?created:null,hideSourcePeek(){}});
 created=null;vm.runInContext(source.slice(a,b),again);
 assert.equal(created.textContent,'原話提示：關','a reload keeps the reader\'s choice');
});

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const src=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).sort((a,b)=>b.length-a.length)[0];
new vm.Script(src);
const line=n=>src.split('\n').find(x=>x.startsWith('function '+n+'('));
const context={sessionStorage:{getItem:()=>null},document:{createElement:()=>({style:{},append(){}})},confirm:()=>true};
vm.createContext(context);
vm.runInContext(['iqCleanBlocks','iqPlanStart','iqPlanEnd','iqPlanType','iqPlanMinutes','iqPlanSort','iqPlanSig','iqPlanIdentity','iqPlanProblems','iqPlanOverlap','iqNightDate','iqPlanSaved','iqNativeText'].map(line).join('\n')+'\n'+src.slice(src.indexOf('function iqCategories()'),src.indexOf('// IQRA AI Connect:')),context);
const rows=[
 {id:'a',subject:'Zoology',title:'Lecture 5',taskType:'lecture',start:'08:00',end:'09:00',chapterId:'zoo-3',lecNumber:5},
 {id:'b',subject:'Break',title:'Breakfast',taskType:'break'},
 {id:'c',subject:'Tuition',title:'Tuition',start:'17:15',end:'18:45'},
 {id:'d',subject:'Practice',title:'DPP',taskType:'dpp',done:true},
 {id:'e',subject:'Test',title:'AITS',start:'11:00',end:'12:00'}];
const result=context.iqGroups(rows,b=>'<input type="checkbox">'+context.iqClock(b)+b.title);
assert.equal(result.match(/checkbox/g).length,4);
assert.doesNotMatch(result,/08:00|Breakfast/);
assert.match(result,/17:15/);assert.match(result,/11:00/);assert.match(result,/DPPs 1\/1/);
assert.equal(context.iqCleanBlocks(rows).length,5);
const date='2026-12-23',today='2026-12-24',s={chapters:[],salahTimes:{fajr:'05:50'},mistakes:[{note:'weak topic'}],timetablesByDate:{['day-'+date]:rows}};
const el={append(x){this.child=x}};
Object.assign(context,{iqDate:()=>date,iqNightBlocks:()=>rows,iqNightConfirmed:()=>false,iqNightStateNow:()=>s,iqNightSave:ops=>{s.timetablesByDate['day-'+today]=ops[0].v}});
for(let i=0;i<2;i++){context.iqNightReview(el,s,today);el.child.onclick()}
const plan=s.timetablesByDate['day-'+today];
assert.equal(plan.filter(b=>b.chapterId==='zoo-3').length,1);
assert.ok(plan.some(b=>b.title==='Daily revision test'));
assert.ok(plan.some(b=>b.title.includes('weak topic')));
assert.ok(plan.some(b=>b.startTime==='17:15'&&b.endTime==='18:45'));
assert.ok(plan.some(b=>b.title==='Fajr'));
assert.equal(context.iqStudyMinutes(plan),120);
console.log('Web checklist, fixed times, repeated carry-over and Night Planner passed');

const prayer={id:'prayer',title:'Dhuhr',subject:'Salah',start:'08:15',end:'08:30'};
assert.equal(context.iqPlanProblems([rows[0],prayer]).length,0);
assert.ok(context.iqPlanProblems([{...rows[4],start:'08:00'},prayer]).length);

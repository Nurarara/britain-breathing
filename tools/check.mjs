import {ROWS,W,H} from '../src/grid.js'; import {SAVED} from '../src/snapshot.js';
const r=ROWS.split('/');let n=0,bad=[];const c={};r.forEach((s,i)=>{let w=0;for(const m of s.matchAll(/(\d*)([a-n.])/g)){const k=+(m[1]||1);w+=k;if(m[2]!='.'){n+=k;c[m[2]]=(c[m[2]]||0)+k}}if(w>W)bad.push([i,w])});
console.log(r.length,H,n,'expect 16461',bad,c);
const b=SAVED.split('|');console.log(b.length,b.map((x,i)=>x.length!=300?[i,x.length]:0).filter(Boolean));
b.forEach((x,i)=>{for(let k=0;k<15;k++){const v=[...Array(10)].map((_,j)=>parseInt(x.substr(k*20+j*2,2),36));const s=v.slice(1).reduce((a,b)=>a+b);if(s<96||s>104)console.log('mix sum',i,k,s,v)}})

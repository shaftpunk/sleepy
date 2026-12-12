// Numerical reference extracted unchanged from the offline conditional experiment.
const M=60000,D=M*1440;const day=(t:number)=>{const d=new Date(t);return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/D}
const hour=(t:number)=>new Date(t).getHours()
const sum=(a:number[])=>a.reduce((s,v)=>s+v,0)
const mean=(a:number[])=>a.length?sum(a)/a.length:null
const q=(a:number[],p=.5)=>{if(!a.length)return null
  const b=a.slice().sort((x,y)=>x-y),i=(b.length-1)*p
  return b[Math.floor(i)]+(i%1)*(b[Math.ceil(i)]-b[Math.floor(i)])
}const avg=(a,fn)=>mean(a.map(fn));function ridge(train,f,night=false){let vec=x=>[1,Math.log1p(x.duration),x.prior/120,x.tod/12,x.slot/4,Math.log1p(x.relative),x.total/180,x.age/16,...(night?x.night.map((v,i)=>v/[3,60,300,600][i]):[])],v=vec(f),p=v.length,a=Array.from({length:p},(_,i)=>Array.from({length:p+1},(_,j)=>j===i?(i?20:.001):0));for(let x of train){let z=vec(x.f);for(let i=0;i<p;i++){for(let j=0;j<p;j++)a[i][j]+=z[i]*z[j];a[i][p]+=z[i]*x.w;}}for(let i=0;i<p;i++){let d=a[i][i];for(let j=i;j<=p;j++)a[i][j]/=d;for(let k=0;k<p;k++)if(k!==i){let d=a[k][i];for(let j=i;j<=p;j++)a[k][j]-=d*a[i][j];}}return Math.max(15,Math.min(300,v.reduce((s,x,i)=>s+x*a[i][p],0)));}
function feature(visible){
 const sessions=visible,i=sessions.length-1
let s=sessions[i],n=new Date(s.endMs),tod=n.getHours()+n.getMinutes()/60,today=sessions.slice(0,i+1).filter(x=>day(x.startMs)===day(s.endMs)&&new Date(x.startMs).getHours()>=6&&x.durationMin<180),hist=sessions.slice(0,i).filter(x=>x.endMs>s.endMs-21*D&&Math.abs(new Date(x.endMs).getHours()-tod)<3&&x.durationMin<180),med=q(hist.map(x=>x.durationMin))||60;
let end=new Date(s.endMs);end.setHours(6,0,0,0);if(+end>s.endMs)end.setDate(end.getDate()-1);let start=+end-10*3600000,night=sessions.slice(0,i+1).filter(x=>x.startMs<+end&&x.endMs>start),dur=night.map(x=>Math.max(0,Math.min(+end,x.endMs)-Math.max(start,x.startMs))/M),gaps=night.slice(1).map((x,j)=>Math.max(0,x.startMs-night[j].endMs)/M);
return {nap:today.includes(s),percentile:hist.length?avg(hist,x=>Number(x.durationMin<=s.durationMin)):null,duration:s.durationMin,prior:i?(s.startMs-sessions[i-1].endMs)/M:0,tod,slot:Math.min(4,today.length+1),relative:s.durationMin/med,total:today.reduce((a,x)=>a+x.durationMin,0),night:[night.length-1,gaps.reduce((a,b)=>a+b,0),Math.max(0,...dur),dur.reduce((a,b)=>a+b,0)],age:(day(s.endMs)-Date.parse(birth)/D)/7}
}
return {ridge,feature,interval(residuals,c,p,elapsed){const pred={A:p*M},t=0;const a=(1-c)/2,lo=Math.max(elapsed,(pred.A-t)/M+q(residuals,a)),hi=Math.max(lo,(pred.A-t)/M+q(residuals,1-a))
     return [lo,hi]}}
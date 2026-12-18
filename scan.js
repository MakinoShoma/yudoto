// OpenCV.js 4.11 | Apache-2.0 | OpenCV-LICENSE.txt
// v7 の HSV、CLOSE、採点、重複排除をフレームごとに適用
const {min,max,round,abs}=Math
function intersection(a,b){
 return max(0,min(a.x+a.w,b.x+b.w)-max(a.x,b.x))*max(0,min(a.y+a.h,b.y+b.h)-max(a.y,b.y))
}
function select(rows){
 rows.sort((a,b)=>b.score-a.score)
 if(!rows.length||rows[0].score<=70)return []
 const keep=[]
 for(const a of rows){
  if(a.score<90)break
  if(!keep.some(b=>{
   const i=intersection(a,b)
   return i/(a.area+b.area-i)>=.3||i/min(a.area,b.area)>=.85
  }))keep.push(a)
 }
 return keep.length>1?keep:[rows[0]]
}
function run(cv,{width:W,height:H,data}){
 const pool=[]
 function take(a){pool.push(a);return a}
 const mat=()=>take(new cv.Mat())
 function close(src,w,h){
  const dst=mat(),kernel=take(cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(w,h)))
  cv.morphologyEx(src,dst,cv.MORPH_CLOSE,kernel)
  return dst
 }
 try{
 const src=take(cv.matFromArray(H,W,cv.CV_8UC4,data)),hsv=mat()
 cv.cvtColor(src,hsv,cv.COLOR_RGB2HSV)
 const loose=take(new cv.Mat(H,W,cv.CV_8UC1)),white=take(new cv.Mat(H,W,cv.CV_8UC1))
 const L=loose.data,B=white.data,V=hsv.data,S=new Uint8Array(W*H),P=new Uint8Array(W*H)
 for(let i=0;i<W*H;i++){
  let h=V[3*i],s=V[3*i+1],v=V[3*i+2],r=data[4*i],g=data[4*i+1],b=data[4*i+2]
  L[i]=h>=30&&h<=105&&s>=30&&v>=40&&g>r*1.06+3&&g>b*.86?255:0
  S[i]=h>=35&&h<=100&&s>=55&&v>=55&&g>r*1.13+3&&g>b*.90?v:0
  B[i]=s<=85&&v>=165?255:0
  P[i]=s<85&&v>160?1:0
 }
 const rows=[],seen=new Map()
 function score({x,y,width:w,height:h},occ,light){
  const area=w*h,key=[x,y,w,h,+light].join()
  if((seen.get(key)||0)>=occ)return
  seen.set(key,occ)
  let green=0,sum=0,inside=0,near=0
  const dx=max(2,round(w*.12)),dy=max(2,round(h*.12)),a=max(0,x-dx),b=min(W,x+w+dx),c=max(0,y-dy),d=min(H,y+h+dy)
  for(let j=y;j<y+h;j++)for(let i=j*W+x;i<j*W+x+w;i++){
   if(S[i]){green++;sum+=S[i]}
   inside+=P[i]
  }
  if(!green)return
  const gf=green/area,wf=inside/area
  if(light&&(gf<.055||wf<.2))return
  if(!light)for(let j=c;j<d;j++)for(let i=j*W+a;i<j*W+b;i++)near+=P[i]
  const whiteRate=light?wf/.5:(.85*wf+.15*near/((b-a)*(d-c)))/.15
  const score=25*min(1,gf/(light?.16:.30))+20*min(1,whiteRate)+15*(1-.5*y/H)
    +10*Math.exp(-.5*((sum/green-170)/70)**2)+10*min(1,Math.sqrt(area/(W*H*.0003)))
    +10*min(1,occ/.75)+10*Math.sqrt(min(w,h)/max(w,h))
  rows.push({x,y,w,h,area,light,score,gf,wf})
 }
 for(const mask of [loose,white])for(const [kw,kh] of [[3,3],[9,3],[15,7]]){
  const contours=take(new cv.MatVector())
  cv.findContours(close(mask,kw,kh),contours,mat(),cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)
  for(let k=0;k<contours.size();k++){
   const cnt=contours.get(k)
   try{
    let rect=cv.boundingRect(cnt),{width:w,height:h}=rect
    if(w<7||h<5||w>W*.75||h>H*.65||w/h<.55||w/h>5)continue
    let occ=cv.contourArea(cnt)/(w*h)
    if(occ>=.05)score(rect,occ,mask===white)
   }finally{cnt.delete()}
  }
 }
 function classify(t){
  const parent=t.light?t:rows.find(r=>r.light&&r.wf>=.5&&r.area>=t.area&&r.area<=9*t.area&&intersection(r,t)>=.86*t.area)
  if(!parent&&!(t.wf>=.46&&t.gf<.45))return '避難口誘導灯'
  const {x,y,w,h}=parent||t,dx=max(1,round(w*.04)),dy=max(1,round(h*.04))
  const unsure='通路誘導灯（方向不明）'
  if(w<8||h<8)return unsure
  const roi=take(loose.roi(new cv.Rect(x+dx,y+dy,w-2*dx,round(h*.82)-dy)))
  const patch=close(roi,roi.cols>=10?3:1,roi.rows>=10?3:1)
  const labels=mat(),stats=mat(),parts=[]
  const n=cv.connectedComponentsWithStats(patch,labels,stats,mat(),8,cv.CV_32S)
  for(let i=1;i<n;i++){
   const [a,b,c,d,size]=stats.data32S.subarray(i*5,i*5+5)
   if(size>=max(5,.006*roi.cols*roi.rows)&&c>=.18*w&&d>=.07*h&&c/d>=.72)parts.push({i,a,b,c,d,size})
  }
  if(!parts.length)return unsure
  parts.sort((a,b)=>b.size-a.size)
  const p=parts.slice(0,2).filter(a=>a.size>=.25*parts[0].size)
  const x0=min(...p.map(a=>a.a)),x3=max(...p.map(a=>a.a+a.c)),y0=min(...p.map(a=>a.b)),y3=max(...p.map(a=>a.b+a.d))
  const ids=labels.data32S
  function avg(start,end){
   let s=0
   for(let i=start;i<end;i++){
    let low=80,high=-1
    for(let j=0;j<80;j++){
     const id=ids[(y0+Math.floor(j*(y3-y0)/80))*roi.cols+x0+Math.floor(i*(x3-x0)/120)]
     if(id===p[0].i||id===p[1]?.i){low=min(low,j);high=j}
    }
    s+=max(0,high-low+1)/80
   }
   return s/(end-start)
  }
  let left=avg(22,38)-avg(2,12),right=avg(81,97)-avg(108,117)
  if(max(left,right)<.13)return unsure
  return '通路誘導灯（'+(min(left,right)>=.13?'両側':left>right?'左':'右')+'）'
 }
 return select(rows).map(t=>({...t,label:classify(t)}))
 }finally{while(pool.length)pool.pop().delete()}
}
if(typeof importScripts==='function'){
 importScripts('opencv.js')
 self.cv.then(lib=>{
  self.onmessage=({data})=>{
   try{postMessage({id:data.id,boxes:run(lib,data)})}catch(e){postMessage({id:data.id,error:String(e)})}
  }
  postMessage({ready:true})
 })
}else module.exports={run,select}

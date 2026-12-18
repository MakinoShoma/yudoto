const $=s=>document.querySelector(s),video=$('video'),stage=$('#stage'),still=$('#still'),start=$('#start'),tag=$('#tag'),result=$('#result'),info=$('#info'),input=$('input')
const frame=document.createElement('canvas'),ctx=frame.getContext('2d',{willReadFrequently:true}),overlay=$('canvas'),pen=overlay.getContext('2d')
let stream,id=0,worker,ready=false,busy=false,mode='',url,job,boxes=[],timer,watch
function stop(head='カメラ停止中',msg='カメラを起動するか、写真を選んでください。'){
 id++;mode='';clearTimeout(timer);clearTimeout(watch)
 stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null
 if(url)URL.revokeObjectURL(url)
 url=null;still.hidden=true;still.removeAttribute('src');stage.classList.remove('busy');tag.classList.remove('live')
 tag.textContent='待機中';$('#title').textContent=head;$('#msg').textContent=msg
 boxes=[];overlay.width=1;result.textContent='検出待ち';info.textContent=''
 start.className='';start.textContent='カメラを起動'
}
function activate(type){
 stop();mode=type;start.className='stop';start.textContent=type==='live'?'カメラを停止':'写真を閉じる'
 $('#title').textContent=type==='live'?'カメラを準備中':'写真を準備中'
 $('#msg').textContent=type==='live'?'背面カメラの使用を許可してください。':''
 return id
}
function show(){
 stage.classList.add('busy');tag.classList.add('live');tag.textContent=mode==='live'?'ライブ':'写真'
 result.textContent=ready?'解析中':'解析エンジンを準備中'
 tick()
}
async function camera(){
 const token=activate('live')
 if(!navigator.mediaDevices?.getUserMedia)return stop('カメラを利用できません','Safari または Chrome で直接開くか、写真を選んでください。')
 try{
  const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:960}},audio:false})
  if(token!==id){s.getTracks().forEach(t=>t.stop());return}
  stream=s;video.srcObject=s
  s.getVideoTracks()[0].onended=()=>{if(token===id)stop('カメラが停止しました')}
  await video.play()
  if(token===id)show()
 }catch(e){
  if(token===id)stop('カメラを起動できません',e.name==='NotAllowedError'?'ブラウザのサイト設定でカメラを許可し、もう一度お試しください。':'他のアプリでカメラを閉じて再試行するか、写真を選んでください。')
 }
}
function tick(){
 clearTimeout(timer)
 if(!mode||!ready||busy||!stage.classList.contains('busy'))return
 let live=mode==='live',source=live?video:still,w=live?video.videoWidth:still.naturalWidth,h=live?video.videoHeight:still.naturalHeight
 if(!w||!h||(live&&video.readyState<2)){timer=setTimeout(tick,100);return}
 const side=Math.max(w,h),scale=live?Math.min(1,960/side):Math.min(2.5,Math.max(1200/side,Math.min(1,1800/side)))
 const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale))
 if(frame.width!==width||frame.height!==height){frame.width=width;frame.height=height}
 ctx.drawImage(source,0,0,width,height)
 const data=ctx.getImageData(0,0,width,height).data
 busy=true;job=performance.now()
 worker.postMessage({id,width,height,data},[data.buffer])
}
function draw(){
 const w=overlay.clientWidth,h=overlay.clientHeight,d=devicePixelRatio||1
 overlay.width=w*d;overlay.height=h*d;pen.scale(d,d)
 const s=Math.min(w/frame.width,h/frame.height),ox=(w-frame.width*s)/2,oy=(h-frame.height*s)/2
 pen.lineWidth=2.5;pen.font='bold 14px sans-serif'
 const used=[]
 for(const b of boxes){
  const x=ox+Math.max(0,b.x-b.w*.1)*s,y=oy+Math.max(0,b.y-b.h*.1)*s
  const bottom=oy+Math.min(frame.height,b.y+1.1*b.h)*s
  pen.strokeStyle='#ff433f';pen.strokeRect(x,y,ox+Math.min(frame.width,b.x+1.1*b.w)*s-x,bottom-y)
  const label=b.label+'  '+b.score.toFixed(1)+'点',tw=pen.measureText(label).width+14
  let l=Math.max(2,Math.min(x,w-tw-2)),t=Math.max(0,y-28)
  if((t<52&&l<110)||used.some(a=>Math.abs(a.t-t)<27&&l<a.l+a.tw&&a.l<l+tw))t=Math.min(h-26,bottom+3)
  used.push({t,l,tw})
  pen.fillStyle='#a81724';pen.fillRect(l,t,tw,25);pen.fillStyle='white';pen.fillText(label,l+7,t+18)
 }
}
function fail(){
 worker?.terminate();worker=null;ready=busy=false;stop('解析を開始できません','通信環境を確認して再試行してください。')
}
function init(){
 if(worker)return
 try{worker=new Worker('scan.js')}catch{fail();return}
 worker.onerror=fail
 worker.onmessage=({data})=>{
  if(data.ready){ready=true;tick();return}
  busy=false
  if(data.id!==id){tick();return}
  if(data.error){fail();return}
  boxes=data.boxes;draw()
  const text=boxes.length?'誘導灯を'+boxes.length+'件検出':'誘導灯の検出なし'
  if(result.textContent!==text)result.textContent=text
  info.textContent=Math.round(performance.now()-job)+' ms / 枚'
  if(mode==='live'){
   clearTimeout(watch);watch=setTimeout(()=>{boxes=[];draw();result.textContent='解析中'},1100)
   timer=setTimeout(tick,Math.max(0,100-performance.now()+job))
  }
 }
}
start.onclick=()=>{if(mode)return stop();init();if(worker)camera()}
$('#photo').onclick=()=>input.click()
input.onchange=async()=>{
 const file=input.files[0];if(!file)return
 input.value='';init();if(!worker)return
 const token=activate('photo')
 still.src=url=URL.createObjectURL(file)
 try{await still.decode();if(token===id){still.hidden=false;show()}}catch{if(token===id)stop('写真を開けません','JPEGやPNG画像をお試しください。')}
}
$('#help').onclick=()=>$('dialog').showModal()
new ResizeObserver(draw).observe(stage)
document.onvisibilitychange=()=>{if(document.hidden&&mode==='live')stop()}
window.onpagehide=()=>stop()
init();if(worker)camera()
$('#demo').onclick=async()=>{
 $('dialog').close()
 init();if(!worker)return
 const token=activate('photo')
 still.src='sample.svg'
 try{await still.decode();if(token===id){still.hidden=false;show();tag.textContent='サンプル'}}catch{if(token===id)stop()}
}
